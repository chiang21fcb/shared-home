-- ============================================================================
-- 晨暮小家 · Casa Mañana V2.2 — FUTURE DRAFT 0003: Server-Authoritative RPCs
-- ============================================================================
-- STATUS: STATIC REVIEW DRAFT ONLY — NOT EXECUTED, NEVER AUTO-RUN.
-- LOCATION: supabase/drafts/v22/ (intentionally outside supabase/migrations/).
--
-- SECURITY & DESIGN CONTRACT:
--   1. Every SECURITY DEFINER function pins `SET search_path = public, extensions, pg_temp`.
--   2. Server ALWAYS derives `(room_id, member_id, player_key, device_id)` via
--      `public._sh_resolve_actor()` — never accepts client `p_actor`, `p_room_id`,
--      `p_now_ms`, `p_balance`, or authoritative `p_score`.
--   3. Server wall-clock `now()` governs all deadlines, 14-day UTC season bounds,
--      7x24h mailbox transfer, IANA 06:00 day boundaries, and Shanghai Monday
--      06:00 weekly caps.
--   4. Every mutating RPC locks the room row (`FOR UPDATE`) and checks/saves
--      `public.action_receipts` so retries return the original stored result.
--   5. Optimistic concurrency (`slot_version`) guards `rpc_place_good` /
--      `rpc_store_good`, returning `error.slotConflict` + latest `conflictSlot`.
--   6. Private unopened contents (`card_pack_private`, `secret_gift_private`,
--      `stocking_item_private`) NEVER enter `_sh_build_snapshot_v22()`,
--      `room_events`, `footprints`, or Realtime broadcasts.
--   7. Catch Game (`game_runs`) seeds are issued server-side by
--      `rpc_start_catch_run()`. Submitted scores are strictly marked
--      `authority_status = 'unverified'` until a server-side deterministic
--      replay verifier exists; permanent rewards and unverified tree stars are
--      blocked (`v_require_verified_for_star := true`).
--   8. V1 `get_room_snapshot()` & `_sh_build_snapshot(uuid)` stay untouched for
--      backward compatibility with V1 clients.
--   9. All internal `_sh_*` helpers are revoked from PUBLIC, anon, authenticated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Internal Helpers (STRICTLY PRIVATE: revoked at end of file)
-- ----------------------------------------------------------------------------

-- DST-safe IANA 06:00 business date (fixes V1 0002 `-7 hours` DST edge case)
CREATE OR REPLACE FUNCTION public._sh_local_basket_date_v22(p_player_key text, p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := CASE WHEN p_player_key = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_local timestamp := timezone(v_tz, p_ts);
BEGIN
  IF extract(hour FROM v_local) >= 6 THEN
    RETURN to_char(v_local::date, 'YYYY-MM-DD');
  ELSE
    RETURN to_char(v_local::date - 1, 'YYYY-MM-DD');
  END IF;
END;
$$;

-- Shanghai Monday 06:00 weekly boundary (matches src/game/v2/stampCard.ts)
CREATE OR REPLACE FUNCTION public._sh_shanghai_week_key(p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_biz_date date := public._sh_local_basket_date_v22('cn', p_ts)::date;
  v_isodow int := extract(isodow FROM v_biz_date)::int; -- 1 = Mon .. 7 = Sun
BEGIN
  RETURN to_char(v_biz_date - (v_isodow - 1), 'YYYY-MM-DD');
END;
$$;

-- Server codepoint safety trim.
-- NOTE: PostgreSQL lacks built-in UAX #29 grapheme segmentation without ICU rules;
-- exact visible-grapheme limits (20/50/60/80/120/200) are enforced in client/Edge
-- validation while SQL enforces a safe upper codepoint bound and strips NUL bytes.
CREATE OR REPLACE FUNCTION public._sh_clean_text(p_raw text, p_max_codepoints int, p_allow_newlines boolean DEFAULT false)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT left(
    btrim(
      CASE WHEN p_allow_newlines
        THEN regexp_replace(replace(COALESCE(p_raw, ''), chr(0), ''), E'\r\n?', E'\n', 'g')
        ELSE regexp_replace(replace(COALESCE(p_raw, ''), chr(0), ''), E'[\\r\\n]+', ' ', 'g')
      END
    ),
    p_max_codepoints
  );
$$;

CREATE OR REPLACE FUNCTION public._sh_compute_tree_stage(p_hung_stars int, p_lit_at timestamptz)
RETURNS smallint
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_lit_at IS NOT NULL THEN 5::smallint
    WHEN p_hung_stars >= 15 THEN 4::smallint
    WHEN p_hung_stars >= 10 THEN 3::smallint
    WHEN p_hung_stars >= 5 THEN 2::smallint
    ELSE 1::smallint
  END;
$$;

CREATE OR REPLACE FUNCTION public._sh_is_valid_ingredient(p_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_id = ANY(ARRAY[
    'ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_pork','ing_cn_redbean','ing_cn_matcha',
    'ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry',
    'ing_sp_herb','ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey'
  ]);
$$;

-- Checks action_receipts with strict seat-ownership guard so a partner cannot
-- replay the other seat's action_id to harvest private RPC results.
CREATE OR REPLACE FUNCTION public._sh_check_receipt(p_room_id uuid, p_action_id text, p_actor text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_rec public.action_receipts%ROWTYPE;
BEGIN
  SELECT * INTO v_rec
  FROM public.action_receipts
  WHERE room_id = p_room_id AND action_id = p_action_id
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_rec.actor_player_key <> p_actor THEN
    RAISE EXCEPTION 'ACTION_ID_ACTOR_MISMATCH';
  END IF;
  RETURN v_rec.result;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_save_receipt(
  p_room_id uuid,
  p_action_id text,
  p_actor text,
  p_action_type text,
  p_result jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (p_room_id, p_action_id, p_actor, p_action_type, COALESCE(p_result, '{}'::jsonb))
  ON CONFLICT (room_id, action_id) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public._sh_append_footprint_v22(
  p_room_id uuid,
  p_seat text,
  p_action_type text,
  p_group text,
  p_object_id text DEFAULT NULL,
  p_source_event_id uuid DEFAULT NULL,
  p_related_fp_id uuid DEFAULT NULL,
  p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_share boolean;
  v_group_id text;
  v_fp_id uuid;
  v_now timestamptz := now();
BEGIN
  SELECT share_footprints INTO v_share
  FROM public.room_members
  WHERE room_id = p_room_id AND player_key = p_seat;

  IF NOT COALESCE(v_share, true) THEN
    RETURN NULL;
  END IF;

  -- Stable 15-minute visit group measured from the group's FIRST action
  SELECT g.group_id INTO v_group_id
  FROM (
    SELECT group_id, min(at) AS group_start
    FROM public.footprints
    WHERE room_id = p_room_id AND seat_player_key = p_seat
      AND at >= v_now - interval '15 minutes'
    GROUP BY group_id
  ) g
  WHERE v_now >= g.group_start AND v_now - g.group_start < interval '15 minutes'
  ORDER BY g.group_start DESC, g.group_id ASC
  LIMIT 1;

  IF v_group_id IS NULL THEN
    v_group_id := 'fpgroup_' || p_seat || '_' || (extract(epoch FROM v_now) * 1000)::bigint::text;
  END IF;

  -- Defense in depth: strip forbidden private keys if ever passed accidentally
  INSERT INTO public.footprints (
    room_id, seat_player_key, at, action_type, footprint_group,
    group_id, object_id, source_event_id, related_footprint_id, data
  )
  VALUES (
    p_room_id, p_seat, v_now, p_action_type, p_group, v_group_id,
    p_object_id, p_source_event_id, p_related_fp_id,
    COALESCE(p_data, '{}'::jsonb) - ARRAY['giftType', 'giftNote', 'hiddenNote', 'note', 'unopenedCardId', 'replayInputs']
  )
  RETURNING id INTO v_fp_id;

  RETURN v_fp_id;
END;
$$;

-- Server-authoritative deterministic daily pet egg hash (never rerolls on refresh)
CREATE OR REPLACE FUNCTION public._sh_pet_egg_for_day(p_room_id uuid, p_season_id text, p_day_key text, p_recipient text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_digest bytea := extensions.digest(
    convert_to(p_room_id::text || ':' || p_season_id || ':' || p_day_key || ':' || p_recipient, 'UTF8'),
    'sha256'
  );
  v_roll int := (get_byte(v_digest, 0) * 256 + get_byte(v_digest, 1)) % 1000;
  v_pets text[] := ARRAY['g01', 'c02', 'g05', 'c05'];
BEGIN
  IF v_roll >= 450 THEN
    RETURN NULL;
  END IF;
  RETURN v_pets[(get_byte(v_digest, 2) % 4) + 1];
END;
$$;

-- Award Christmas tree stars inside active [started_at, ends_at) UTC window
CREATE OR REPLACE FUNCTION public._sh_try_award_tree_star_v22(
  p_room_id uuid,
  p_actor text,
  p_kind text,
  p_instance_id text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_season public.event_seasons%ROWTYPE;
  v_tree public.tree_state%ROWTYPE;
  v_day_key text;
  v_source_key text;
  v_base int;
  v_amount int;
BEGIN
  SELECT * INTO v_season
  FROM public.event_seasons
  WHERE room_id = p_room_id AND season_id = 'christmas_01'
  FOR UPDATE;

  IF NOT FOUND OR v_season.started_at IS NULL OR now() < v_season.started_at OR now() >= v_season.ends_at THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_tree
  FROM public.tree_state
  WHERE room_id = p_room_id AND season_id = 'christmas_01'
  FOR UPDATE;

  IF NOT FOUND OR v_tree.earned_stars >= 20 THEN
    RETURN 0;
  END IF;

  IF p_instance_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.star_ledger
    WHERE room_id = p_room_id AND season_id = 'christmas_01' AND instance_id = p_instance_id
  ) THEN
    RETURN 0;
  END IF;

  v_day_key := public._sh_local_basket_date_v22(p_actor, now());
  CASE p_kind
    WHEN 'join'         THEN v_source_key := 'star:christmas_01:join:' || p_actor;                      v_base := 3; v_day_key := NULL;
    WHEN 'pat'          THEN v_source_key := 'star:christmas_01:pat:' || p_actor || ':' || v_day_key;    v_base := 1;
    WHEN 'cook'         THEN v_source_key := 'star:christmas_01:cook:' || p_actor || ':' || v_day_key;   v_base := 1;
    WHEN 'leave_meal'   THEN v_source_key := 'star:christmas_01:leave_meal:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'fest_cook'    THEN v_source_key := 'star:christmas_01:fest_cook:' || p_actor || ':' || v_day_key;  v_base := 1;
    WHEN 'catch_run'    THEN v_source_key := 'star:christmas_01:catch:' || p_actor || ':' || v_day_key;  v_base := 1;
    WHEN 'gift_send'    THEN v_source_key := 'star:christmas_01:gift_send:' || p_actor;                  v_base := 2; v_day_key := NULL;
    WHEN 'gift_receive' THEN v_source_key := 'star:christmas_01:gift_receive:' || p_actor;               v_base := 2; v_day_key := NULL;
    ELSE RETURN 0;
  END CASE;

  v_amount := LEAST(v_base, 20 - v_tree.earned_stars);
  IF v_amount <= 0 THEN RETURN 0; END IF;

  INSERT INTO public.star_ledger (room_id, season_id, source_key, kind, seat_player_key, amount, day_key, instance_id)
  VALUES (p_room_id, 'christmas_01', v_source_key, p_kind, p_actor, v_amount, v_day_key, p_instance_id)
  ON CONFLICT DO NOTHING;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  UPDATE public.tree_state
  SET earned_stars = earned_stars + v_amount, updated_at = now()
  WHERE room_id = p_room_id AND season_id = 'christmas_01';

  RETURN v_amount;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_unlock_memory_v22(
  p_room_id uuid,
  p_memory_id text,
  p_actor text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_visitor text;
  v_story jsonb;
  v_cnt int;
BEGIN
  SELECT m.visitor, m.story INTO v_visitor, v_story
  FROM (VALUES
    ('memory_g01',    'g01',  '{"zh-CN":"系好丝带的礼盒刚放进树下，小金就兴冲冲地帮忙守在旁边。","es-CL":"Apenas dejaste la caja bajo el árbol, el golden se ofreció a cuidarla."}'::jsonb),
    ('memory_c02',    'c02',  '{"zh-CN":"礼物才刚取出来，空礼盒就已经长出了一只圆滚滚的橘猫。","es-CL":"Apenas sacaste el regalo, el gatito naranja se mudó a la caja vacía."}'::jsonb),
    ('memory_g05',    'g05',  '{"zh-CN":"树上的暖灯刚亮起来，像云朵一样的访客萨摩耶就在树裙边安心打盹。","es-CL":"Con el árbol encendido, un samoyedo visitante se quedó dormido junto a la falda."}'::jsonb),
    ('memory_g04',    'g04',  '{"zh-CN":"肉桂香刚飘出烤箱，一只短腿访客柯基就趴在桌沿上眨眼睛。","es-CL":"El olor a canela hizo aparecer a un corgi curioso al borde de la mesa."}'::jsonb),
    ('memory_c05',    'c05',  '{"zh-CN":"深夜里一盏小小的月亮灯亮着，访客黑猫静静蹲在暖光边守夜。","es-CL":"En plena noche, un gato negro visitante se sentó junto a la luz tibia."}'::jsonb),
    ('memory_family', NULL,   '{"zh-CN":"十二位毛茸茸的伙伴排排坐好，留住了这一年跨越冬夏的合照。","es-CL":"Los doce amigos posaron juntos para guardar nuestro primer invierno y verano."}'::jsonb),
    ('memory_light',  NULL,   '{"zh-CN":"二十颗从早晚日常里攒下的小星星，终于在树顶汇成了同一束光。","es-CL":"Veinte estrellas reunidas entre los dos encendieron la copa del árbol."}'::jsonb),
    ('memory_feast',  NULL,   '{"zh-CN":"一边是冬日热气，一边是夏夜微风，我们在同一张餐桌上干杯。","es-CL":"Vapor de invierno y brisa de verano se encontraron en la misma mesa."}'::jsonb)
  ) AS m(id, visitor, story)
  WHERE m.id = p_memory_id;

  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.album_unlocks (room_id, season_id, memory_id, trigger_seat, story, visitor_pet_id)
  VALUES (p_room_id, 'christmas_01', p_memory_id, p_actor, v_story, v_visitor)
  ON CONFLICT (room_id, season_id, memory_id) DO NOTHING;

  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN v_cnt > 0;
END;
$$;

-- Server 7x24h mailbox transfer (never deletes, never opens!)
CREATE OR REPLACE FUNCTION public._sh_sync_pack_mailbox_v22(p_room_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  UPDATE public.card_packs
  SET location = 'mailbox', moved_to_mailbox_at = now()
  WHERE room_id = p_room_id
    AND status = 'unopened'
    AND location = 'entry'
    AND COALESCE(gifted_at, created_at) <= now() - interval '7 days';
$$;

-- Builds ZERO-LEAK V2.2 snapshot for `p_viewer_seat`.
-- Masks ALL unopened secret gifts, hidden card packs, unclaimed stockings,
-- unowned card reservation mappings, partner gift drafts, and partner santa notes!
CREATE OR REPLACE FUNCTION public._sh_build_snapshot_v22(p_room_id uuid, p_viewer_seat text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_base jsonb := public._sh_build_snapshot(p_room_id);
  v_goods_slots jsonb;
  v_moon jsonb;
  v_mugs jsonb;
  v_jar jsonb;
  v_decor jsonb;
  v_pins jsonb;
  v_season jsonb;
  v_tree jsonb;
  v_gifts jsonb;
  v_my_draft jsonb;
  v_stockings jsonb;
  v_pantry jsonb;
  v_meals jsonb;
  v_dinner jsonb;
  v_album jsonb;
  v_effects jsonb;
  v_my_santa jsonb;
  v_packs jsonb;
  v_cards jsonb;
  v_reviews jsonb;
  v_orders jsonb;
  v_wishes jsonb;
  v_footprints jsonb;
  v_timeline_stamps jsonb;
  v_runs jsonb;
  v_challenges jsonb;
  v_best_cn int;
  v_best_cl int;
BEGIN
  -- Packs: NEVER reveal cardId or giftNote while status = 'unopened'
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id::text,
      'seriesId', p.series_id,
      'kind', p.kind,
      'recipient', p.recipient_player_key,
      'originalRecipient', p.original_recipient_player_key,
      'giver', p.giver_player_key,
      'status', p.status,
      'location', p.location,
      'hasHiddenNote', p.has_hidden_note,
      'serial', p.serial,
      'cardId', CASE WHEN p.status = 'opened' THEN p.revealed_card_id ELSE NULL END,
      'giftNote', CASE WHEN p.status = 'opened' THEN p.revealed_gift_note ELSE NULL END,
      'createdAt', (extract(epoch FROM p.created_at) * 1000)::bigint,
      'openedAt', CASE WHEN p.opened_at IS NULL THEN NULL ELSE (extract(epoch FROM p.opened_at) * 1000)::bigint END,
      'openedBy', p.opened_by
    ) ORDER BY p.serial ASC
  ), '[]'::jsonb) INTO v_packs
  FROM public.card_packs p WHERE p.room_id = p_room_id;

  -- Series cards: NEVER expose which unowned cardId is reserved by an unopened pack!
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'cardId', c.card_id,
      'ownedAt', CASE WHEN c.owned_at IS NULL THEN NULL ELSE (extract(epoch FROM c.owned_at) * 1000)::bigint END,
      'ownedBy', c.owned_by,
      'sourcePackId', c.source_pack_id::text
    ) ORDER BY c.card_id ASC
  ), '[]'::jsonb) INTO v_cards
  FROM public.series_cards c WHERE c.room_id = p_room_id AND c.series_id = 'antipode-1';

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('cardId', r.card_id, 'author', r.author_player_key, 'text', r.text,
      'updatedAt', (extract(epoch FROM r.updated_at) * 1000)::bigint)
  ), '[]'::jsonb) INTO v_reviews
  FROM public.series_card_reviews r WHERE r.room_id = p_room_id;

  SELECT COALESCE(jsonb_object_agg(
    s.slot_id,
    jsonb_build_object(
      'slotId', s.slot_id,
      'goodId', s.good_id,
      'slotVersion', s.slot_version,
      'placedBy', s.placed_by,
      'placedAt', CASE WHEN s.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM s.placed_at) * 1000)::bigint END
    )
  ), '{}'::jsonb) INTO v_goods_slots
  FROM public.room_slots s WHERE s.room_id = p_room_id;

  SELECT to_jsonb(m) INTO v_moon FROM public.moon_lamp_state m WHERE m.room_id = p_room_id;
  SELECT to_jsonb(j) INTO v_jar FROM public.cookie_jar_state j WHERE j.room_id = p_room_id;
  SELECT to_jsonb(d) INTO v_decor FROM public.decor_controls_state d WHERE d.room_id = p_room_id;
  SELECT COALESCE(jsonb_agg(c.card_id), '[]'::jsonb) INTO v_pins FROM public.corkboard_pins c WHERE c.room_id = p_room_id;

  SELECT jsonb_build_object(
    'cn', (SELECT to_jsonb(m) FROM public.mug_drink_slots m WHERE m.room_id = p_room_id AND m.recipient_player_key = 'cn' AND m.claimed_at IS NULL LIMIT 1),
    'cl', (SELECT to_jsonb(m) FROM public.mug_drink_slots m WHERE m.room_id = p_room_id AND m.recipient_player_key = 'cl' AND m.claimed_at IS NULL LIMIT 1)
  ) INTO v_mugs;

  SELECT to_jsonb(es) INTO v_season FROM public.event_seasons es WHERE es.room_id = p_room_id AND es.season_id = 'christmas_01';
  SELECT to_jsonb(t) INTO v_tree FROM public.tree_state t WHERE t.room_id = p_room_id AND t.season_id = 'christmas_01';

  -- Secret gifts: STRICT ZERO-LEAK projection while opened_at IS NULL
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', g.id::text,
      'seasonId', g.season_id,
      'sender', g.sender_player_key,
      'recipient', g.recipient_player_key,
      'wrapId', g.wrap_id,
      'sentAt', (extract(epoch FROM g.sent_at) * 1000)::bigint,
      'openedAt', CASE WHEN g.opened_at IS NULL THEN NULL ELSE (extract(epoch FROM g.opened_at) * 1000)::bigint END,
      'placedAt', CASE WHEN g.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM g.placed_at) * 1000)::bigint END,
      'replyStampId', g.reply_stamp_id,
      'replyNote', g.reply_note,
      'repliedAt', CASE WHEN g.replied_at IS NULL THEN NULL ELSE (extract(epoch FROM g.replied_at) * 1000)::bigint END,
      'isUnopened', (g.opened_at IS NULL),
      'giftType', CASE WHEN g.opened_at IS NULL THEN NULL ELSE g.revealed_gift_type END,
      'note', CASE WHEN g.opened_at IS NULL THEN NULL ELSE g.revealed_note END
    ) ORDER BY g.sent_at ASC
  ), '[]'::jsonb) INTO v_gifts
  FROM public.secret_gifts g WHERE g.room_id = p_room_id AND g.season_id = 'christmas_01';

  -- Owner-only draft
  SELECT jsonb_build_object(
    'giftType', d.gift_type, 'wrapId', d.wrap_id, 'note', d.note,
    'updatedAt', (extract(epoch FROM d.updated_at) * 1000)::bigint
  ) INTO v_my_draft
  FROM public.secret_gift_drafts d
  WHERE d.room_id = p_room_id AND d.season_id = 'christmas_01' AND d.owner_player_key = p_viewer_seat;

  -- Stocking items: STRICT ZERO-LEAK projection while claimed_at IS NULL
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', si.id::text,
      'recipient', si.recipient_player_key,
      'sender', si.sender_player_key,
      'payloadKind', si.payload_kind,
      'sentAt', (extract(epoch FROM si.sent_at) * 1000)::bigint,
      'claimedAt', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE (extract(epoch FROM si.claimed_at) * 1000)::bigint END,
      'sampleKind', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_sample_kind END,
      'ingredientId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_ingredient_id END,
      'festiveDishId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_festive_dish_id::text END,
      'festiveRecipeId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_festive_recipe_id END,
      'petEggPetId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_pet_egg_pet_id END,
      'message', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_message END
    ) ORDER BY si.sent_at ASC
  ), '[]'::jsonb) INTO v_stockings
  FROM public.stocking_items si WHERE si.room_id = p_room_id AND si.season_id = 'christmas_01';

  SELECT to_jsonb(fp) INTO v_pantry FROM public.festive_pantry fp WHERE fp.room_id = p_room_id AND fp.season_id = 'christmas_01';
  SELECT COALESCE(jsonb_agg(to_jsonb(fm) ORDER BY fm.cooked_at DESC), '[]'::jsonb) INTO v_meals
  FROM public.festive_meals fm WHERE fm.room_id = p_room_id AND fm.season_id = 'christmas_01';
  SELECT to_jsonb(fd) INTO v_dinner FROM public.festive_dinner fd WHERE fd.room_id = p_room_id AND fd.season_id = 'christmas_01';
  SELECT COALESCE(jsonb_object_agg(a.memory_id, to_jsonb(a)), '{}'::jsonb) INTO v_album
  FROM public.album_unlocks a WHERE a.room_id = p_room_id AND a.season_id = 'christmas_01';
  SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC), '[]'::jsonb) INTO v_effects
  FROM (SELECT * FROM public.snow_petal_effects WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 24) w;

  SELECT to_jsonb(sn) INTO v_my_santa
  FROM public.santa_notes sn
  WHERE sn.room_id = p_room_id AND sn.season_id = 'christmas_01' AND sn.seat_player_key = p_viewer_seat;

  SELECT jsonb_build_object(
    'cn', (SELECT to_jsonb(o) FROM public.meal_orders o WHERE o.room_id = p_room_id AND o.ordered_by = 'cn' AND o.status = 'active' LIMIT 1),
    'cl', (SELECT to_jsonb(o) FROM public.meal_orders o WHERE o.room_id = p_room_id AND o.ordered_by = 'cl' AND o.status = 'active' LIMIT 1)
  ) INTO v_orders;

  SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.slot_index ASC), '[]'::jsonb) INTO v_wishes
  FROM public.wish_slots w WHERE w.room_id = p_room_id AND w.completed_at IS NULL;

  SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.at ASC), '[]'::jsonb) INTO v_footprints
  FROM (
    SELECT * FROM public.footprints
    WHERE room_id = p_room_id AND at >= now() - interval '14 days'
    ORDER BY at DESC LIMIT 3000
  ) f;

  SELECT COALESCE(jsonb_agg(to_jsonb(ts)), '[]'::jsonb) INTO v_timeline_stamps
  FROM public.timeline_stamps ts WHERE ts.room_id = p_room_id;

  -- Catch Game: explicitly omit `replay_inputs` and expose `authorityStatus`
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'runId', r.id::text,
      'seed', r.seed,
      'rulesVersion', r.rules_version,
      'status', r.status,
      'authorityStatus', r.authority_status,
      'score', r.score,
      'maxCombo', r.max_combo,
      'caughtCount', r.caught_count,
      'missedCount', r.missed_count,
      'durationMs', r.duration_ms,
      'finishedAt', CASE WHEN r.finished_at IS NULL THEN NULL ELSE (extract(epoch FROM r.finished_at) * 1000)::bigint END,
      'playerSeat', r.player_key,
      'challengeId', r.challenge_id::text,
      'starAwarded', r.star_awarded
    ) ORDER BY r.finished_at DESC NULLS LAST
  ), '[]'::jsonb) INTO v_runs
  FROM (
    SELECT * FROM public.game_runs
    WHERE room_id = p_room_id AND status = 'submitted'
    ORDER BY finished_at DESC LIMIT 40
  ) r;

  SELECT COALESCE(MAX(score), 0) INTO v_best_cn FROM public.game_runs WHERE room_id = p_room_id AND player_key = 'cn' AND status = 'submitted';
  SELECT COALESCE(MAX(score), 0) INTO v_best_cl FROM public.game_runs WHERE room_id = p_room_id AND player_key = 'cl' AND status = 'submitted';

  SELECT COALESCE(jsonb_agg(to_jsonb(ch) ORDER BY ch.created_at DESC), '[]'::jsonb) INTO v_challenges
  FROM (SELECT * FROM public.game_challenges WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 40) ch;

  RETURN v_base || jsonb_build_object(
    'schemaVersion', 3,
    'packs', v_packs,
    'seriesCards', v_cards,
    'cardReviews', v_reviews,
    'orders', v_orders,
    'wishes', v_wishes,
    'footprints', v_footprints,
    'timelineStamps', v_timeline_stamps,
    'goods', jsonb_build_object(
      'slots', v_goods_slots,
      'moonLamp', v_moon,
      'mugPair', v_mugs,
      'cookieJar', v_jar,
      'decor', v_decor,
      'corkboardPinnedCardIds', v_pins
    ),
    'christmas', jsonb_build_object(
      'season', v_season,
      'tree', v_tree,
      'gifts', v_gifts,
      'myDraft', v_my_draft,
      'stockings', v_stockings,
      'pantry', v_pantry,
      'dishes', v_meals,
      'dinner', v_dinner,
      'album', v_album,
      'weatherEffects', v_effects,
      'mySantaNote', v_my_santa
    ),
    'catchGame', jsonb_build_object(
      'rulesVersion', 'v22-catch-1',
      'history', v_runs,
      'personalBest', jsonb_build_object('cn', v_best_cn, 'cl', v_best_cl),
      'challenges', v_challenges
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Snapshot & V2.1 Prerequisite RPCs (Authenticated Bound Members Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_get_room_snapshot_v22()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  PERFORM public._sh_sync_world_for_now(v_auth.room_id);
  PERFORM public._sh_sync_pack_mailbox_v22(v_auth.room_id);
  RETURN public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_open_pack(p_pack_id uuid, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_pack public.card_packs%ROWTYPE;
  v_priv public.card_pack_private%ROWTYPE;
  v_card public.series_cards%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'alreadyOpened', true);
  END IF;

  SELECT * INTO v_pack FROM public.card_packs WHERE id = p_pack_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotFound');
  END IF;
  IF v_pack.recipient_player_key <> v_auth.player_key THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotYours');
  END IF;
  IF v_pack.status <> 'unopened' THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyOpened');
  END IF;

  SELECT * INTO v_priv FROM public.card_pack_private WHERE pack_id = v_pack.id AND room_id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_card FROM public.series_cards
    WHERE room_id = v_auth.room_id AND series_id = v_pack.series_id AND card_id = v_priv.card_id FOR UPDATE;
  IF NOT FOUND OR v_card.reserved_pack_id <> v_pack.id OR v_card.owned_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cardUnavailable');
  END IF;

  UPDATE public.card_packs
  SET status = 'opened', location = 'mailbox', opened_at = now(), opened_by = v_auth.player_key,
      revealed_card_id = v_priv.card_id, revealed_gift_note = v_priv.gift_note
  WHERE id = v_pack.id;

  UPDATE public.series_cards
  SET owned_at = now(), owned_by = v_auth.player_key, source_pack_id = v_pack.id,
      reserved_pack_id = NULL, reserved_for = NULL, reserved_kind = NULL
  WHERE room_id = v_auth.room_id AND series_id = v_pack.series_id AND card_id = v_priv.card_id;

  -- Provision placeable good_instance when opening a home_good or decor card
  IF v_priv.card_id LIKE 'home_%' OR v_priv.card_id LIKE 'card_s1_decor_%' THEN
    INSERT INTO public.good_instances (room_id, good_id, source_card_id, source_pack_id, obtained_by)
    VALUES (v_auth.room_id, v_priv.card_id, v_priv.card_id, v_pack.id, v_auth.player_key)
    ON CONFLICT (room_id, good_id) DO NOTHING;
  END IF;

  -- Zero leak: never write hidden gift note into room_events or footprints
  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'open_pack', p_action_id,
    jsonb_build_object('packId', v_pack.id::text, 'cardId', v_priv.card_id, 'packKind', v_pack.kind));
  PERFORM public._sh_append_footprint_v22(v_auth.room_id, v_auth.player_key, 'open_pack', 'pack', v_pack.id::text, NULL, NULL,
    jsonb_build_object('packId', v_pack.id::text, 'cardId', v_priv.card_id));

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'cardId', v_priv.card_id, 'hiddenNote', v_priv.gift_note, 'packId', v_pack.id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'open_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_gift_pack(p_pack_id uuid, p_note text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_pack public.card_packs%ROWTYPE;
  v_clean_note text := NULLIF(public._sh_clean_text(p_note, 160, false), '');
  v_recipient text;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_pack FROM public.card_packs WHERE id = p_pack_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotFound'); END IF;
  IF v_pack.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotYours'); END IF;
  IF v_pack.status <> 'unopened' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyOpened'); END IF;
  IF v_pack.giver_player_key IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyGifted'); END IF;

  v_recipient := public._sh_partner(v_auth.player_key);
  UPDATE public.card_packs
  SET recipient_player_key = v_recipient, giver_player_key = v_auth.player_key,
      has_hidden_note = (v_clean_note IS NOT NULL), location = 'entry', gifted_at = now(), moved_to_mailbox_at = NULL
  WHERE id = v_pack.id;

  -- Store note body STRICTLY in card_pack_private
  UPDATE public.card_pack_private SET gift_note = v_clean_note WHERE pack_id = v_pack.id AND room_id = v_auth.room_id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'gift_pack', p_action_id,
    jsonb_build_object('packId', v_pack.id::text, 'recipient', v_recipient, 'hasHiddenNote', (v_clean_note IS NOT NULL)));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'packId', v_pack.id::text, 'recipient', v_recipient);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'gift_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. V2.2 Home Goods RPCs (Optimistic `slot_version` & Atomic Inventory)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_place_good(
  p_slot_id text,
  p_good_id text,
  p_expected_slot_version integer,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_good public.good_instances%ROWTYPE;
  v_slot public.room_slots%ROWTYPE;
  v_allowed boolean;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_good FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = p_good_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned'); END IF;

  -- Slot compatibility matrix (mirrors src/data/v22/goods.ts)
  v_allowed := (
    (p_slot_id = 'cabinet_top'     AND p_good_id IN ('home_moon_lamp','home_mug_pair','home_andes_globe','home_golden_plush','home_cookie_jar','home_handheld','card_s1_decor_vinyl')) OR
    (p_slot_id = 'sofa_side'       AND p_good_id IN ('home_moon_lamp','home_andes_globe','home_golden_plush','home_handheld')) OR
    (p_slot_id = 'table_side'      AND p_good_id IN ('home_mug_pair','home_cookie_jar','home_andes_globe')) OR
    (p_slot_id = 'kitchen_counter' AND p_good_id IN ('home_cookie_jar','home_mug_pair','card_s1_decor_vinyl')) OR
    (p_slot_id = 'entry_console'   AND p_good_id IN ('home_moon_lamp','home_andes_globe','home_golden_plush','home_handheld','card_s1_decor_vinyl')) OR
    (p_slot_id = 'window_upper'    AND p_good_id IN ('card_s1_decor_fairy_lights')) OR
    (p_slot_id IN ('wall_left','wall_right') AND p_good_id IN ('card_s1_decor_corkboard','card_s1_decor_andes_rug'))
  );
  IF NOT v_allowed THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotNotCompatible');
  END IF;

  INSERT INTO public.room_slots (room_id, slot_id) VALUES (v_auth.room_id, p_slot_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_slot FROM public.room_slots WHERE room_id = v_auth.room_id AND slot_id = p_slot_id FOR UPDATE;

  IF v_slot.slot_version <> p_expected_slot_version THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorKey', 'error.slotConflict',
      'conflictSlot', jsonb_build_object(
        'slotId', v_slot.slot_id, 'goodId', v_slot.good_id,
        'slotVersion', v_slot.slot_version, 'placedBy', v_slot.placed_by,
        'placedAt', CASE WHEN v_slot.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM v_slot.placed_at) * 1000)::bigint END
      )
    );
  END IF;

  -- Clear any previous slot holding the same good instance
  UPDATE public.room_slots
  SET good_instance_id = NULL, good_id = NULL, slot_version = slot_version + 1,
      placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND good_id = p_good_id AND slot_id <> p_slot_id;

  UPDATE public.room_slots
  SET good_instance_id = v_good.id, good_id = p_good_id, slot_version = slot_version + 1,
      placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND slot_id = p_slot_id
  RETURNING * INTO v_slot;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'slotId', v_slot.slot_id, 'goodId', v_slot.good_id, 'slotVersion', v_slot.slot_version);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'place_good', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_store_good(
  p_slot_id text,
  p_expected_slot_version integer,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_slot public.room_slots%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_slot FROM public.room_slots WHERE room_id = v_auth.room_id AND slot_id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotInvalid'); END IF;
  IF v_slot.slot_version <> p_expected_slot_version THEN
    RETURN jsonb_build_object(
      'ok', false, 'errorKey', 'error.slotConflict',
      'conflictSlot', jsonb_build_object('slotId', v_slot.slot_id, 'goodId', v_slot.good_id, 'slotVersion', v_slot.slot_version)
    );
  END IF;

  UPDATE public.room_slots
  SET good_instance_id = NULL, good_id = NULL, slot_version = slot_version + 1,
      placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND slot_id = p_slot_id
  RETURNING * INTO v_slot;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'slotId', v_slot.slot_id, 'slotVersion', v_slot.slot_version);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'store_good', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_bake_cookies(
  p_ingredients text[],
  p_confirm_order_impact boolean,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_jar public.cookie_jar_state%ROWTYPE;
  v_ing text;
  v_req record;
  v_qty int;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_cookie_jar') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned');
  END IF;
  IF COALESCE(array_length(p_ingredients, 1), 0) <> 2
     OR NOT public._sh_is_valid_ingredient(p_ingredients[1])
     OR NOT public._sh_is_valid_ingredient(p_ingredients[2]) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid');
  END IF;

  INSERT INTO public.cookie_jar_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_jar FROM public.cookie_jar_state WHERE room_id = v_auth.room_id FOR UPDATE;
  IF v_jar.cookie_count + 4 > 12 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cookieJarFull');
  END IF;

  FOR v_req IN SELECT ing_id, count(*)::int AS need FROM unnest(p_ingredients) AS ing_id GROUP BY ing_id LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_req.ing_id FOR UPDATE;
    IF COALESCE(v_qty, 0) < v_req.need THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.notEnoughIngredients');
    END IF;
  END LOOP;

  -- Check order impact using canonical active orders (caller confirms before deduct)
  IF NOT COALESCE(p_confirm_order_impact, false) AND EXISTS (
    SELECT 1 FROM public.meal_orders o
    WHERE o.room_id = v_auth.room_id AND o.status = 'active'
      AND EXISTS (
        SELECT 1 FROM public._sh_recipe_meta(o.recipe_id) m
        WHERE m.ingredients && p_ingredients
      )
  ) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.orderImpactWarning');
  END IF;

  FOREACH v_ing IN ARRAY p_ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now()
    WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;

  UPDATE public.cookie_jar_state
  SET cookie_count = cookie_count + 4, total_baked = total_baked + 4,
      last_baked_by = v_auth.player_key, last_baked_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id
  RETURNING * INTO v_jar;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'good_cookie_baked', p_action_id,
    jsonb_build_object('goodId', 'home_cookie_jar', 'count', v_jar.cookie_count));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'count', v_jar.cookie_count);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'bake_cookies', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_take_cookie(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_jar public.cookie_jar_state%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_jar FROM public.cookie_jar_state WHERE room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND OR v_jar.cookie_count <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cookieJarEmpty');
  END IF;

  UPDATE public.cookie_jar_state
  SET cookie_count = cookie_count - 1, total_taken = total_taken + 1,
      last_taken_by = v_auth.player_key, last_taken_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id
  RETURNING * INTO v_jar;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'count', v_jar.cookie_count);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'take_cookie', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Christmas Season (`christmas_01`) RPCs (Server Clock + Private Gifts)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_start_christmas_season(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_ends timestamptz := now() + interval '14 days';
  v_stars int;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  IF EXISTS (SELECT 1 FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonAlreadyStarted');
  END IF;

  INSERT INTO public.event_seasons (room_id, season_id, started_at, started_by, ends_at, cartridge_unlocked)
  VALUES (v_auth.room_id, 'christmas_01', now(), v_auth.player_key, v_ends, true)
  ON CONFLICT (room_id, season_id) DO UPDATE
    SET started_at = now(), started_by = v_auth.player_key, ends_at = v_ends, cartridge_unlocked = true, updated_at = now();

  INSERT INTO public.tree_state (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;
  INSERT INTO public.festive_pantry (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;

  v_stars := public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'join', NULL);
  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'fest_season_started', p_action_id,
    jsonb_build_object('seasonId', 'christmas_01', 'endsAt', (extract(epoch FROM v_ends) * 1000)::bigint));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'startedAt', (extract(epoch FROM now()) * 1000)::bigint, 'endsAt', (extract(epoch FROM v_ends) * 1000)::bigint, 'starsAwarded', v_stars);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'start_christmas_season', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_send_secret_gift(
  p_gift_type text,
  p_wrap_id text,
  p_note text,
  p_confirmed boolean,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_season public.event_seasons%ROWTYPE;
  v_recipient text;
  v_gift_id uuid;
  v_clean_note text := public._sh_clean_text(p_note, 800, true);
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted'); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded'); END IF;
  IF NOT COALESCE(p_confirmed, false) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotConfirmed'); END IF;
  IF p_gift_type NOT IN ('gift_bear','gift_globe','gift_mug','gift_musicbox','gift_house','gift_starlight')
     OR p_wrap_id NOT IN ('wrap_ruby','wrap_ice','wrap_mint','wrap_cookie') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotFound');
  END IF;
  IF EXISTS (SELECT 1 FROM public.secret_gifts WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND sender_player_key = v_auth.player_key) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftAlreadySent');
  END IF;

  v_recipient := public._sh_partner(v_auth.player_key);

  -- Public metadata row contains NO gift_type and NO note!
  INSERT INTO public.secret_gifts (room_id, season_id, sender_player_key, recipient_player_key, wrap_id)
  VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, v_recipient, p_wrap_id)
  RETURNING id INTO v_gift_id;

  -- Strictly isolated private payload row
  INSERT INTO public.secret_gift_private (gift_id, room_id, gift_type, note)
  VALUES (v_gift_id, v_auth.room_id, p_gift_type, v_clean_note);

  INSERT INTO public.delivery_items (room_id, kind, sender_player_key, recipient_player_key, ref_table, ref_id, summary_code)
  VALUES (v_auth.room_id, 'secret_gift', v_auth.player_key, v_recipient, 'secret_gifts', v_gift_id, 'unopened_gift');

  DELETE FROM public.secret_gift_drafts
  WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND owner_player_key = v_auth.player_key;

  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'gift_send', v_gift_id::text);
  PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_g01', v_auth.player_key);

  -- ZERO LEAK in events & footprints: NEVER include giftType or note!
  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'fest_gift_sent', p_action_id,
    jsonb_build_object('giftId', v_gift_id::text, 'recipient', v_recipient, 'wrapId', p_wrap_id));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'giftId', v_gift_id::text, 'recipient', v_recipient, 'wrapId', p_wrap_id, 'isUnopened', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'send_secret_gift', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

-- Recipient-only RPC to open secret gift (works even AFTER 14-day season ends!)
CREATE OR REPLACE FUNCTION public.rpc_open_secret_gift(p_gift_id uuid, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_gift public.secret_gifts%ROWTYPE;
  v_priv public.secret_gift_private%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_gift FROM public.secret_gifts WHERE id = p_gift_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotFound'); END IF;
  IF v_gift.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours'); END IF;
  IF v_gift.opened_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftAlreadyOpened'); END IF;

  SELECT * INTO v_priv FROM public.secret_gift_private WHERE gift_id = v_gift.id AND room_id = v_auth.room_id FOR UPDATE;

  UPDATE public.secret_gifts
  SET opened_at = now(), opened_by = v_auth.player_key,
      revealed_gift_type = v_priv.gift_type, revealed_note = v_priv.note
  WHERE id = v_gift.id;

  UPDATE public.delivery_items SET claimed_at = now(), claimed_by = v_auth.player_key
  WHERE room_id = v_auth.room_id AND ref_table = 'secret_gifts' AND ref_id = v_gift.id;

  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'gift_receive', v_gift.id::text || '_recv');
  PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_c02', v_auth.player_key);

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'fest_gift_opened', p_action_id,
    jsonb_build_object('giftId', v_gift.id::text, 'sender', v_gift.sender_player_key));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'giftId', v_gift.id::text, 'giftType', v_priv.gift_type, 'note', v_priv.note);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'open_secret_gift', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_claim_stocking_item(p_item_id uuid, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_item public.stocking_items%ROWTYPE;
  v_priv public.stocking_item_private%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_item FROM public.stocking_items WHERE id = p_item_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingItemNotFound'); END IF;
  IF v_item.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours'); END IF;
  IF v_item.claimed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed'); END IF;

  SELECT * INTO v_priv FROM public.stocking_item_private WHERE item_id = v_item.id AND room_id = v_auth.room_id FOR UPDATE;

  UPDATE public.stocking_items
  SET claimed_at = now(), claimed_by = v_auth.player_key,
      revealed_sample_kind = v_priv.sample_kind,
      revealed_ingredient_id = v_priv.ingredient_id,
      revealed_festive_dish_id = v_priv.festive_dish_id,
      revealed_festive_recipe_id = v_priv.festive_recipe_id,
      revealed_pet_egg_pet_id = v_priv.pet_egg_pet_id,
      revealed_message = v_priv.message
  WHERE id = v_item.id;

  -- Conservation: return deducted real ingredient or consume gifted festive dish once
  IF v_item.payload_kind = 'ingredient' AND v_priv.ingredient_id IS NOT NULL THEN
    INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
    VALUES (v_auth.room_id, v_priv.ingredient_id, 1, now())
    ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
  ELSIF v_item.payload_kind = 'festive_dish' AND v_priv.festive_dish_id IS NOT NULL THEN
    UPDATE public.festive_meals
    SET status = 'consumed', consumed_at = now(), consumed_by = v_auth.player_key
    WHERE id = v_priv.festive_dish_id AND room_id = v_auth.room_id AND status = 'gifted_stocking';
  END IF;

  UPDATE public.delivery_items SET claimed_at = now(), claimed_by = v_auth.player_key
  WHERE room_id = v_auth.room_id AND ref_table = 'stocking_items' AND ref_id = v_item.id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'fest_stocking_claimed', p_action_id,
    jsonb_build_object('stockingItemId', v_item.id::text, 'payloadKind', v_item.payload_kind));
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'itemId', v_item.id::text, 'payloadKind', v_item.payload_kind, 'message', v_priv.message);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_stocking_item', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Scheme B Catch Game RPCs (Server-Issued Seed & Unverified Score Guard)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_start_catch_run(p_challenge_id uuid DEFAULT NULL, p_action_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_ch public.game_challenges%ROWTYPE;
  v_seed bigint;
  v_rules text := 'v22-catch-1';
  v_run_id uuid;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  IF p_action_id IS NOT NULL THEN
    v_res := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
    IF v_res IS NOT NULL THEN RETURN v_res; END IF;
  END IF;

  IF p_challenge_id IS NOT NULL THEN
    SELECT * INTO v_ch FROM public.game_challenges WHERE id = p_challenge_id AND room_id = v_auth.room_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeNotFound'); END IF;
    IF v_ch.target_seat <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat'); END IF;
    IF v_ch.response_run_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeAlreadyDone'); END IF;
    v_seed := v_ch.seed;
    v_rules := v_ch.rules_version;
  ELSE
    -- Server-generated CSPRNG positive 31-bit integer seed
    v_seed := abs(('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::int)::bigint;
  END IF;

  INSERT INTO public.game_runs (room_id, player_key, challenge_id, seed, rules_version, status, authority_status, started_at)
  VALUES (v_auth.room_id, v_auth.player_key, p_challenge_id, v_seed, v_rules, 'in_progress', 'unverified', now())
  RETURNING id INTO v_run_id;

  v_res := jsonb_build_object('ok', true, 'runId', v_run_id::text, 'seed', v_seed, 'rulesVersion', v_rules, 'authorityStatus', 'unverified');
  IF p_action_id IS NOT NULL THEN
    PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'start_catch_run', v_res);
  END IF;
  RETURN v_res;
END;
$$;

-- Submits a run started via `rpc_start_catch_run`.
-- CRITICAL: Flags `authority_status = 'unverified'` until a future server-side
-- deterministic replay verifier checks `p_replay_inputs`. FORBIDS granting
-- permanent rewards or unverified-score tree stars while `unverified`.
CREATE OR REPLACE FUNCTION public.rpc_submit_catch_run(
  p_run_id uuid,
  p_score integer,
  p_max_combo integer,
  p_caught_count integer,
  p_missed_count integer,
  p_replay_inputs jsonb,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_run public.game_runs%ROWTYPE;
  v_ch public.game_challenges%ROWTYPE;
  v_elapsed_ms integer;
  v_diff integer;
  v_outcome text;
  v_require_verified_for_star constant boolean := true;
  v_star_awarded boolean := false;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key), 'idempotentReplay', true);
  END IF;

  SELECT * INTO v_run FROM public.game_runs WHERE id = p_run_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun'); END IF;
  IF v_run.player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat'); END IF;
  IF v_run.status <> 'in_progress' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun'); END IF;

  -- Server wall-clock duration guard (cannot submit faster than 44.5s real play)
  v_elapsed_ms := (extract(epoch FROM (now() - v_run.started_at)) * 1000)::integer;
  IF v_elapsed_ms < 44500 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun');
  END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > 5000 OR COALESCE(p_max_combo, -1) < 0 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun');
  END IF;
  IF p_replay_inputs IS NOT NULL AND octet_length(p_replay_inputs::text) > 65536 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun');
  END IF;

  -- Always mark 'unverified' until deterministic replay verifier validates inputs!
  UPDATE public.game_runs
  SET status = 'submitted',
      authority_status = 'unverified',
      score = p_score,
      max_combo = p_max_combo,
      caught_count = GREATEST(0, COALESCE(p_caught_count, 0)),
      missed_count = GREATEST(0, COALESCE(p_missed_count, 0)),
      duration_ms = LEAST(600000, v_elapsed_ms),
      replay_inputs = p_replay_inputs,
      finished_at = now(),
      star_awarded = false,
      permanent_reward_granted = false
  WHERE id = v_run.id;

  -- Do NOT award tree stars or permanent rewards from unverified scores
  IF NOT v_require_verified_for_star THEN
    v_star_awarded := public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'catch_run', v_run.id::text) > 0;
  END IF;

  -- Optional single formal challenge response (carries authority_status = 'unverified')
  IF v_run.challenge_id IS NOT NULL THEN
    SELECT * INTO v_ch FROM public.game_challenges WHERE id = v_run.challenge_id AND room_id = v_auth.room_id FOR UPDATE;
    IF FOUND AND v_ch.target_seat = v_auth.player_key AND v_ch.response_run_id IS NULL THEN
      v_diff := p_score - v_ch.origin_score;
      v_outcome := CASE WHEN v_diff > 0 THEN 'win' WHEN v_diff < 0 THEN 'loss' ELSE 'tie' END;
      UPDATE public.game_challenges
      SET response_run_id = v_run.id, response_score = p_score, response_max_combo = p_max_combo,
          response_diff = v_diff, response_outcome = v_outcome, response_authority_status = 'unverified',
          response_completed_at = now(), response_completed_by = v_auth.player_key
      WHERE id = v_ch.id;
      PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'catch_challenge_completed', p_action_id,
        jsonb_build_object('challengeId', v_ch.id::text, 'outcome', v_outcome, 'authorityStatus', 'unverified'));
    END IF;
  END IF;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'runId', v_run.id::text, 'score', p_score, 'authorityStatus', 'unverified', 'starAwarded', v_star_awarded);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'submit_catch_run', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v22(v_auth.room_id, v_auth.player_key));
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Least-Privilege Function Grants (CRITICAL: revoke ALL _sh_* helpers!)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._sh_is_valid_ingredient(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_local_basket_date_v22(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_shanghai_week_key(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_clean_text(text, int, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_compute_tree_stage(int, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_receipt(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_save_receipt(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_append_footprint_v22(uuid, text, text, text, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_pet_egg_for_day(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_try_award_tree_star_v22(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_unlock_memory_v22(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_pack_mailbox_v22(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_build_snapshot_v22(uuid, text) FROM PUBLIC, anon, authenticated;

-- Client-callable V2.2 RPC drafts (authenticated role only; anonymous sign-in receives authenticated)
REVOKE ALL ON FUNCTION public.rpc_get_room_snapshot_v22() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_open_pack(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_gift_pack(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_place_good(text, text, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_store_good(text, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_bake_cookies(text[], boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_take_cookie(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_start_christmas_season(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_send_secret_gift(text, text, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_open_secret_gift(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_claim_stocking_item(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_start_catch_run(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_submit_catch_run(uuid, integer, integer, integer, integer, jsonb, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_get_room_snapshot_v22() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_open_pack(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_gift_pack(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_place_good(text, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_store_good(text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_bake_cookies(text[], boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_take_cookie(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_start_christmas_season(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_send_secret_gift(text, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_open_secret_gift(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_claim_stocking_item(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_start_catch_run(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_submit_catch_run(uuid, integer, integer, integer, integer, jsonb, text) TO authenticated;

-- ============================================================================
-- ADDITIONAL RPC SIGNATURES TO AUTHOR BEFORE CLOUD ROLLOUT
-- (Documented 1:1 with exact params, errors, idempotency & locks in
--  `docs/V2.2_BACKEND_CONTRACT.md` §4 & `supabase/drafts/v22/adapterDraft.ts`):
--   * V2.1 prereq: rpc_set_share_footprints, rpc_set_map_plaques,
--     rpc_update_tutorial, rpc_grant_tutorial_kit, rpc_set_deferred_naming,
--     rpc_place_order, rpc_withdraw_order, rpc_exchange_leftovers,
--     rpc_set_timeline_stamp, rpc_set_card_review
--   * Home goods: rpc_set_moon_lamp_state, rpc_send_mug_drink,
--     rpc_claim_mug_drink, rpc_shake_snow_globe, rpc_hug_golden_plush,
--     rpc_toggle_fairy_lights, rpc_update_vinyl_controls, rpc_toggle_corkboard_pin
--   * Christmas: rpc_join_christmas_season, rpc_set_christmas_visual_enabled,
--     rpc_hang_tree_stars, rpc_light_christmas_tree, rpc_replay_tree_light,
--     rpc_save_secret_gift_draft, rpc_reply_and_place_secret_gift,
--     rpc_send_stocking_item, rpc_claim_pet_stocking_egg,
--     rpc_claim_festive_starter_pack, rpc_claim_festive_daily_pack,
--     rpc_exchange_surplus_for_festive_material, rpc_cook_festive_dish,
--     rpc_consume_festive_dish, rpc_prepare_festive_dinner_part,
--     rpc_enjoy_festive_dinner, rpc_stamp_memory, rpc_send_weather_effect,
--     rpc_consume_weather_effect, rpc_replay_weather_effect
--   * Catch game: rpc_create_catch_challenge, rpc_stamp_catch_challenge
-- ============================================================================

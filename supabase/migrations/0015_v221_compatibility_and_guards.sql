-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0015: Compatibility, Provisioning & Guards
-- ============================================================================
-- Formal incremental migration on top of 0001..0014.
--   1. Upgrades `public.admin_create_shared_home(text)` so newly provisioned
--      shared homes start cleanly at V2.2.1 (`schema_version = 4`,
--      `room_generation = 1`, `pending_starter_naming = true`, G01 bond = 15,
--      `last_adoption_at = NULL`, canonical 16 ingredients, 2 welcome packs
--      with isolated `card_pack_private` rows, 8 room slots, unstarted
--      christmas_01 season). Strictly revoked from PUBLIC/anon/authenticated.
--   2. Adds lightweight write-integrity triggers forbidding retired ingredient
--      IDs (`ing_cn_ribs`, `ing_rare_*`) and retired `acc_*` card IDs.
--   3. Executes final post-migration schema & Realtime invariant assertions.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. V2.2.1-clean room provisioning (`admin_create_shared_home`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_shared_home(p_room_name text DEFAULT '晨暮小家')
RETURNS TABLE(room_id uuid, cn_invite_token text, cl_invite_token text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_room_id uuid;
  v_cn_id uuid;
  v_cl_id uuid;
  v_cn_token text;
  v_cl_token text;
  v_ing text;
  v_pet text;
  v_slot text;
  v_pack_cn uuid;
  v_pack_cl uuid;
BEGIN
  INSERT INTO public.rooms (name, schema_version, room_generation, pending_starter_naming, tutorial_kit_granted_by, stats)
  VALUES (
    COALESCE(NULLIF(btrim(p_room_name), ''), '晨暮小家'),
    4,
    1,
    true,
    NULL,
    jsonb_build_object(
      'totalRelaysCompleted', 0,
      'totalRescuesCompleted', 0,
      'totalBothOnlineCount', 0,
      'lastBothOnlineAt', null,
      'seasonsSeen', jsonb_build_array(public._sh_local_season('cn', now())),
      'basketRotationCursor', jsonb_build_object('cn', 0, 'cl', 0),
      'petGiftPityCounter', 0,
      'lastDailyStampDate', jsonb_build_object('cn', null, 'cl', null),
      'weeklyLoopStamps', '{}'::jsonb,
      'weeklyExchangeCounts', '{}'::jsonb,
      'totalPacksOpened', 0,
      'totalOrdersFulfilled', 0,
      'totalWishesCompleted', 0
    )
  )
  RETURNING id INTO v_room_id;

  -- Future space reservations
  INSERT INTO public.room_spaces (room_id, space_id, is_open) VALUES
    (v_room_id, 'floor1', true),
    (v_room_id, 'floor2', false),
    (v_room_id, 'backyard', false),
    (v_room_id, 'treehouse', false),
    (v_room_id, 'floor3', false),
    (v_room_id, 'rooftop', false);

  INSERT INTO public.room_members (room_id, player_key, display_name, timezone, locale)
  VALUES (v_room_id, 'cn', '上海', 'Asia/Shanghai', 'zh-CN')
  RETURNING id INTO v_cn_id;

  INSERT INTO public.room_members (room_id, player_key, display_name, timezone, locale)
  VALUES (v_room_id, 'cl', 'Santiago', 'America/Santiago', 'es-CL')
  RETURNING id INTO v_cl_id;

  -- Canonical 16 ingredients (V2.2 aligned; zero retired IDs)
  FOREACH v_ing IN ARRAY ARRAY[
    'ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_pork','ing_cn_redbean','ing_cn_matcha',
    'ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry',
    'ing_sp_herb','ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey'
  ] LOOP
    INSERT INTO public.inventory (room_id, ingredient_id, quantity)
    VALUES (
      v_room_id,
      v_ing,
      CASE WHEN v_ing IN ('ing_cn_shrimp','ing_cn_veggie','ing_cl_avocado','ing_cl_tomato') THEN 1 ELSE 0 END
    );
  END LOOP;

  -- 12 pets (G01 starter bond=15, unlocked_by=NULL until first seat confirms!)
  FOREACH v_pet IN ARRAY ARRAY['c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'] LOOP
    INSERT INTO public.room_pets (room_id, pet_id, unlocked_at, unlocked_by, bond, stage)
    VALUES (
      v_room_id,
      v_pet,
      CASE WHEN v_pet = 'g01' THEN now() ELSE NULL END,
      NULL,
      CASE WHEN v_pet = 'g01' THEN 15 ELSE 0 END,
      CASE WHEN v_pet = 'g01' THEN 1 ELSE 0 END
    );
  END LOOP;

  INSERT INTO public.garden_state (room_id, herb_status, herb_next_harvest_at)
  VALUES (v_room_id, 'harvestable', now());

  -- Stamp card, Antipode-1 series & 2 welcome packs (private payload isolated)
  INSERT INTO public.stamp_cards (room_id) VALUES (v_room_id);
  INSERT INTO public.series_state (room_id, series_id, welcome_issued_cn, welcome_issued_cl, next_pack_serial)
  VALUES (v_room_id, 'antipode-1', true, true, 3);

  INSERT INTO public.card_packs (room_id, series_id, kind, recipient_player_key, original_recipient_player_key, serial)
  VALUES (v_room_id, 'antipode-1', 'welcome', 'cn', 'cn', 1) RETURNING id INTO v_pack_cn;
  INSERT INTO public.card_packs (room_id, series_id, kind, recipient_player_key, original_recipient_player_key, serial)
  VALUES (v_room_id, 'antipode-1', 'welcome', 'cl', 'cl', 2) RETURNING id INTO v_pack_cl;

  INSERT INTO public.card_pack_private (pack_id, room_id, card_id)
  VALUES (v_pack_cn, v_room_id, 'home_moon_lamp'), (v_pack_cl, v_room_id, 'home_mug_pair');

  PERFORM public._sh_ensure_series_initialized(v_room_id);
  UPDATE public.series_cards SET reserved_pack_id = v_pack_cn, reserved_for = 'cn', reserved_kind = 'welcome'
  WHERE series_cards.room_id = v_room_id AND series_id = 'antipode-1' AND card_id = 'home_moon_lamp';
  UPDATE public.series_cards SET reserved_pack_id = v_pack_cl, reserved_for = 'cl', reserved_kind = 'welcome'
  WHERE series_cards.room_id = v_room_id AND series_id = 'antipode-1' AND card_id = 'home_mug_pair';

  -- Home goods slots & default device states
  FOREACH v_slot IN ARRAY ARRAY['cabinet_top','sofa_side','table_side','kitchen_counter','entry_console','window_upper','wall_left','wall_right'] LOOP
    INSERT INTO public.room_slots (room_id, slot_id) VALUES (v_room_id, v_slot);
  END LOOP;
  INSERT INTO public.moon_lamp_state (room_id) VALUES (v_room_id);
  INSERT INTO public.cookie_jar_state (room_id) VALUES (v_room_id);
  INSERT INTO public.decor_controls_state (room_id) VALUES (v_room_id);

  -- Unstarted Christmas season & pantry
  INSERT INTO public.event_seasons (room_id, season_id) VALUES (v_room_id, 'christmas_01');
  INSERT INTO public.tree_state (room_id, season_id) VALUES (v_room_id, 'christmas_01');
  INSERT INTO public.festive_pantry (room_id, season_id) VALUES (v_room_id, 'christmas_01');

  -- V2.2.1 pet pacing (`last_adoption_at = NULL` until first seat confirms!)
  INSERT INTO public.pet_pacing_state (room_id, last_adoption_at, total_adopted) VALUES (v_room_id, NULL, 1);
  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_room_id);

  PERFORM public._sh_ensure_initial_wishes(v_room_id);

  -- Generate two high-entropy 192-bit invite tokens (stored ONLY as SHA-256 digests!)
  v_cn_token := 'cn_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_cl_token := 'cl_' || encode(extensions.gen_random_bytes(24), 'hex');

  INSERT INTO public.room_invites (room_id, member_id, player_key, token_digest)
  VALUES
    (v_room_id, v_cn_id, 'cn', public._sh_hash_token(v_cn_token)),
    (v_room_id, v_cl_id, 'cl', public._sh_hash_token(v_cl_token));

  PERFORM public._sh_ensure_baskets(v_room_id);

  RETURN QUERY SELECT v_room_id, v_cn_token, v_cl_token;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_shared_home(text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Canonical ID write-integrity triggers (block legacy ID drift)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sh_guard_no_legacy_ingredient()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public._sh_is_valid_ingredient(NEW.ingredient_id) THEN
    RAISE EXCEPTION 'INVALID_INGREDIENT_ID: %', NEW.ingredient_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._sh_guard_no_legacy_ingredient() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_inventory_canonical_ingredient ON public.inventory;
CREATE TRIGGER trg_inventory_canonical_ingredient
  BEFORE INSERT OR UPDATE OF ingredient_id ON public.inventory
  FOR EACH ROW
  EXECUTE FUNCTION public._sh_guard_no_legacy_ingredient();

CREATE OR REPLACE FUNCTION public._sh_guard_no_legacy_card_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF left(NEW.card_id, 4) = 'acc_' THEN
    RAISE EXCEPTION 'RETIRED_ACCESSORY_CARD_ID: %', NEW.card_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._sh_guard_no_legacy_card_id() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_series_cards_no_retired_acc ON public.series_cards;
CREATE TRIGGER trg_series_cards_no_retired_acc
  BEFORE INSERT OR UPDATE OF card_id ON public.series_cards
  FOR EACH ROW
  EXECUTE FUNCTION public._sh_guard_no_legacy_card_id();

-- ----------------------------------------------------------------------------
-- 3. Post-migration invariant checks (fail fast if any prerequisite drifted)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_required_tables text[] := ARRAY[
    'stamp_cards','stamp_card_slots','stamp_loop_receipts','weekly_exchange_ledger',
    'wish_slots','series_state','card_packs','card_pack_private','series_cards',
    'series_card_reviews','meal_orders','footprints','timeline_stamps',
    'good_instances','room_slots','delivery_items','moon_lamp_state','cookie_jar_state',
    'mug_drink_slots','decor_controls_state','corkboard_pins','snow_petal_effects',
    'event_seasons','tree_state','star_ledger','secret_gift_drafts','secret_gifts',
    'secret_gift_private','stocking_items','stocking_item_private','stocking_send_daily',
    'stocking_pet_egg_claims','festive_pantry','festive_daily_pack_claims',
    'festive_recipe_unlocks','festive_meals','festive_dinner','album_unlocks','santa_notes',
    'game_runs','game_challenges','pet_pacing_state','pet_pacing_counters',
    'pet_mutual_help_records','pet_candidates','pet_visitors','pet_shared_daily_bond','pet_milestones'
  ];
  v_bad_count bigint;
  v_missing_backfill text[];
BEGIN
  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_0015_MISSING_TABLE: public.%', v_tbl;
    END IF;
  END LOOP;

  -- Every existing room must have singleton V2.1/V2.2/V2.2.1 rows provisioned
  SELECT array_agg(chk.name ORDER BY chk.name) INTO v_missing_backfill
  FROM (VALUES
    ('stamp_cards',          EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.stamp_cards t WHERE t.room_id = r.id))),
    ('series_state',         EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.series_state t WHERE t.room_id = r.id AND t.series_id = 'antipode-1'))),
    ('moon_lamp_state',      EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.moon_lamp_state t WHERE t.room_id = r.id))),
    ('cookie_jar_state',     EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.cookie_jar_state t WHERE t.room_id = r.id))),
    ('decor_controls_state', EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.decor_controls_state t WHERE t.room_id = r.id))),
    ('event_seasons',        EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.event_seasons t WHERE t.room_id = r.id AND t.season_id = 'christmas_01'))),
    ('tree_state',           EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.tree_state t WHERE t.room_id = r.id AND t.season_id = 'christmas_01'))),
    ('festive_pantry',       EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.festive_pantry t WHERE t.room_id = r.id AND t.season_id = 'christmas_01'))),
    ('pet_pacing_state',     EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.pet_pacing_state t WHERE t.room_id = r.id))),
    ('pet_pacing_counters',  EXISTS (SELECT 1 FROM public.rooms r WHERE NOT EXISTS (SELECT 1 FROM public.pet_pacing_counters t WHERE t.room_id = r.id)))
  ) AS chk(name, is_missing)
  WHERE chk.is_missing;

  IF v_missing_backfill IS NOT NULL THEN
    RAISE EXCEPTION 'MIGRATION_0015_MISSING_ROOM_BACKFILL: %', array_to_string(v_missing_backfill, ', ');
  END IF;

  -- Legacy ID hygiene
  SELECT count(*) INTO v_bad_count
  FROM public.inventory
  WHERE NOT public._sh_is_valid_ingredient(ingredient_id);
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0015_INVALID_INVENTORY_IDS: % rows', v_bad_count;
  END IF;

  SELECT count(*) INTO v_bad_count
  FROM public.series_cards
  WHERE left(card_id, 4) = 'acc_';
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0015_RETIRED_CARD_IDS: % rows', v_bad_count;
  END IF;

  -- V1 compatibility RPC preserved
  IF to_regprocedure('public.get_room_snapshot()') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_0015_MISSING_V1_COMPAT_RPC: public.get_room_snapshot()';
  END IF;

  -- Service-role catch verifier RPC present
  IF to_regprocedure('public.service_finalize_catch_verification(uuid,text,integer,integer,integer,integer,text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_0015_MISSING_CATCH_VERIFIER_RPC';
  END IF;

  -- Realtime publication strictly limited to public.rooms
  SELECT count(*) INTO v_bad_count
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename <> 'rooms';
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0015_REALTIME_SCOPE_DRIFT: % unexpected tables', v_bad_count;
  END IF;
END $$;

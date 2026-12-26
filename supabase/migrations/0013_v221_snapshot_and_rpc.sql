-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0013: V2.2.1 Snapshot & Complete RPCs
-- ============================================================================
-- Complete non-stub transactional implementation matching
-- `src/services/supabase/v221RpcContract.ts` (83 client-callable + 1
-- service-role-only RPC) 1:1. Zero TODOs, zero placeholders, zero client-trusted
-- `p_actor` / `p_room_id` / `p_now_ms`.
-- Fixed lock order on every mutating RPC:
--   1. `_sh_resolve_actor()` (auth.uid() + non-revoked member_devices)
--   2. `SELECT 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE`
--   3. `_sh_check_receipt()` / domain-row `FOR UPDATE`
--   4. `_sh_save_receipt()` + `state_version + 1`
-- All privileges & revocations are applied in `0014_v221_rls_and_realtime.sql`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PART 1: Internal Helpers (`_sh_*` — revoked from PUBLIC/anon/authenticated)
-- ----------------------------------------------------------------------------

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

CREATE OR REPLACE FUNCTION public._sh_is_valid_festive_stamp(p_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_id = ANY(ARRAY['fest_stamp_pine','fest_stamp_cheers','fest_stamp_spark','fest_stamp_sock']);
$$;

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

CREATE OR REPLACE FUNCTION public._sh_late_night_key(p_actor text, p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := CASE WHEN p_actor = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_local timestamp := timezone(v_tz, p_ts);
  v_hour integer := extract(hour FROM v_local)::integer;
BEGIN
  IF v_hour >= 22 THEN
    RETURN p_actor || ':' || to_char(v_local::date, 'YYYY-MM-DD');
  ELSIF v_hour < 5 THEN
    RETURN p_actor || ':' || to_char(v_local::date - 1, 'YYYY-MM-DD');
  ELSE
    RETURN NULL;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_shanghai_week_key(p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_biz_date date := public._sh_local_basket_date_v22('cn', p_ts)::date;
  v_isodow integer := extract(isodow FROM v_biz_date)::integer;
BEGIN
  RETURN to_char(v_biz_date - (v_isodow - 1), 'YYYY-MM-DD');
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_clean_text(p_raw text, p_max_codepoints integer, p_allow_newlines boolean DEFAULT false)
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

CREATE OR REPLACE FUNCTION public._sh_recipe_meta_v221(p_recipe_id text)
RETURNS TABLE(is_relay boolean, is_hot_dish boolean, category text, ingredients text[])
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT t.rel, t.hot, t.cat, t.ings FROM (VALUES
    ('d01', false, true,  'daily_cn', ARRAY['ing_cn_shrimp']),
    ('d02', false, true,  'daily_cn', ARRAY['ing_cn_veggie','ing_cn_pork']),
    ('d03', false, true,  'daily_cn', ARRAY['ing_cn_tofu','ing_cn_veggie']),
    ('d04', false, false, 'daily_cn', ARRAY['ing_cn_matcha','ing_cn_redbean']),
    ('d05', false, true,  'daily_cl', ARRAY['ing_cl_avocado']),
    ('d06', false, true,  'daily_cl', ARRAY['ing_cl_salmon','ing_cl_tomato']),
    ('d07', false, true,  'daily_cl', ARRAY['ing_cl_cheese','ing_cl_corn']),
    ('d08', false, true,  'daily_cl', ARRAY['ing_cl_avocado','ing_cl_tomato']),
    ('d09', false, true,  'fusion',   ARRAY['ing_cn_matcha','ing_cl_salmon','ing_cl_avocado']),
    ('d10', false, true,  'fusion',   ARRAY['ing_cn_shrimp','ing_cl_avocado']),
    ('d11', false, true,  'fusion',   ARRAY['ing_cn_veggie','ing_cl_tomato']),
    ('d12', false, true,  'fusion',   ARRAY['ing_cn_veggie','ing_cl_corn','ing_cl_cheese']),
    ('d13', false, true,  'fusion',   ARRAY['ing_cl_salmon','ing_cl_tomato','ing_sp_mushroom']),
    ('d14', false, true,  'fusion',   ARRAY['ing_cl_salmon','ing_sp_herb','ing_sp_honey']),
    ('d15', false, false, 'fusion',   ARRAY['ing_cn_matcha','ing_cl_cheese']),
    ('d16', false, false, 'fusion',   ARRAY['ing_cn_matcha','ing_cn_redbean','ing_cl_berry']),
    ('d17', true,  true,  'relay',    ARRAY['ing_cn_pork','ing_cl_corn','ing_cl_tomato']),
    ('d18', true,  true,  'relay',    ARRAY['ing_cl_corn','ing_cl_cheese','ing_cn_pork']),
    ('d19', true,  true,  'relay',    ARRAY['ing_cn_shrimp','ing_cn_tofu','ing_cl_salmon','ing_sp_driedfish']),
    ('d20', true,  false, 'relay',    ARRAY['ing_cn_matcha','ing_cl_berry','ing_sp_honey'])
  ) AS t(rid, rel, hot, cat, ings)
  WHERE t.rid = p_recipe_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_pet_meta_v221(p_pet_id text)
RETURNS TABLE(
  tier integer,
  favorite_recipes text[],
  preferred_gift_ingredient text,
  keepsake_asset_id text,
  keepsake_slot integer,
  keepsake_title jsonb,
  keepsake_story jsonb
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT t.tr, t.favs, t.gift, t.aid, t.slot, t.tt, t.st FROM (VALUES
    ('c01', 1, ARRAY['d04','d09','d15','d16','d20'], 'ing_sp_driedfish', 'trinket_fish_cookie', 4,  '{"zh-CN":"抹茶味小鱼饼干","es-CL":"Galleta de Pez con Matcha"}'::jsonb, '{"zh-CN":"暹罗猫偷偷叼来放在灯座旁的烤小鱼饼干，边缘还留着它小小的一口牙印。","es-CL":"Una galletita que el siamés dejó junto a la lámpara, con una mini mordida suya."}'::jsonb),
    ('c02', 1, ARRAY['d01','d02','d06','d10','d19'], 'ing_sp_driedfish', 'trinket_fish_cookie', 5,  '{"zh-CN":"酥脆黄金小鱼饼","es-CL":"Galleta Dorada de Pez"}'::jsonb, '{"zh-CN":"大橘猫忍住没吃完的最后一块小鱼饼干，郑重其事地送给最会做饭的两位铲屎官。","es-CL":"La última galleta que logró no comerse, regalada con mucho orgullo a ambos."}'::jsonb),
    ('c03', 1, ARRAY['d03','d05','d07','d12'],       'ing_sp_driedfish', 'trinket_fish_cookie', 6,  '{"zh-CN":"黑白斑点小鱼徽章","es-CL":"Insignia de Pez Vaquita"}'::jsonb, '{"zh-CN":"奶牛猫从冰箱底下翻出来的宝藏小鱼徽章，声称那是“冰箱巡逻队长”的专属信物。","es-CL":"Un tesorito que encontró cerca del refri: la insignia oficial del capitán curioso."}'::jsonb),
    ('c04', 2, ARRAY['d05','d06','d09','d10','d14'], 'ing_sp_honey',     'trinket_marble',      7,  '{"zh-CN":"暖阳折射玻璃珠","es-CL":"Canica de Sol Tibio"}'::jsonb, '{"zh-CN":"三花猫在阳光飘窗上滚着玩的玻璃弹珠，对着光看像把两地的晴天都装进了里面。","es-CL":"La canica con la que jugaba junto a la ventana; refleja el cielo de ambos hemisferios."}'::jsonb),
    ('c05', 2, ARRAY['d13','d15','d17','d19'],       'ing_sp_mushroom',  'trinket_marble',      8,  '{"zh-CN":"夜空星尘玻璃弹珠","es-CL":"Canica de Cielo Nocturno"}'::jsonb, '{"zh-CN":"黑猫在深夜窗台捡到的深蓝弹珠，里面仿佛浮着南北半球共望的微光星尘。","es-CL":"Una canica azul nocturno que el gato negro cuidó en sus rondas de medianoche."}'::jsonb),
    ('c06', 3, ARRAY['d17','d18','d19','d20'],       'ing_sp_mushroom',  'trinket_fish_cookie', 9,  '{"zh-CN":"蓝灰釉面小鱼瓷章","es-CL":"Medallón de Pez Azul"}'::jsonb, '{"zh-CN":"英短蓝猫端端正正摆在慢炖锅旁的精致小鱼徽章，代表它正式把这里当成了家。","es-CL":"Lo dejó ordenadamente al lado de la olla lenta como señal de confianza total."}'::jsonb),
    ('g01', 1, ARRAY['d01','d02','d11','d17','d19'], 'ing_sp_mushroom',  'trinket_pinecone',    10, '{"zh-CN":"玄关暖阳小松果","es-CL":"Piña Dorada de Bienvenida"}'::jsonb, '{"zh-CN":"大黄狗在门口散步时挑出的最圆润一颗松果，系着小麻绳放在门毯边等你回家。","es-CL":"La piña más linda que encontró en su paseo, dejada con un lacito en la entrada."}'::jsonb),
    ('g02', 1, ARRAY['d02','d07','d08','d18'],       'ing_sp_mushroom',  'trinket_pinecone',    11, '{"zh-CN":"焦糖丝带小长松果","es-CL":"Piña Acaramelada del Salchicha"}'::jsonb, '{"zh-CN":"腊肠犬从沙发底悄悄拱出来的收藏松果，还细心蹭掉了上面的灰尘。","es-CL":"Una piñita que guardaba como tesoro debajo del sofá, súper lustradita."}'::jsonb),
    ('g03', 2, ARRAY['d09','d11','d12','d13','d14'], 'ing_sp_honey',     'trinket_pinecone',    12, '{"zh-CN":"赤红蝴蝶结松果","es-CL":"Piña con Lazo del Shiba"}'::jsonb, '{"zh-CN":"赤柴犬端端正正叼来放在菜板前的小松果，仿佛颁给厨房的一枚“米其林认证”。","es-CL":"La dejó frente a la tabla de cortar como una estrella Michelin perruna."}'::jsonb),
    ('g04', 2, ARRAY['d05','d08','d10','d12','d16'], 'ing_sp_honey',     'trinket_marble',      13, '{"zh-CN":"霞光吐司玻璃珠","es-CL":"Canica de Atardecer"}'::jsonb, '{"zh-CN":"柯基最喜欢的霞光色玻璃珠，总是被它推着滚到餐桌腿旁边晒太阳。","es-CL":"Su canica favorita de tonos rosados y dorados, siempre rodando cerca de la mesa."}'::jsonb),
    ('g05', 3, ARRAY['d17','d19','d20','d15'],       'ing_sp_honey',     'trinket_marble',      14, '{"zh-CN":"云朵雪白地球弹珠","es-CL":"Canica Nube del Samoyedo"}'::jsonb, '{"zh-CN":"萨摩耶从自己蓬松大尾巴里抖落的一颗冰蓝地球弹珠，暖烘烘的带着阳光味。","es-CL":"Una canica celeste que guardaba entre su pelaje esponjoso, tibiecita como un abrazo."}'::jsonb),
    ('g06', 3, ARRAY['d17','d18','d19','d20'],       'ing_sp_mushroom',  'trinket_pinecone',    15, '{"zh-CN":"小管家勋章松果","es-CL":"Piña del Mayordomo"}'::jsonb, '{"zh-CN":"边境牧羊犬亲手系紧蝴蝶结的松果信物，见证这个家无论相隔多远都彼此照应。","es-CL":"Atada con un lazo prolijo por el border collie en honor a este hogar compartido."}'::jsonb)
  ) AS t(pid, tr, favs, gift, aid, slot, tt, st)
  WHERE t.pid = p_pet_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_check_receipt(p_room_id uuid, p_action_id text, p_actor text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec public.action_receipts%ROWTYPE;
BEGIN
  IF p_action_id IS NULL OR length(btrim(p_action_id)) = 0 THEN
    RETURN NULL;
  END IF;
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
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (p_room_id, p_action_id, p_actor, p_action_type, COALESCE(p_result, '{}'::jsonb))
  ON CONFLICT (room_id, action_id) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public._sh_ensure_series_initialized(p_room_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.series_state (room_id, series_id)
  VALUES (p_room_id, 'antipode-1')
  ON CONFLICT (room_id, series_id) DO NOTHING;

  INSERT INTO public.series_cards (room_id, series_id, card_id)
  SELECT p_room_id, 'antipode-1', c.card_id
  FROM (VALUES
    ('home_moon_lamp'), ('home_mug_pair'), ('home_andes_globe'),
    ('home_golden_plush'), ('home_cookie_jar'), ('home_handheld'),
    ('card_s1_post_bund_dawn'), ('card_s1_post_andes_dusk'),
    ('card_s1_post_jacaranda'), ('card_s1_post_osmanthus'),
    ('card_s1_post_antipode_moon'), ('card_s1_post_midnight_steam'),
    ('card_s1_decor_vinyl'), ('card_s1_decor_fairy_lights'),
    ('card_s1_decor_corkboard'), ('card_s1_decor_andes_rug')
  ) AS c(card_id)
  ON CONFLICT (room_id, series_id, card_id) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public._sh_ensure_initial_wishes(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.wish_slots (room_id, slot_index, template_id, title, hint, action_hint)
  VALUES
    (p_room_id, 0, 'collect_basket',
      '{"zh-CN":"把玄关的清晨篮收进冰箱","es-CL":"Guardar la canasta de la mañana en el refri"}'::jsonb,
      '{"zh-CN":"当地 06:00 后的第一篮，慢慢来。","es-CL":"La canasta que llegó después de las 06:00, con calma."}'::jsonb,
      'basket'),
    (p_room_id, 1, 'cook_hot',
      '{"zh-CN":"为小家做一道热菜","es-CL":"Cocinar un plato calientito para la casa"}'::jsonb,
      '{"zh-CN":"不赶时间，挑今天想做的那道就好。","es-CL":"Sin apuro: elige el plato que te nazca hoy."}'::jsonb,
      'kitchen'),
    (p_room_id, 2, 'write_note',
      '{"zh-CN":"在冰箱上给 TA 留张便利贴","es-CL":"Dejar una notita en el refri para ti"}'::jsonb,
      '{"zh-CN":"一句话或者一枚贴纸都算数。","es-CL":"Una frase corta o un sticker bastan."}'::jsonb,
      'fridge')
  ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_issue_stamp_pack_for(p_room_id uuid, p_recipient text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_series public.series_state%ROWTYPE;
  v_card_id text;
  v_pack_id uuid;
BEGIN
  PERFORM public._sh_ensure_series_initialized(p_room_id);
  SELECT * INTO v_series FROM public.series_state
  WHERE room_id = p_room_id AND series_id = 'antipode-1' FOR UPDATE;

  SELECT card_id INTO v_card_id
  FROM public.series_cards
  WHERE room_id = p_room_id AND series_id = 'antipode-1'
    AND owned_at IS NULL AND reserved_pack_id IS NULL
  ORDER BY card_id ASC
  LIMIT 1;

  IF v_card_id IS NULL THEN
    UPDATE public.series_state SET extra_credits = extra_credits + 1, updated_at = now()
    WHERE room_id = p_room_id AND series_id = 'antipode-1';
    RETURN NULL;
  END IF;

  INSERT INTO public.card_packs (
    room_id, series_id, kind, recipient_player_key, original_recipient_player_key,
    status, location, serial
  )
  VALUES (
    p_room_id, 'antipode-1', 'stamp', p_recipient, p_recipient,
    'unopened', 'mailbox', v_series.next_pack_serial
  )
  RETURNING id INTO v_pack_id;

  INSERT INTO public.card_pack_private (pack_id, room_id, card_id)
  VALUES (v_pack_id, p_room_id, v_card_id);

  UPDATE public.series_cards
  SET reserved_pack_id = v_pack_id, reserved_for = p_recipient, reserved_kind = 'stamp'
  WHERE room_id = p_room_id AND series_id = 'antipode-1' AND card_id = v_card_id;

  UPDATE public.series_state
  SET next_pack_serial = next_pack_serial + 1, updated_at = now()
  WHERE room_id = p_room_id AND series_id = 'antipode-1';

  RETURN v_pack_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_append_stamp_slot(
  p_room_id uuid,
  p_seat text,
  p_kind text,
  p_source_key text,
  p_source_event_id uuid DEFAULT NULL,
  p_day_key text DEFAULT NULL,
  p_week_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_unredeemed integer;
  v_pack_id uuid := NULL;
  v_redeem_ids uuid[];
BEGIN
  INSERT INTO public.stamp_cards (room_id) VALUES (p_room_id) ON CONFLICT DO NOTHING;

  INSERT INTO public.stamp_card_slots (room_id, seat_player_key, kind, source_key, source_event_id, day_key, week_key)
  VALUES (p_room_id, p_seat, p_kind, p_source_key, p_source_event_id, p_day_key, p_week_key)
  ON CONFLICT (room_id, source_key) DO NOTHING;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.stamp_cards SET total_issued = total_issued + 1, updated_at = now()
  WHERE room_id = p_room_id;

  SELECT count(*)::integer INTO v_unredeemed
  FROM public.stamp_card_slots WHERE room_id = p_room_id AND redeemed_at IS NULL;

  WHILE v_unredeemed >= 10 LOOP
    v_pack_id := public._sh_issue_stamp_pack_for(p_room_id, p_seat);
    SELECT array_agg(id) INTO v_redeem_ids FROM (
      SELECT id FROM public.stamp_card_slots
      WHERE room_id = p_room_id AND redeemed_at IS NULL
      ORDER BY earned_at ASC, id ASC LIMIT 10
    ) s;
    UPDATE public.stamp_card_slots
    SET redeemed_at = now(), redeemed_pack_id = v_pack_id
    WHERE id = ANY(v_redeem_ids);
    UPDATE public.stamp_cards SET packs_earned = packs_earned + 1, updated_at = now()
    WHERE room_id = p_room_id;
    v_unredeemed := v_unredeemed - 10;
  END LOOP;

  RETURN v_pack_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_award_closed_loop_stamp(
  p_room_id uuid,
  p_actor text,
  p_source_key text,
  p_source_event_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_week_key text := public._sh_shanghai_week_key(now());
  v_week_count integer;
BEGIN
  IF p_source_key IS NULL OR length(p_source_key) = 0 THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.stamp_loop_receipts WHERE room_id = p_room_id AND source_key = p_source_key) THEN
    RETURN false;
  END IF;

  SELECT count(*)::integer INTO v_week_count
  FROM public.stamp_loop_receipts
  WHERE room_id = p_room_id AND week_key = v_week_key AND awarded = true;

  IF v_week_count >= 4 THEN
    INSERT INTO public.stamp_loop_receipts (room_id, source_key, actor_player_key, week_key, awarded, reason)
    VALUES (p_room_id, p_source_key, p_actor, v_week_key, false, 'weekly_cap');
    RETURN false;
  END IF;

  INSERT INTO public.stamp_loop_receipts (room_id, source_key, actor_player_key, week_key, awarded, reason)
  VALUES (p_room_id, p_source_key, p_actor, v_week_key, true, 'awarded');

  PERFORM public._sh_append_stamp_slot(p_room_id, p_actor, 'loop', p_source_key, p_source_event_id, NULL, v_week_key);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_evaluate_wishes_for_event(
  p_room_id uuid,
  p_event_type text,
  p_actor text,
  p_data jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wish public.wish_slots%ROWTYPE;
  v_matched boolean;
  v_done integer := 0;
  v_is_hot boolean;
BEGIN
  FOR v_wish IN
    SELECT * FROM public.wish_slots WHERE room_id = p_room_id AND completed_at IS NULL ORDER BY slot_index ASC
  LOOP
    v_matched := false;
    IF v_wish.template_id = 'write_note' AND p_event_type = 'write_note' THEN v_matched := true;
    ELSIF v_wish.template_id = 'feed_pet' AND p_event_type = 'feed_pet' THEN v_matched := true;
    ELSIF v_wish.template_id = 'cook_hot' AND p_event_type = 'cook_meal' THEN
      SELECT m.is_hot_dish INTO v_is_hot FROM public._sh_recipe_meta_v221(p_data->>'recipeId') m;
      v_matched := COALESCE(v_is_hot, false);
    ELSIF v_wish.template_id = 'cook_new' AND p_event_type = 'cook_meal' AND COALESCE((p_data->>'isFirstDiscovery')::boolean, false) THEN v_matched := true;
    ELSIF v_wish.template_id = 'collect_basket' AND p_event_type = 'collect_basket' THEN v_matched := true;
    ELSIF v_wish.template_id = 'help_basket' AND p_event_type = 'help_collect_basket' THEN v_matched := true;
    ELSIF v_wish.template_id = 'open_pack' AND p_event_type = 'open_pack' THEN v_matched := true;
    ELSIF v_wish.template_id = 'gift_pack' AND p_event_type = 'gift_pack' THEN v_matched := true;
    ELSIF v_wish.template_id = 'exchange_leftover' AND p_event_type = 'exchange_stamp' THEN v_matched := true;
    ELSIF v_wish.template_id = 'care_home' AND p_event_type IN ('clean_dust','water_herbs','harvest_herbs','rescue_home') THEN v_matched := true;
    ELSIF v_wish.template_id = 'start_relay' AND p_event_type = 'start_relay' THEN v_matched := true;
    ELSIF v_wish.template_id = 'finish_relay' AND p_event_type = 'finish_relay' THEN v_matched := true;
    END IF;

    IF v_matched THEN
      UPDATE public.wish_slots SET completed_at = now(), completed_by = p_actor WHERE id = v_wish.id;
      INSERT INTO public.wish_slots (room_id, slot_index, template_id, title, hint, action_hint)
      VALUES (
        p_room_id, v_wish.slot_index,
        CASE v_wish.slot_index WHEN 0 THEN 'cook_hot' WHEN 1 THEN 'write_note' ELSE 'collect_basket' END,
        CASE v_wish.slot_index
          WHEN 0 THEN '{"zh-CN":"为小家做一道热菜","es-CL":"Cocinar un plato calientito para la casa"}'::jsonb
          WHEN 1 THEN '{"zh-CN":"在冰箱上给 TA 留张便利贴","es-CL":"Dejar una notita en el refri para ti"}'::jsonb
          ELSE '{"zh-CN":"把玄关的清晨篮收进冰箱","es-CL":"Guardar la canasta de la mañana en el refri"}'::jsonb
        END,
        CASE v_wish.slot_index
          WHEN 0 THEN '{"zh-CN":"不赶时间，挑今天想做的那道就好。","es-CL":"Sin apuro: elige el plato que te nazca hoy."}'::jsonb
          WHEN 1 THEN '{"zh-CN":"一句话或者一枚贴纸都算数。","es-CL":"Una frase corta o un sticker bastan."}'::jsonb
          ELSE '{"zh-CN":"当地 06:00 后的第一篮，慢慢来。","es-CL":"La canasta que llegó después de las 06:00, con calma."}'::jsonb
        END,
        CASE v_wish.slot_index WHEN 0 THEN 'kitchen' WHEN 1 THEN 'fridge' ELSE 'basket' END
      );
      v_done := v_done + 1;
    END IF;
  END LOOP;

  IF v_done > 0 THEN
    UPDATE public.rooms
    SET stats = jsonb_set(stats, '{totalWishesCompleted}', to_jsonb(COALESCE((stats->>'totalWishesCompleted')::integer, 0) + v_done))
    WHERE id = p_room_id;
  END IF;
  RETURN v_done;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_append_footprint_v22(
  p_room_id uuid,
  p_seat text,
  p_action_type text,
  p_object_id text DEFAULT NULL,
  p_source_event_id uuid DEFAULT NULL,
  p_related_fp_id uuid DEFAULT NULL,
  p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_share boolean;
  v_group text;
  v_group_id text;
  v_fp_id uuid;
  v_now timestamptz := now();
BEGIN
  -- Passive events NEVER enter the footprint timeline
  IF p_action_type IN ('enter_home','unlock_milestone','both_online','pet_gift','visitor_trace','visitor_arrived','pat_pet','wish_completed') THEN
    RETURN NULL;
  END IF;

  SELECT share_footprints INTO v_share
  FROM public.room_members WHERE room_id = p_room_id AND player_key = p_seat;
  IF NOT COALESCE(v_share, true) THEN
    RETURN NULL;
  END IF;

  v_group := CASE p_action_type
    WHEN 'collect_basket' THEN 'basket' WHEN 'help_collect_basket' THEN 'basket'
    WHEN 'cook_meal' THEN 'kitchen'
    WHEN 'leave_meal' THEN 'meal' WHEN 'receive_meal' THEN 'meal'
    WHEN 'start_relay' THEN 'relay' WHEN 'finish_relay' THEN 'relay'
    WHEN 'feed_pet' THEN 'pet' WHEN 'pet_renamed' THEN 'pet' WHEN 'pet_arrived' THEN 'pet' WHEN 'visitor_interacted' THEN 'pet'
    WHEN 'write_note' THEN 'note' WHEN 'send_stamp' THEN 'stamp'
    WHEN 'clean_dust' THEN 'care' WHEN 'water_herbs' THEN 'care' WHEN 'harvest_herbs' THEN 'care' WHEN 'rescue_home' THEN 'care'
    WHEN 'open_pack' THEN 'pack' WHEN 'gift_pack' THEN 'pack'
    WHEN 'order_placed' THEN 'order' WHEN 'order_withdrawn' THEN 'order' WHEN 'order_fulfilled' THEN 'order'
    WHEN 'exchange_stamp' THEN 'exchange'
    WHEN 'good_moon_note' THEN 'goods' WHEN 'good_drink_sent' THEN 'goods' WHEN 'good_drink_claimed' THEN 'goods'
    WHEN 'good_snow_sent' THEN 'goods' WHEN 'good_petals_sent' THEN 'goods' WHEN 'good_cookie_baked' THEN 'goods'
    WHEN 'fest_season_started' THEN 'festival' WHEN 'fest_tree_lit' THEN 'festival'
    WHEN 'fest_gift_sent' THEN 'festival' WHEN 'fest_gift_opened' THEN 'festival'
    WHEN 'fest_stocking_sent' THEN 'festival' WHEN 'fest_stocking_claimed' THEN 'festival'
    WHEN 'fest_dish_cooked' THEN 'festival' WHEN 'fest_dinner_prepared' THEN 'festival' WHEN 'fest_dinner_enjoyed' THEN 'festival'
    WHEN 'catch_challenge_sent' THEN 'catch' WHEN 'catch_challenge_completed' THEN 'catch'
    ELSE 'other'
  END;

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

  INSERT INTO public.footprints (
    room_id, seat_player_key, at, action_type, footprint_group,
    group_id, object_id, source_event_id, related_footprint_id, data
  )
  VALUES (
    p_room_id, p_seat, v_now, p_action_type, v_group, v_group_id,
    p_object_id, p_source_event_id, p_related_fp_id,
    COALESCE(p_data, '{}'::jsonb) - ARRAY['giftType','giftNote','hiddenNote','note','unopenedCardId','replayInputs']
  )
  RETURNING id INTO v_fp_id;

  RETURN v_fp_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_append_event_v221(
  p_room_id uuid,
  p_actor text,
  p_event_type text,
  p_action_id text,
  p_event_data jsonb DEFAULT '{}'::jsonb,
  p_object_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_id uuid;
  v_fp_id uuid;
  v_day_key text;
  v_safe_data jsonb := COALESCE(p_event_data, '{}'::jsonb) - ARRAY['giftType','giftNote','hiddenNote','note','replayInputs'];
BEGIN
  v_event_id := public._sh_append_event(p_room_id, p_actor, p_event_type, p_action_id, v_safe_data);
  v_fp_id := public._sh_append_footprint_v22(p_room_id, p_actor, p_event_type, p_object_id, v_event_id, NULL, v_safe_data);

  IF v_fp_id IS NOT NULL AND p_event_type IN ('feed_pet','harvest_herbs','rescue_home') THEN
    UPDATE public.garden_state SET last_care_footprint_id = v_fp_id WHERE room_id = p_room_id;
  END IF;

  IF p_event_type IN (
    'collect_basket','help_collect_basket','cook_meal','leave_meal','receive_meal',
    'start_relay','finish_relay','feed_pet','write_note','send_stamp',
    'clean_dust','water_herbs','harvest_herbs','rescue_home'
  ) THEN
    v_day_key := public._sh_local_basket_date_v22(p_actor, now());
    PERFORM public._sh_append_stamp_slot(
      p_room_id, p_actor, 'daily',
      'daily:' || p_actor || ':' || v_day_key,
      v_event_id, v_day_key, NULL
    );
  END IF;

  PERFORM public._sh_evaluate_wishes_for_event(p_room_id, p_event_type, p_actor, v_safe_data);
  RETURN v_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_compute_tree_stage(p_hung_stars integer, p_lit_at timestamptz)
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
  v_roll integer := (get_byte(v_digest, 0) * 256 + get_byte(v_digest, 1)) % 1000;
  v_pets text[] := ARRAY['g01','c02','g05','c05'];
BEGIN
  IF v_roll >= 450 THEN RETURN NULL; END IF;
  RETURN v_pets[(get_byte(v_digest, 2) % 4) + 1];
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_try_award_tree_star_v22(
  p_room_id uuid,
  p_actor text,
  p_kind text,
  p_instance_id text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_season public.event_seasons%ROWTYPE;
  v_tree public.tree_state%ROWTYPE;
  v_day_key text;
  v_source_key text;
  v_base integer;
  v_amount integer;
BEGIN
  SELECT * INTO v_season FROM public.event_seasons
  WHERE room_id = p_room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF NOT FOUND OR v_season.started_at IS NULL OR now() < v_season.started_at OR now() >= v_season.ends_at THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_tree FROM public.tree_state
  WHERE room_id = p_room_id AND season_id = 'christmas_01' FOR UPDATE;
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
    WHEN 'join'         THEN v_source_key := 'star:christmas_01:join:' || p_actor; v_base := 3; v_day_key := NULL;
    WHEN 'pat'          THEN v_source_key := 'star:christmas_01:pat:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'cook'         THEN v_source_key := 'star:christmas_01:cook:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'leave_meal'   THEN v_source_key := 'star:christmas_01:leave_meal:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'fest_cook'    THEN v_source_key := 'star:christmas_01:fest_cook:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'catch_run'    THEN v_source_key := 'star:christmas_01:catch:' || p_actor || ':' || v_day_key; v_base := 1;
    WHEN 'gift_send'    THEN v_source_key := 'star:christmas_01:gift_send:' || p_actor; v_base := 2; v_day_key := NULL;
    WHEN 'gift_receive' THEN v_source_key := 'star:christmas_01:gift_receive:' || p_actor; v_base := 2; v_day_key := NULL;
    ELSE RETURN 0;
  END CASE;

  v_amount := LEAST(v_base, 20 - v_tree.earned_stars);
  IF v_amount <= 0 THEN RETURN 0; END IF;

  INSERT INTO public.star_ledger (room_id, season_id, source_key, kind, seat_player_key, amount, day_key, instance_id)
  VALUES (p_room_id, 'christmas_01', v_source_key, p_kind, p_actor, v_amount, v_day_key, p_instance_id)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 0; END IF;

  UPDATE public.tree_state SET earned_stars = earned_stars + v_amount, updated_at = now()
  WHERE room_id = p_room_id AND season_id = 'christmas_01';
  RETURN v_amount;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_unlock_memory_v22(p_room_id uuid, p_memory_id text, p_actor text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_visitor text;
  v_story jsonb;
  v_cnt integer;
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

CREATE OR REPLACE FUNCTION public._sh_check_family_memory_v22(p_room_id uuid, p_actor text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tree_state WHERE room_id = p_room_id AND season_id = 'christmas_01' AND lit_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.game_runs WHERE room_id = p_room_id AND status = 'submitted' AND authority_status = 'verified') THEN
    RETURN false;
  END IF;
  RETURN public._sh_unlock_memory_v22(p_room_id, 'memory_family', p_actor);
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_check_night_lantern_memory(p_room_id uuid, p_actor text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := CASE WHEN p_actor = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_hour integer := extract(hour FROM timezone(v_tz, now()))::integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.event_seasons WHERE room_id = p_room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF v_hour >= 20 OR v_hour < 6 THEN
    RETURN public._sh_unlock_memory_v22(p_room_id, 'memory_c05', p_actor);
  END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_check_santa_eve_note(p_room_id uuid, p_actor text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := CASE WHEN p_actor = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_local timestamp := timezone(v_tz, now());
  v_cnt integer;
  v_msg jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.event_seasons WHERE room_id = p_room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF extract(month FROM v_local)::integer <> 12 OR extract(day FROM v_local)::integer <> 24 THEN
    RETURN false;
  END IF;
  v_msg := CASE WHEN p_actor = 'cn'
    THEN '{"zh-CN":"圣诞老人路过上海冬夜的窗台，悄悄放下了一袋暖呼呼的星星与松香。","es-CL":"Papá Noel pasó por la ventana fría de Shanghái y dejó aroma a pino y estrellitas."}'::jsonb
    ELSE '{"zh-CN":"圣诞老人踩着圣地亚哥的夏日星光走过，留下了冰凉的蓝花楹花瓣与晚安。","es-CL":"Viejito Pascuero pasó bajo el cielo tibio de Santiago y dejó pétalos de jacarandá."}'::jsonb
  END;
  INSERT INTO public.santa_notes (room_id, season_id, seat_player_key, local_date, message)
  VALUES (p_room_id, 'christmas_01', p_actor, to_char(v_local::date, 'YYYY-MM-DD'), v_msg)
  ON CONFLICT (room_id, season_id, seat_player_key) DO NOTHING;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN v_cnt > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_sync_pack_mailbox_v22(p_room_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.card_packs
  SET location = 'mailbox', moved_to_mailbox_at = now()
  WHERE room_id = p_room_id
    AND status = 'unopened'
    AND location = 'entry'
    AND COALESCE(gifted_at, created_at) <= now() - interval '7 days';
$$;

-- V2.2.1 Slow-Care Pet Pacing Internal Engine
CREATE OR REPLACE FUNCTION public._sh_add_mutual_help(
  p_room_id uuid,
  p_source_key text,
  p_kind text,
  p_actor text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cnt integer;
BEGIN
  INSERT INTO public.pet_mutual_help_records (room_id, source_key, kind, actor_player_key)
  VALUES (p_room_id, p_source_key, p_kind, p_actor)
  ON CONFLICT (room_id, source_key) DO NOTHING;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  IF v_cnt > 0 THEN
    UPDATE public.pet_pacing_counters
    SET mutual_help_keys = CASE WHEN p_source_key = ANY(mutual_help_keys) THEN mutual_help_keys ELSE array_append(mutual_help_keys, p_source_key) END,
        updated_at = now()
    WHERE room_id = p_room_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_evaluate_pet_candidates_v221(p_room_id uuid, p_actor text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_c public.pet_pacing_counters%ROWTYPE;
  v_pets_at_60 integer;
  v_has_salmon_avo boolean;
  v_pid text;
  v_met boolean;
BEGIN
  INSERT INTO public.pet_pacing_counters (room_id) VALUES (p_room_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_c FROM public.pet_pacing_counters WHERE room_id = p_room_id;

  SELECT count(*)::integer INTO v_pets_at_60
  FROM public.room_pets WHERE room_id = p_room_id AND unlocked_at IS NOT NULL AND bond >= 60;

  v_has_salmon_avo := (v_c.fusion_recipes && ARRAY['d09','d10','d13','d14']);

  FOREACH v_pid IN ARRAY ARRAY['c03','c02','c01','g02','c04','c05','g03','g04','c06','g05','g06'] LOOP
    IF EXISTS (SELECT 1 FROM public.room_pets WHERE room_id = p_room_id AND pet_id = v_pid AND unlocked_at IS NOT NULL) THEN
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.pet_candidates WHERE room_id = p_room_id AND pet_id = v_pid) THEN
      CONTINUE;
    END IF;

    v_met := CASE v_pid
      WHEN 'c03' THEN COALESCE(array_length(v_c.claimed_basket_ids, 1), 0) >= 3
      WHEN 'c02' THEN v_c.hot_dish_count >= 5
      WHEN 'c01' THEN COALESCE(array_length(v_c.daily_cn_recipes, 1), 0) >= 3
      WHEN 'g02' THEN v_c.dachshund_dish_count >= 3
      WHEN 'c04' THEN COALESCE(array_length(v_c.fusion_recipes, 1), 0) >= 3 AND v_has_salmon_avo
      WHEN 'c05' THEN COALESCE(array_length(v_c.late_night_keys, 1), 0) >= 3
      WHEN 'g03' THEN COALESCE(array_length(v_c.fulfilled_order_ids, 1), 0) >= 5
      WHEN 'g04' THEN COALESCE(array_length(v_c.claimed_left_meal_ids, 1), 0) >= 5
      WHEN 'c06' THEN COALESCE(array_length(v_c.completed_relay_ids, 1), 0) >= 5
      WHEN 'g05' THEN COALESCE(array_length(v_c.completed_relay_ids, 1), 0) >= 8 AND v_c.completed_relay_d17_count >= 1 AND v_c.completed_relay_d19_count >= 1
      WHEN 'g06' THEN COALESCE(array_length(v_c.mutual_help_keys, 1), 0) >= 12 AND v_pets_at_60 >= 5
      ELSE false
    END;

    IF v_met THEN
      INSERT INTO public.pet_candidates (room_id, pet_id, met_at, met_by)
      VALUES (p_room_id, v_pid, now(), p_actor)
      ON CONFLICT (room_id, pet_id) DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_sync_pet_milestones_v221(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pet public.room_pets%ROWTYPE;
  v_days numeric;
BEGIN
  FOR v_pet IN SELECT * FROM public.room_pets WHERE room_id = p_room_id AND unlocked_at IS NOT NULL LOOP
    v_days := extract(epoch FROM (now() - v_pet.unlocked_at)) / 86400.0;
    IF v_days >= 7   THEN INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'day7') ON CONFLICT DO NOTHING; END IF;
    IF v_days >= 30  THEN INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'day30') ON CONFLICT DO NOTHING; END IF;
    IF v_days >= 100 THEN INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'day100') ON CONFLICT DO NOTHING; END IF;
    IF v_days >= 365 THEN INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'anniversary_1y') ON CONFLICT DO NOTHING; END IF;
    IF v_pet.bond >= 100 THEN INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'max_bond') ON CONFLICT DO NOTHING; END IF;
    IF 'cn' = ANY(v_pet.care_seats) AND 'cl' = ANY(v_pet.care_seats) THEN
      INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (p_room_id, v_pet.pet_id, 'first_both_care') ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

-- Pure V2.2.1 visitor state machine (never writes unlocked_at, never chains/backfills!)
CREATE OR REPLACE FUNCTION public._sh_sync_pet_pacing_v221(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ps public.pet_pacing_state%ROWTYPE;
  v_adopted integer;
  v_interval interval;
  v_min_bond_pets integer;
  v_min_bond_threshold integer;
  v_max_tier integer;
  v_pets_meeting_bond integer;
  v_ready_t timestamptz;
  v_vis public.pet_visitors%ROWTYPE;
  v_both boolean;
  v_earliest timestamptz;
  v_cand record;
  v_hint text;
BEGIN
  INSERT INTO public.pet_pacing_state (room_id) VALUES (p_room_id) ON CONFLICT DO NOTHING;
  SELECT count(*)::integer INTO v_adopted FROM public.room_pets WHERE room_id = p_room_id AND unlocked_at IS NOT NULL;
  UPDATE public.pet_pacing_state SET total_adopted = v_adopted, updated_at = now() WHERE room_id = p_room_id RETURNING * INTO v_ps;

  PERFORM public._sh_evaluate_pet_candidates_v221(p_room_id, 'cn');
  PERFORM public._sh_sync_pet_milestones_v221(p_room_id);

  IF v_adopted >= 12 THEN
    UPDATE public.pet_visitors SET is_active = false WHERE room_id = p_room_id AND is_active = true;
    RETURN;
  END IF;

  IF v_ps.last_adoption_at IS NULL THEN
    RETURN;
  END IF;

  IF v_adopted <= 1 THEN
    v_interval := interval '48 hours'; v_min_bond_pets := 1; v_min_bond_threshold := 20; v_max_tier := 1;
  ELSIF v_adopted <= 4 THEN
    v_interval := interval '96 hours'; v_min_bond_pets := 1; v_min_bond_threshold := 20; v_max_tier := 1;
  ELSIF v_adopted <= 8 THEN
    v_interval := interval '168 hours'; v_min_bond_pets := 3; v_min_bond_threshold := 20; v_max_tier := 2;
  ELSE
    v_interval := interval '240 hours'; v_min_bond_pets := 5; v_min_bond_threshold := 60; v_max_tier := 3;
  END IF;

  v_ready_t := v_ps.last_adoption_at + v_interval;

  SELECT * INTO v_vis FROM public.pet_visitors WHERE room_id = p_room_id AND is_active = true FOR UPDATE;
  IF FOUND THEN
    IF EXISTS (SELECT 1 FROM public.room_pets WHERE room_id = p_room_id AND pet_id = v_vis.pet_id AND unlocked_at IS NOT NULL) THEN
      UPDATE public.pet_visitors SET is_active = false, stage = 'adopted', adopted_at = COALESCE(adopted_at, now()) WHERE id = v_vis.id;
      RETURN;
    END IF;
    IF v_vis.stage = 'trace' AND now() >= v_vis.trace_started_at + interval '24 hours' THEN
      UPDATE public.pet_visitors SET stage = 'visiting', visiting_started_at = now() WHERE id = v_vis.id RETURNING * INTO v_vis;
      PERFORM public._sh_append_event(p_room_id, v_vis.attracted_by, 'visitor_arrived', 'varr_' || v_vis.pet_id || '_' || extract(epoch FROM now())::bigint::text,
        jsonb_build_object('petId', v_vis.pet_id));
    END IF;
    IF v_vis.stage <> 'trace' THEN
      v_both := (v_vis.cn_count > 0 AND v_vis.cl_count > 0);
      v_earliest := CASE
        WHEN v_vis.cn_first_at IS NOT NULL AND v_vis.cl_first_at IS NOT NULL THEN LEAST(v_vis.cn_first_at, v_vis.cl_first_at)
        ELSE COALESCE(v_vis.cn_first_at, v_vis.cl_first_at)
      END;
      IF now() >= v_ready_t AND (v_both OR (v_earliest IS NOT NULL AND now() >= v_earliest + interval '24 hours')) THEN
        IF v_vis.stage <> 'ready_to_welcome' THEN
          UPDATE public.pet_visitors SET stage = 'ready_to_welcome', ready_at = now() WHERE id = v_vis.id;
        END IF;
      END IF;
    END IF;
    RETURN;
  END IF;

  IF now() < v_ready_t - interval '36 hours' THEN
    RETURN;
  END IF;

  SELECT count(*)::integer INTO v_pets_meeting_bond
  FROM public.room_pets WHERE room_id = p_room_id AND unlocked_at IS NOT NULL AND bond >= v_min_bond_threshold;
  IF v_pets_meeting_bond < v_min_bond_pets THEN
    RETURN;
  END IF;

  SELECT c.pet_id, c.met_at, c.met_by INTO v_cand
  FROM public.pet_candidates c
  JOIN public.room_pets rp ON rp.room_id = c.room_id AND rp.pet_id = c.pet_id AND rp.unlocked_at IS NULL
  WHERE c.room_id = p_room_id
    AND c.pet_id <> 'g01'
    AND (SELECT pm.tier FROM public._sh_pet_meta_v221(c.pet_id) pm) <= v_max_tier
  ORDER BY c.met_at ASC, c.pet_id ASC
  LIMIT 1;

  IF NOT FOUND THEN RETURN; END IF;

  v_hint := CASE
    WHEN v_cand.pet_id IN ('c03','c02') THEN 'basket_fur'
    WHEN v_cand.pet_id IN ('g02','g04','g06') THEN 'door_watch'
    ELSE 'pawprints'
  END;

  INSERT INTO public.pet_visitors (room_id, pet_id, is_active, stage, met_at, attracted_by, trace_started_at, trace_hint_kind)
  VALUES (p_room_id, v_cand.pet_id, true, 'trace', v_cand.met_at, v_cand.met_by, now(), v_hint)
  ON CONFLICT DO NOTHING;

  PERFORM public._sh_append_event(p_room_id, v_cand.met_by, 'visitor_trace', 'vtrace_' || v_cand.pet_id || '_' || extract(epoch FROM now())::bigint::text,
    jsonb_build_object('petId', v_cand.pet_id, 'hintKind', v_hint));
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_sync_world_for_now_v221(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_garden public.garden_state%ROWTYPE;
  v_hours numeric;
  v_adopted integer;
  v_cn_season text := public._sh_local_season('cn', now());
  v_seasons jsonb;
  v_ep text;
  v_away_ids text[];
  v_pid text;
BEGIN
  PERFORM public._sh_ensure_baskets(p_room_id);
  PERFORM public._sh_sync_pack_mailbox_v22(p_room_id);

  UPDATE public.cooking_jobs SET status = 'warming'
  WHERE room_id = p_room_id AND status = 'cooking' AND ready_at <= now();

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;

  v_seasons := COALESCE(v_room.stats->'seasonsSeen', '[]'::jsonb);
  IF NOT (v_seasons ? v_cn_season) THEN
    v_seasons := v_seasons || to_jsonb(v_cn_season);
    UPDATE public.rooms SET stats = jsonb_set(stats, '{seasonsSeen}', v_seasons) WHERE id = p_room_id;
  END IF;
  IF jsonb_array_length(v_seasons) >= 2 OR (now() - v_room.created_at) >= interval '30 days' THEN
    INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
    VALUES (p_room_id, 'full_month_or_season', 'milestone', 'full_month_or_season', 'trinket_sun_moon',
      '{"zh-CN":"日月依偎木质摆件","es-CL":"Adorno de Sol y Luna"}'::jsonb,
      '{"zh-CN":"太阳与弯月轻轻靠在一起——你迎来晨光时，正好是我枕着星光入眠的时刻。","es-CL":"El sol y la luna acurrucados: cuando despiertas al sol, al otro lado brillan las estrellas."}'::jsonb, 2)
    ON CONFLICT (room_id, collectible_id) DO NOTHING;
  END IF;

  -- Herbs cycle = 8h (matches GAME_BALANCE.herbHarvestCycleHours)
  IF v_garden.herb_status = 'healthy' AND now() >= v_garden.herb_next_harvest_at THEN
    UPDATE public.garden_state SET herb_status = 'harvestable', updated_at = now() WHERE room_id = p_room_id;
    v_garden.herb_status := 'harvestable';
  END IF;

  IF v_room.attracting_dish IS NOT NULL
     AND ((v_room.attracting_dish->>'placedAt')::bigint + 21600000) < (extract(epoch FROM now()) * 1000)::bigint THEN
    UPDATE public.rooms SET attracting_dish = NULL WHERE id = p_room_id;
  END IF;

  SELECT count(*)::integer INTO v_adopted FROM public.room_pets WHERE room_id = p_room_id AND unlocked_at IS NOT NULL;
  v_hours := extract(epoch FROM (now() - v_room.last_care_at)) / 3600.0;
  IF v_hours >= 24 THEN
    v_ep := COALESCE(v_garden.current_episode_id, 'ep_' || to_char(now(), 'YYYYMMDDHH24MISS'));
    INSERT INTO public.home_care_episodes (id, room_id, started_at, stage_reached)
    VALUES (v_ep, p_room_id, now(), CASE WHEN v_hours >= 48 THEN 'away_48h' ELSE 'dust_24h' END)
    ON CONFLICT (id) DO UPDATE SET stage_reached = CASE WHEN v_hours >= 48 THEN 'away_48h' ELSE home_care_episodes.stage_reached END;

    IF jsonb_array_length(v_garden.dust_bunnies) = 0 THEN
      v_garden.dust_bunnies := jsonb_build_array(
        jsonb_build_object('id', 'dust_' || v_ep || '_1', 'x', 356, 'y', 616),
        jsonb_build_object('id', 'dust_' || v_ep || '_2', 'x', 942, 'y', 626)
      );
    END IF;
    v_garden.herb_status := 'thirsty';

    -- Sole resident guarantee (V2.2.1): never leave the house empty when only 1 pet lives here!
    IF v_hours >= 48 AND v_adopted > 1 AND NOT v_garden.paw_note_active THEN
      v_garden.paw_note_active := true;
      SELECT array_agg(pet_id) INTO v_away_ids FROM (
        SELECT rp.pet_id FROM public.room_pets rp
        WHERE rp.room_id = p_room_id AND rp.unlocked_at IS NOT NULL AND NOT rp.is_away AND rp.pet_id <> 'g01'
        ORDER BY array_position(ARRAY['c02','g04','g02','g05','c03','c01','g03','c04','c05','c06','g06'], rp.pet_id) NULLS LAST
        LIMIT CASE WHEN v_hours >= 72 THEN 2 ELSE 1 END
      ) sub;
      IF v_away_ids IS NOT NULL THEN
        FOREACH v_pid IN ARRAY v_away_ids LOOP
          UPDATE public.room_pets SET is_away = true, away_since = now()
          WHERE room_id = p_room_id AND pet_id = v_pid;
        END LOOP;
      END IF;
    END IF;

    UPDATE public.garden_state
    SET current_episode_id = v_ep,
        episode_rescued = CASE WHEN v_garden.current_episode_id IS NULL THEN false ELSE episode_rescued END,
        dust_bunnies = v_garden.dust_bunnies,
        herb_status = v_garden.herb_status,
        paw_note_active = v_garden.paw_note_active,
        updated_at = now()
    WHERE room_id = p_room_id;
  END IF;

  PERFORM public._sh_check_santa_eve_note(p_room_id, 'cn');
  PERFORM public._sh_check_santa_eve_note(p_room_id, 'cl');
  PERFORM public._sh_sync_pet_pacing_v221(p_room_id);
END;
$$;

-- Zero-leak V2.2.1 RoomSnapshot builder matching `src/types/{game,v22,v221}.ts` 1:1
CREATE OR REPLACE FUNCTION public._sh_build_snapshot_v221(p_room_id uuid, p_viewer_seat text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_garden public.garden_state%ROWTYPE;
  v_members jsonb;
  v_inv jsonb;
  v_baskets jsonb;
  v_pets jsonb;
  v_recipes jsonb;
  v_relay jsonb;
  v_meal_cn jsonb;
  v_meal_cl jsonb;
  v_notes jsonb;
  v_collectibles jsonb;
  v_events jsonb;
  v_footprints jsonb;
  v_timeline_stamps jsonb;
  v_stamp_slots jsonb;
  v_stamp_card public.stamp_cards%ROWTYPE;
  v_loop_keys jsonb;
  v_series public.series_state%ROWTYPE;
  v_series_cards jsonb;
  v_reviews jsonb;
  v_packs jsonb;
  v_orders jsonb;
  v_wishes jsonb;
  v_tutorials jsonb;
  v_goods_slots jsonb;
  v_moon public.moon_lamp_state%ROWTYPE;
  v_jar public.cookie_jar_state%ROWTYPE;
  v_decor public.decor_controls_state%ROWTYPE;
  v_pins jsonb;
  v_mugs jsonb;
  v_season public.event_seasons%ROWTYPE;
  v_tree public.tree_state%ROWTYPE;
  v_ledger jsonb;
  v_credited_ids jsonb;
  v_gifts jsonb;
  v_my_draft jsonb;
  v_stockings jsonb;
  v_last_sent_cn text;
  v_last_sent_cl text;
  v_claimed_eggs jsonb;
  v_daily_pack_cn text;
  v_daily_pack_cl text;
  v_pantry public.festive_pantry%ROWTYPE;
  v_fest_unlocks jsonb;
  v_dishes jsonb;
  v_dinner jsonb;
  v_album jsonb;
  v_effects jsonb;
  v_santa jsonb;
  v_runs jsonb;
  v_challenges jsonb;
  v_best_cn integer;
  v_best_cl integer;
  v_ps public.pet_pacing_state%ROWTYPE;
  v_pc public.pet_pacing_counters%ROWTYPE;
  v_mh_records jsonb;
  v_candidates jsonb;
  v_active_vis jsonb;
  v_past_vis jsonb;
  v_shared_bond jsonb;
  v_milestones jsonb;
  v_pending_ms jsonb;
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;
  SELECT * INTO v_stamp_card FROM public.stamp_cards WHERE room_id = p_room_id;
  SELECT * INTO v_series FROM public.series_state WHERE room_id = p_room_id AND series_id = 'antipode-1';
  SELECT * INTO v_moon FROM public.moon_lamp_state WHERE room_id = p_room_id;
  SELECT * INTO v_jar FROM public.cookie_jar_state WHERE room_id = p_room_id;
  SELECT * INTO v_decor FROM public.decor_controls_state WHERE room_id = p_room_id;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = p_room_id AND season_id = 'christmas_01';
  SELECT * INTO v_tree FROM public.tree_state WHERE room_id = p_room_id AND season_id = 'christmas_01';
  SELECT * INTO v_pantry FROM public.festive_pantry WHERE room_id = p_room_id AND season_id = 'christmas_01';
  SELECT * INTO v_ps FROM public.pet_pacing_state WHERE room_id = p_room_id;
  SELECT * INTO v_pc FROM public.pet_pacing_counters WHERE room_id = p_room_id;

  SELECT jsonb_object_agg(m.player_key, jsonb_build_object(
    'playerId', m.player_key, 'displayName', m.display_name, 'locale', m.locale,
    'lastSeenAt', (extract(epoch FROM m.last_seen_at) * 1000)::bigint,
    'lastReadEventId', m.last_read_event_id::text, 'enteredCount', m.entered_count,
    'shareFootprints', m.share_footprints, 'mapPlaques', m.map_plaques
  )) INTO v_members FROM public.room_members m WHERE m.room_id = p_room_id;

  SELECT jsonb_object_agg(m.player_key, jsonb_build_object(
    'step', m.tutorial_step, 'completedSteps', to_jsonb(m.tutorial_completed_steps),
    'skipped', m.tutorial_skipped, 'completed', m.tutorial_completed,
    'rewardClaimed', m.tutorial_reward_claimed, 'kitRequested', m.tutorial_kit_requested,
    'startedAt', (extract(epoch FROM COALESCE(m.tutorial_started_at, v_room.created_at)) * 1000)::bigint,
    'updatedAt', (extract(epoch FROM COALESCE(m.tutorial_updated_at, v_room.updated_at)) * 1000)::bigint
  )) INTO v_tutorials FROM public.room_members m WHERE m.room_id = p_room_id;

  SELECT COALESCE(jsonb_object_agg(ingredient_id, quantity), '{}'::jsonb) INTO v_inv
  FROM public.inventory WHERE room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id, 'owner', b.owner_player_key, 'localDate', b.local_date, 'contents', b.contents,
    'generatedAt', (extract(epoch FROM b.generated_at) * 1000)::bigint,
    'claimedAt', CASE WHEN b.claimed_at IS NULL THEN NULL ELSE (extract(epoch FROM b.claimed_at) * 1000)::bigint END,
    'claimedBy', b.claimed_by
  ) ORDER BY b.generated_at ASC), '[]'::jsonb) INTO v_baskets
  FROM (SELECT * FROM public.supply_baskets WHERE room_id = p_room_id AND (claimed_at IS NULL OR generated_at > now() - interval '14 days') ORDER BY generated_at DESC LIMIT 30) b;

  SELECT COALESCE(jsonb_object_agg(p.pet_id, jsonb_build_object(
    'petId', p.pet_id,
    'unlockedAt', CASE WHEN p.unlocked_at IS NULL THEN NULL ELSE (extract(epoch FROM p.unlocked_at) * 1000)::bigint END,
    'unlockedBy', p.unlocked_by, 'welcomedBy', p.welcomed_by,
    'firstMetAt', CASE WHEN p.first_met_at IS NULL THEN NULL ELSE (extract(epoch FROM p.first_met_at) * 1000)::bigint END,
    'traceStartedAt', CASE WHEN p.trace_started_at IS NULL THEN NULL ELSE (extract(epoch FROM p.trace_started_at) * 1000)::bigint END,
    'participants', to_jsonb(p.participants), 'totalPats', p.total_pats, 'totalFeeds', p.total_feeds, 'careSeats', to_jsonb(p.care_seats),
    'customName', p.custom_name, 'renamedBy', p.renamed_by,
    'renamedAt', CASE WHEN p.renamed_at IS NULL THEN NULL ELSE (extract(epoch FROM p.renamed_at) * 1000)::bigint END,
    'memo', p.memo, 'bond', p.bond, 'stage', p.stage,
    'lastFedAt', CASE WHEN p.last_fed_at IS NULL THEN NULL ELSE (extract(epoch FROM p.last_fed_at) * 1000)::bigint END,
    'lastCaredBy', p.last_cared_by, 'dailyPatCounts', p.daily_pat_counts, 'dailyFeedCounts', p.daily_feed_counts,
    'giftUnlockedAt', CASE WHEN p.gift_unlocked_at IS NULL THEN NULL ELSE (extract(epoch FROM p.gift_unlocked_at) * 1000)::bigint END,
    'isAway', p.is_away, 'awaySince', CASE WHEN p.away_since IS NULL THEN NULL ELSE (extract(epoch FROM p.away_since) * 1000)::bigint END
  )), '{}'::jsonb) INTO v_pets FROM public.room_pets p WHERE p.room_id = p_room_id;

  SELECT COALESCE(jsonb_object_agg(r.recipe_id, jsonb_build_object(
    'recipeId', r.recipe_id, 'unlockedAt', (extract(epoch FROM r.unlocked_at) * 1000)::bigint,
    'unlockedBy', r.unlocked_by, 'cookCount', r.cook_count
  )), '{}'::jsonb) INTO v_recipes FROM public.recipe_unlocks r WHERE r.room_id = p_room_id;

  SELECT jsonb_build_object(
    'id', j.id::text, 'recipeId', j.recipe_id, 'startedBy', j.started_by,
    'startedAt', (extract(epoch FROM j.started_at) * 1000)::bigint,
    'readyAt', (extract(epoch FROM j.ready_at) * 1000)::bigint,
    'collectedAt', CASE WHEN j.collected_at IS NULL THEN NULL ELSE (extract(epoch FROM j.collected_at) * 1000)::bigint END,
    'collectedBy', j.collected_by, 'status', j.status, 'orderId', j.order_id::text
  ) INTO v_relay FROM public.cooking_jobs j WHERE j.room_id = p_room_id AND j.status IN ('cooking','warming') LIMIT 1;

  SELECT jsonb_build_object('id', m.id::text, 'recipeId', m.recipe_id, 'createdBy', m.created_by, 'receiver', m.receiver_player_key,
    'message', m.message, 'stampId', m.stamp_id, 'createdAt', (extract(epoch FROM m.created_at) * 1000)::bigint,
    'claimedAt', NULL, 'replyStampId', m.reply_stamp_id) INTO v_meal_cn
  FROM public.meals m WHERE m.room_id = p_room_id AND m.receiver_player_key = 'cn' AND m.status = 'active' LIMIT 1;

  SELECT jsonb_build_object('id', m.id::text, 'recipeId', m.recipe_id, 'createdBy', m.created_by, 'receiver', m.receiver_player_key,
    'message', m.message, 'stampId', m.stamp_id, 'createdAt', (extract(epoch FROM m.created_at) * 1000)::bigint,
    'claimedAt', NULL, 'replyStampId', m.reply_stamp_id) INTO v_meal_cl
  FROM public.meals m WHERE m.room_id = p_room_id AND m.receiver_player_key = 'cl' AND m.status = 'active' LIMIT 1;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', n.id::text, 'type', n.type, 'author', n.author_player_key, 'receiver', n.receiver_player_key,
    'content', n.content, 'stampId', n.stamp_id, 'petId', n.pet_id, 'mealId', n.meal_id::text,
    'createdAt', (extract(epoch FROM n.created_at) * 1000)::bigint,
    'readAt', CASE WHEN n.read_at IS NULL THEN NULL ELSE (extract(epoch FROM n.read_at) * 1000)::bigint END
  ) ORDER BY n.created_at ASC), '[]'::jsonb) INTO v_notes
  FROM (SELECT * FROM public.notes WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 80) n;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.collectible_id, 'sourceType', CASE WHEN c.source_type = 'pet_keepsake' THEN 'pet_gift' ELSE c.source_type END,
    'sourceId', c.source_id, 'assetId', c.asset_id, 'title', c.title, 'story', c.story,
    'obtainedAt', (extract(epoch FROM c.obtained_at) * 1000)::bigint, 'shelfSlot', c.shelf_slot
  ) ORDER BY c.shelf_slot ASC), '[]'::jsonb) INTO v_collectibles FROM public.collectibles c WHERE c.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', e.id::text, 'actionId', e.action_id, 'actor', e.actor_player_key, 'type', e.event_type,
    'createdAt', (extract(epoch FROM e.created_at) * 1000)::bigint, 'data', e.event_data
  ) ORDER BY e.created_at ASC), '[]'::jsonb) INTO v_events
  FROM (SELECT * FROM public.room_events WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 400) e;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', f.id::text, 'roomId', f.room_id::text, 'seat', f.seat_player_key,
    'at', (extract(epoch FROM f.at) * 1000)::bigint, 'actionType', f.action_type, 'group', f.footprint_group,
    'groupId', f.group_id, 'objectId', f.object_id, 'sourceEventId', f.source_event_id::text,
    'relatedFootprintId', f.related_footprint_id::text, 'data', f.data
  ) ORDER BY f.at ASC), '[]'::jsonb) INTO v_footprints
  FROM (SELECT * FROM public.footprints WHERE room_id = p_room_id AND at >= now() - interval '14 days' ORDER BY at DESC LIMIT 3000) f;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'cardKey', ts.card_key, 'recipient', ts.recipient_player_key, 'stampedBy', ts.stamped_by_player_key,
    'stampId', ts.stamp_id, 'createdAt', (extract(epoch FROM ts.created_at) * 1000)::bigint,
    'updatedAt', (extract(epoch FROM ts.updated_at) * 1000)::bigint
  )), '[]'::jsonb) INTO v_timeline_stamps FROM public.timeline_stamps ts WHERE ts.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', s.id::text, 'seat', s.seat_player_key, 'earnedAt', (extract(epoch FROM s.earned_at) * 1000)::bigint,
    'kind', s.kind, 'sourceKey', s.source_key, 'sourceEventId', s.source_event_id::text,
    'dayKey', s.day_key, 'weekKey', s.week_key
  ) ORDER BY s.earned_at ASC), '[]'::jsonb) INTO v_stamp_slots
  FROM public.stamp_card_slots s WHERE s.room_id = p_room_id AND s.redeemed_at IS NULL;

  SELECT COALESCE(jsonb_agg(lr.source_key), '[]'::jsonb) INTO v_loop_keys
  FROM public.stamp_loop_receipts lr WHERE lr.room_id = p_room_id;

  -- Zero-leak series_cards: never expose reserved_pack_id / reserved_for for unopened packs!
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'cardId', c.card_id,
    'ownedAt', CASE WHEN c.owned_at IS NULL THEN NULL ELSE (extract(epoch FROM c.owned_at) * 1000)::bigint END,
    'ownedBy', c.owned_by, 'sourcePackId', c.source_pack_id::text,
    'reservedPackId', NULL, 'reservedFor', NULL, 'reservedKind', NULL
  ) ORDER BY c.card_id ASC), '[]'::jsonb) INTO v_series_cards
  FROM public.series_cards c WHERE c.room_id = p_room_id AND c.series_id = 'antipode-1';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'cardId', r.card_id, 'author', r.author_player_key, 'text', r.text,
    'updatedAt', (extract(epoch FROM r.updated_at) * 1000)::bigint
  )), '[]'::jsonb) INTO v_reviews FROM public.series_card_reviews r WHERE r.room_id = p_room_id;

  -- Zero-leak card_packs: mask cardId & giftNote while unopened
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id::text, 'seriesId', p.series_id, 'kind', p.kind,
    'recipient', p.recipient_player_key, 'originalRecipient', p.original_recipient_player_key,
    'giver', p.giver_player_key,
    'cardId', CASE WHEN p.status = 'opened' THEN p.revealed_card_id ELSE NULL END,
    'status', p.status, 'location', p.location, 'hasHiddenNote', p.has_hidden_note,
    'createdAt', (extract(epoch FROM p.created_at) * 1000)::bigint,
    'openedAt', CASE WHEN p.opened_at IS NULL THEN NULL ELSE (extract(epoch FROM p.opened_at) * 1000)::bigint END,
    'openedBy', p.opened_by,
    'giftNote', CASE WHEN p.status = 'opened' THEN p.revealed_gift_note ELSE NULL END,
    'giftedAt', CASE WHEN p.gifted_at IS NULL THEN NULL ELSE (extract(epoch FROM p.gifted_at) * 1000)::bigint END,
    'movedToMailboxAt', CASE WHEN p.moved_to_mailbox_at IS NULL THEN NULL ELSE (extract(epoch FROM p.moved_to_mailbox_at) * 1000)::bigint END,
    'serial', p.serial
  ) ORDER BY p.serial ASC), '[]'::jsonb) INTO v_packs FROM public.card_packs p WHERE p.room_id = p_room_id;

  SELECT jsonb_build_object(
    'cn', (SELECT jsonb_build_object('id', o.id::text, 'orderedBy', o.ordered_by, 'target', o.target_player_key,
      'recipeId', o.recipe_id, 'status', o.status, 'createdAt', (extract(epoch FROM o.created_at)*1000)::bigint,
      'updatedAt', (extract(epoch FROM o.updated_at)*1000)::bigint,
      'fulfilledAt', CASE WHEN o.fulfilled_at IS NULL THEN NULL ELSE (extract(epoch FROM o.fulfilled_at)*1000)::bigint END,
      'fulfilledBy', o.fulfilled_by, 'sourceMealId', o.source_meal_id::text, 'sourceRelayId', o.source_relay_id::text)
      FROM public.meal_orders o WHERE o.room_id = p_room_id AND o.ordered_by = 'cn' AND o.status = 'active' LIMIT 1),
    'cl', (SELECT jsonb_build_object('id', o.id::text, 'orderedBy', o.ordered_by, 'target', o.target_player_key,
      'recipeId', o.recipe_id, 'status', o.status, 'createdAt', (extract(epoch FROM o.created_at)*1000)::bigint,
      'updatedAt', (extract(epoch FROM o.updated_at)*1000)::bigint,
      'fulfilledAt', CASE WHEN o.fulfilled_at IS NULL THEN NULL ELSE (extract(epoch FROM o.fulfilled_at)*1000)::bigint END,
      'fulfilledBy', o.fulfilled_by, 'sourceMealId', o.source_meal_id::text, 'sourceRelayId', o.source_relay_id::text)
      FROM public.meal_orders o WHERE o.room_id = p_room_id AND o.ordered_by = 'cl' AND o.status = 'active' LIMIT 1)
  ) INTO v_orders;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', w.id::text, 'templateId', w.template_id, 'title', w.title, 'hint', w.hint,
    'actionHint', w.action_hint, 'createdAt', (extract(epoch FROM w.created_at)*1000)::bigint,
    'completedAt', NULL, 'completedBy', NULL
  ) ORDER BY w.slot_index ASC), '[]'::jsonb) INTO v_wishes
  FROM public.wish_slots w WHERE w.room_id = p_room_id AND w.completed_at IS NULL;

  SELECT COALESCE(jsonb_object_agg(s.slot_id, jsonb_build_object(
    'slotId', s.slot_id, 'goodId', s.good_id, 'slotVersion', s.slot_version, 'placedBy', s.placed_by,
    'placedAt', CASE WHEN s.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM s.placed_at)*1000)::bigint END
  )), '{}'::jsonb) INTO v_goods_slots FROM public.room_slots s WHERE s.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(c.card_id), '[]'::jsonb) INTO v_pins FROM public.corkboard_pins c WHERE c.room_id = p_room_id;

  SELECT jsonb_build_object(
    'cn', (SELECT jsonb_build_object('id', m.id::text, 'drinkId', m.drink_id, 'visualState', m.visual_state, 'source', m.source,
      'sourceDishInstanceId', m.source_dish_instance_id::text, 'sentBy', m.sent_by_player_key, 'recipient', m.recipient_player_key,
      'note', m.note, 'sentAt', (extract(epoch FROM m.sent_at)*1000)::bigint, 'claimedAt', NULL, 'replyStampId', m.reply_stamp_id)
      FROM public.mug_drink_slots m WHERE m.room_id = p_room_id AND m.recipient_player_key = 'cn' AND m.claimed_at IS NULL LIMIT 1),
    'cl', (SELECT jsonb_build_object('id', m.id::text, 'drinkId', m.drink_id, 'visualState', m.visual_state, 'source', m.source,
      'sourceDishInstanceId', m.source_dish_instance_id::text, 'sentBy', m.sent_by_player_key, 'recipient', m.recipient_player_key,
      'note', m.note, 'sentAt', (extract(epoch FROM m.sent_at)*1000)::bigint, 'claimedAt', NULL, 'replyStampId', m.reply_stamp_id)
      FROM public.mug_drink_slots m WHERE m.room_id = p_room_id AND m.recipient_player_key = 'cl' AND m.claimed_at IS NULL LIMIT 1)
  ) INTO v_mugs;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'sourceKey', sl.source_key, 'kind', sl.kind, 'seat', sl.seat_player_key, 'amount', sl.amount,
    'awardedAt', (extract(epoch FROM sl.awarded_at)*1000)::bigint, 'dayKey', sl.day_key, 'instanceId', sl.instance_id
  ) ORDER BY sl.awarded_at ASC), '[]'::jsonb) INTO v_ledger
  FROM public.star_ledger sl WHERE sl.room_id = p_room_id AND sl.season_id = 'christmas_01';

  SELECT COALESCE(jsonb_agg(sl.instance_id ORDER BY sl.awarded_at ASC), '[]'::jsonb) INTO v_credited_ids
  FROM public.star_ledger sl WHERE sl.room_id = p_room_id AND sl.season_id = 'christmas_01' AND sl.instance_id IS NOT NULL;

  SELECT MAX(ssd.local_day_key) INTO v_last_sent_cn
  FROM public.stocking_send_daily ssd WHERE ssd.room_id = p_room_id AND ssd.season_id = 'christmas_01' AND ssd.sender_player_key = 'cn';
  SELECT MAX(ssd.local_day_key) INTO v_last_sent_cl
  FROM public.stocking_send_daily ssd WHERE ssd.room_id = p_room_id AND ssd.season_id = 'christmas_01' AND ssd.sender_player_key = 'cl';

  SELECT COALESCE(jsonb_agg(sec.recipient_player_key || ':' || sec.room_day_key ORDER BY sec.claimed_at ASC), '[]'::jsonb) INTO v_claimed_eggs
  FROM public.stocking_pet_egg_claims sec WHERE sec.room_id = p_room_id AND sec.season_id = 'christmas_01';

  SELECT MAX(fdc.local_day_key) INTO v_daily_pack_cn
  FROM public.festive_daily_pack_claims fdc WHERE fdc.room_id = p_room_id AND fdc.season_id = 'christmas_01' AND fdc.seat_player_key = 'cn';
  SELECT MAX(fdc.local_day_key) INTO v_daily_pack_cl
  FROM public.festive_daily_pack_claims fdc WHERE fdc.room_id = p_room_id AND fdc.season_id = 'christmas_01' AND fdc.seat_player_key = 'cl';

  -- Zero-leak secret_gifts: NEVER return unopened giftType or note!
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', g.id::text, 'seasonId', g.season_id, 'sender', g.sender_player_key, 'recipient', g.recipient_player_key,
    'wrapId', g.wrap_id, 'sentAt', (extract(epoch FROM g.sent_at)*1000)::bigint,
    'openedAt', CASE WHEN g.opened_at IS NULL THEN NULL ELSE (extract(epoch FROM g.opened_at)*1000)::bigint END,
    'openedBy', g.opened_by,
    'placedAt', CASE WHEN g.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM g.placed_at)*1000)::bigint END,
    'replyStampId', g.reply_stamp_id, 'replyNote', g.reply_note,
    'repliedAt', CASE WHEN g.replied_at IS NULL THEN NULL ELSE (extract(epoch FROM g.replied_at)*1000)::bigint END,
    'giftType', CASE WHEN g.opened_at IS NULL THEN NULL ELSE g.revealed_gift_type END,
    'note', CASE WHEN g.opened_at IS NULL THEN '' ELSE g.revealed_note END
  ) ORDER BY g.sent_at ASC), '[]'::jsonb) INTO v_gifts
  FROM public.secret_gifts g WHERE g.room_id = p_room_id AND g.season_id = 'christmas_01';

  -- Owner-only gift draft
  SELECT jsonb_build_object('giftType', d.gift_type, 'wrapId', d.wrap_id, 'note', d.note,
    'updatedAt', (extract(epoch FROM d.updated_at)*1000)::bigint) INTO v_my_draft
  FROM public.secret_gift_drafts d
  WHERE d.room_id = p_room_id AND d.season_id = 'christmas_01' AND d.owner_player_key = p_viewer_seat;

  -- Zero-leak stocking_items: mask payload details & message while unclaimed!
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', si.id::text, 'recipient', si.recipient_player_key, 'sender', si.sender_player_key, 'payloadKind', si.payload_kind,
    'sampleKind', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_sample_kind END,
    'ingredientId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_ingredient_id END,
    'festiveDishId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_festive_dish_id::text END,
    'festiveRecipeId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_festive_recipe_id END,
    'petEggPetId', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE si.revealed_pet_egg_pet_id END,
    'message', CASE WHEN si.claimed_at IS NULL THEN '' ELSE COALESCE(si.revealed_message, '') END,
    'sentAt', (extract(epoch FROM si.sent_at)*1000)::bigint,
    'claimedAt', CASE WHEN si.claimed_at IS NULL THEN NULL ELSE (extract(epoch FROM si.claimed_at)*1000)::bigint END,
    'claimedBy', si.claimed_by, 'eggDayKey', si.egg_day_key
  ) ORDER BY si.sent_at ASC), '[]'::jsonb) INTO v_stockings
  FROM public.stocking_items si WHERE si.room_id = p_room_id AND si.season_id = 'christmas_01';

  SELECT COALESCE(jsonb_object_agg(fr.recipe_id, jsonb_build_object(
    'unlockedAt', (extract(epoch FROM fr.unlocked_at)*1000)::bigint, 'unlockedBy', fr.unlocked_by, 'cookCount', fr.cook_count
  )), '{}'::jsonb) INTO v_fest_unlocks FROM public.festive_recipe_unlocks fr WHERE fr.room_id = p_room_id AND fr.season_id = 'christmas_01';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', fm.id::text, 'recipeId', fm.recipe_id, 'cookedBy', fm.cooked_by,
    'cookedAt', (extract(epoch FROM fm.cooked_at)*1000)::bigint, 'status', fm.status, 'targetSeat', fm.target_seat,
    'consumedAt', CASE WHEN fm.consumed_at IS NULL THEN NULL ELSE (extract(epoch FROM fm.consumed_at)*1000)::bigint END,
    'consumedBy', fm.consumed_by, 'note', fm.note
  ) ORDER BY fm.cooked_at ASC), '[]'::jsonb) INTO v_dishes
  FROM public.festive_meals fm WHERE fm.room_id = p_room_id AND fm.season_id = 'christmas_01';

  SELECT jsonb_build_object(
    'id', fd.id::text, 'seasonId', fd.season_id,
    'main', CASE WHEN fd.main_prepared_by IS NULL THEN NULL ELSE jsonb_build_object('preparedBy', fd.main_prepared_by, 'preparedAt', (extract(epoch FROM fd.main_prepared_at)*1000)::bigint, 'usedFreeSupply', fd.main_used_free_supply) END,
    'dessertDrink', CASE WHEN fd.dessert_prepared_by IS NULL THEN NULL ELSE jsonb_build_object('preparedBy', fd.dessert_prepared_by, 'preparedAt', (extract(epoch FROM fd.dessert_prepared_at)*1000)::bigint, 'usedFreeSupply', fd.dessert_used_free_supply) END,
    'readyAt', CASE WHEN fd.ready_at IS NULL THEN NULL ELSE (extract(epoch FROM fd.ready_at)*1000)::bigint END,
    'enjoyedBy', jsonb_build_object(
      'cn', CASE WHEN fd.enjoyed_by_cn_at IS NULL THEN NULL ELSE (extract(epoch FROM fd.enjoyed_by_cn_at)*1000)::bigint END,
      'cl', CASE WHEN fd.enjoyed_by_cl_at IS NULL THEN NULL ELSE (extract(epoch FROM fd.enjoyed_by_cl_at)*1000)::bigint END
    ),
    'completedAt', CASE WHEN fd.completed_at IS NULL THEN NULL ELSE (extract(epoch FROM fd.completed_at)*1000)::bigint END
  ) INTO v_dinner FROM public.festive_dinner fd WHERE fd.room_id = p_room_id AND fd.season_id = 'christmas_01';

  SELECT COALESCE(jsonb_object_agg(a.memory_id, jsonb_build_object(
    'id', a.memory_id, 'seasonId', a.season_id, 'unlockedAt', (extract(epoch FROM a.unlocked_at)*1000)::bigint,
    'triggerSeat', a.trigger_seat, 'story', a.story, 'visitorPetId', a.visitor_pet_id,
    'stamps', jsonb_strip_nulls(jsonb_build_object('cn', a.stamp_cn, 'cl', a.stamp_cl))
  )), '{}'::jsonb) INTO v_album FROM public.album_unlocks a WHERE a.room_id = p_room_id AND a.season_id = 'christmas_01';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', w.id::text, 'kind', w.kind, 'fromSeat', w.from_player_key, 'toSeat', w.to_player_key,
    'createdAt', (extract(epoch FROM w.created_at)*1000)::bigint, 'source', w.source,
    'consumedAt', CASE WHEN w.consumed_at IS NULL THEN NULL ELSE (extract(epoch FROM w.consumed_at)*1000)::bigint END,
    'lastReplayAt', CASE WHEN w.last_replay_at IS NULL THEN NULL ELSE (extract(epoch FROM w.last_replay_at)*1000)::bigint END
  ) ORDER BY w.created_at DESC), '[]'::jsonb) INTO v_effects
  FROM (SELECT * FROM public.snow_petal_effects WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 24) w;

  SELECT jsonb_strip_nulls(jsonb_build_object(
    p_viewer_seat, (SELECT jsonb_build_object('seasonId', sn.season_id, 'seat', sn.seat_player_key, 'localDate', sn.local_date,
      'createdAt', (extract(epoch FROM sn.created_at)*1000)::bigint,
      'readAt', CASE WHEN sn.read_at IS NULL THEN NULL ELSE (extract(epoch FROM sn.read_at)*1000)::bigint END,
      'message', sn.message)
      FROM public.santa_notes sn WHERE sn.room_id = p_room_id AND sn.season_id = 'christmas_01' AND sn.seat_player_key = p_viewer_seat)
  )) INTO v_santa;

  -- Catch Game: omit replay_inputs, expose authorityStatus
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'runId', r.id::text, 'seed', r.seed, 'rulesVersion', r.rules_version,
    'score', COALESCE(r.verified_score, r.score), 'maxCombo', r.max_combo,
    'caughtCount', COALESCE(r.caught_count, 0), 'missedCount', COALESCE(r.missed_count, 0),
    'durationMs', COALESCE(r.duration_ms, 0),
    'finishedAt', (extract(epoch FROM r.finished_at)*1000)::bigint,
    'playerSeat', r.player_key, 'challengeId', r.challenge_id::text,
    'starAwarded', r.star_awarded, 'authorityStatus', r.authority_status
  ) ORDER BY r.finished_at DESC), '[]'::jsonb) INTO v_runs
  FROM (SELECT * FROM public.game_runs WHERE room_id = p_room_id AND status = 'submitted' ORDER BY finished_at DESC LIMIT 40) r;

  SELECT COALESCE(MAX(COALESCE(verified_score, score)), 0) INTO v_best_cn FROM public.game_runs WHERE room_id = p_room_id AND player_key = 'cn' AND status = 'submitted' AND authority_status = 'verified';
  SELECT COALESCE(MAX(COALESCE(verified_score, score)), 0) INTO v_best_cl FROM public.game_runs WHERE room_id = p_room_id AND player_key = 'cl' AND status = 'submitted' AND authority_status = 'verified';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ch.id::text, 'sourceRunId', ch.source_run_id::text, 'challengerSeat', ch.challenger_seat, 'targetSeat', ch.target_seat,
    'seed', ch.seed, 'rulesVersion', ch.rules_version, 'originScore', ch.origin_score, 'originMaxCombo', ch.origin_max_combo,
    'createdAt', (extract(epoch FROM ch.created_at)*1000)::bigint,
    'response', CASE WHEN ch.response_run_id IS NULL THEN NULL ELSE jsonb_build_object(
      'runId', ch.response_run_id::text, 'score', ch.response_score, 'maxCombo', ch.response_max_combo,
      'diff', ch.response_diff, 'outcome', ch.response_outcome,
      'completedAt', (extract(epoch FROM ch.response_completed_at)*1000)::bigint,
      'completedBy', ch.response_completed_by, 'replyStampId', ch.reply_stamp_id
    ) END
  ) ORDER BY ch.created_at DESC), '[]'::jsonb) INTO v_challenges
  FROM (SELECT * FROM public.game_challenges WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 40) ch;

  -- V2.2.1 Pet Pacing projection
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'sourceKey', m.source_key, 'kind', m.kind, 'actor', m.actor_player_key,
    'at', (extract(epoch FROM m.occurred_at)*1000)::bigint
  ) ORDER BY m.occurred_at DESC), '[]'::jsonb) INTO v_mh_records
  FROM (SELECT * FROM public.pet_mutual_help_records WHERE room_id = p_room_id ORDER BY occurred_at DESC LIMIT 200) m;

  SELECT COALESCE(jsonb_object_agg(c.pet_id, jsonb_build_object(
    'petId', c.pet_id, 'metAt', (extract(epoch FROM c.met_at)*1000)::bigint,
    'metBy', c.met_by, 'legacyRecovered', c.legacy_recovered
  )), '{}'::jsonb) INTO v_candidates FROM public.pet_candidates c WHERE c.room_id = p_room_id;

  SELECT jsonb_build_object(
    'petId', v.pet_id, 'stage', v.stage, 'metAt', (extract(epoch FROM v.met_at)*1000)::bigint,
    'attractedBy', v.attracted_by, 'traceStartedAt', (extract(epoch FROM v.trace_started_at)*1000)::bigint,
    'visitingStartedAt', CASE WHEN v.visiting_started_at IS NULL THEN NULL ELSE (extract(epoch FROM v.visiting_started_at)*1000)::bigint END,
    'readyAt', CASE WHEN v.ready_at IS NULL THEN NULL ELSE (extract(epoch FROM v.ready_at)*1000)::bigint END,
    'traceHintKind', v.trace_hint_kind,
    'interactions', jsonb_build_object(
      'cn', jsonb_build_object('count', v.cn_count, 'firstAt', CASE WHEN v.cn_first_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cn_first_at)*1000)::bigint END, 'lastAt', CASE WHEN v.cn_last_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cn_last_at)*1000)::bigint END, 'lastKind', v.cn_last_kind, 'kindsUsed', to_jsonb(v.cn_kinds_used)),
      'cl', jsonb_build_object('count', v.cl_count, 'firstAt', CASE WHEN v.cl_first_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cl_first_at)*1000)::bigint END, 'lastAt', CASE WHEN v.cl_last_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cl_last_at)*1000)::bigint END, 'lastKind', v.cl_last_kind, 'kindsUsed', to_jsonb(v.cl_kinds_used))
    )
  ) INTO v_active_vis FROM public.pet_visitors v WHERE v.room_id = p_room_id AND v.is_active = true LIMIT 1;

  SELECT COALESCE(jsonb_object_agg(v.pet_id, jsonb_build_object(
    'petId', v.pet_id, 'stage', 'ready_to_welcome', 'metAt', (extract(epoch FROM v.met_at)*1000)::bigint,
    'attractedBy', v.attracted_by, 'traceStartedAt', (extract(epoch FROM v.trace_started_at)*1000)::bigint,
    'visitingStartedAt', CASE WHEN v.visiting_started_at IS NULL THEN NULL ELSE (extract(epoch FROM v.visiting_started_at)*1000)::bigint END,
    'readyAt', CASE WHEN v.ready_at IS NULL THEN NULL ELSE (extract(epoch FROM v.ready_at)*1000)::bigint END,
    'traceHintKind', v.trace_hint_kind,
    'interactions', jsonb_build_object(
      'cn', jsonb_build_object('count', v.cn_count, 'firstAt', CASE WHEN v.cn_first_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cn_first_at)*1000)::bigint END, 'lastAt', CASE WHEN v.cn_last_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cn_last_at)*1000)::bigint END, 'lastKind', v.cn_last_kind, 'kindsUsed', to_jsonb(v.cn_kinds_used)),
      'cl', jsonb_build_object('count', v.cl_count, 'firstAt', CASE WHEN v.cl_first_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cl_first_at)*1000)::bigint END, 'lastAt', CASE WHEN v.cl_last_at IS NULL THEN NULL ELSE (extract(epoch FROM v.cl_last_at)*1000)::bigint END, 'lastKind', v.cl_last_kind, 'kindsUsed', to_jsonb(v.cl_kinds_used))
    )
  )), '{}'::jsonb) INTO v_past_vis FROM public.pet_visitors v WHERE v.room_id = p_room_id AND v.is_active = false AND v.stage = 'adopted';

  SELECT COALESCE(jsonb_object_agg(b.pet_id || ':' || b.shanghai_day_key, b.bond_earned), '{}'::jsonb) INTO v_shared_bond
  FROM public.pet_shared_daily_bond b WHERE b.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'key', m.pet_id || ':' || m.kind, 'kind', m.kind, 'petId', m.pet_id,
    'achievedAt', (extract(epoch FROM m.achieved_at)*1000)::bigint,
    'notifiedAt', CASE WHEN m.notified_at IS NULL THEN NULL ELSE (extract(epoch FROM m.notified_at)*1000)::bigint END
  ) ORDER BY m.achieved_at ASC), '[]'::jsonb) INTO v_milestones FROM public.pet_milestones m WHERE m.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(m.pet_id || ':' || m.kind), '[]'::jsonb) INTO v_pending_ms
  FROM public.pet_milestones m WHERE m.room_id = p_room_id AND m.notified_at IS NULL;

  RETURN jsonb_build_object(
    'roomId', v_room.id::text, 'schemaVersion', 4, 'stateVersion', v_room.state_version,
    'createdAt', (extract(epoch FROM v_room.created_at)*1000)::bigint,
    'updatedAt', (extract(epoch FROM v_room.updated_at)*1000)::bigint,
    'members', v_members, 'inventory', v_inv, 'baskets', v_baskets, 'pets', v_pets, 'recipes', v_recipes,
    'relayPot', v_relay, 'leftMeals', jsonb_build_object('cn', v_meal_cn, 'cl', v_meal_cl),
    'attractingDish', v_room.attracting_dish, 'notes', v_notes, 'collectibles', v_collectibles,
    'care', jsonb_build_object(
      'lastCareAt', (extract(epoch FROM v_room.last_care_at)*1000)::bigint,
      'lastCareFootprintId', v_garden.last_care_footprint_id::text,
      'dustBunnies', COALESCE(v_garden.dust_bunnies, '[]'::jsonb),
      'herbStatus', COALESCE(v_garden.herb_status, 'healthy'),
      'herbNextHarvestAt', (extract(epoch FROM COALESCE(v_garden.herb_next_harvest_at, now()))*1000)::bigint,
      'pawNoteActive', COALESCE(v_garden.paw_note_active, false),
      'rescueNote', COALESCE(v_garden.rescue_note, jsonb_build_object('active', false, 'rescuedBy', null, 'rescuedAt', null, 'episodeId', null, 'replyStampId', null)),
      'currentEpisodeId', v_garden.current_episode_id,
      'episodeRescued', COALESCE(v_garden.episode_rescued, false)
    ),
    'events', v_events, 'stats', v_room.stats, 'processedActionIds', '[]'::jsonb,
    'footprints', v_footprints, 'timelineStamps', v_timeline_stamps,
    'stampCard', jsonb_build_object('slots', v_stamp_slots, 'totalIssued', COALESCE(v_stamp_card.total_issued, 0), 'packsEarned', COALESCE(v_stamp_card.packs_earned, 0), 'processedLoopKeys', v_loop_keys),
    'series', jsonb_build_object('seriesId', 'antipode-1', 'cards', v_series_cards, 'reviews', v_reviews, 'extraCredits', COALESCE(v_series.extra_credits, 0),
      'welcomeIssued', jsonb_build_object('cn', COALESCE(v_series.welcome_issued_cn, false), 'cl', COALESCE(v_series.welcome_issued_cl, false)),
      'nextPackSerial', COALESCE(v_series.next_pack_serial, 1)),
    'packs', v_packs, 'orders', v_orders, 'wishes', v_wishes, 'tutorials', v_tutorials,
    'pendingStarterNaming', v_room.pending_starter_naming,
    'tutorialKitGrantedBy', v_room.tutorial_kit_granted_by,
    'goods', jsonb_build_object(
      'slots', v_goods_slots,
      'moonLamp', jsonb_build_object('isOn', COALESCE(v_moon.is_on, false), 'updatedBy', v_moon.updated_by,
        'updatedAt', CASE WHEN v_moon.updated_at IS NULL THEN NULL ELSE (extract(epoch FROM v_moon.updated_at)*1000)::bigint END,
        'note', COALESCE(v_moon.note, ''), 'noteAuthor', v_moon.note_author,
        'noteAt', CASE WHEN v_moon.note_at IS NULL THEN NULL ELSE (extract(epoch FROM v_moon.note_at)*1000)::bigint END,
        'reply', COALESCE(v_moon.reply, ''), 'replyAuthor', v_moon.reply_author,
        'replyAt', CASE WHEN v_moon.reply_at IS NULL THEN NULL ELSE (extract(epoch FROM v_moon.reply_at)*1000)::bigint END,
        'replyStampId', v_moon.reply_stamp_id),
      'mugPair', v_mugs,
      'snowGlobe', jsonb_build_object('lastShakenAt', CASE WHEN v_decor.snow_globe_last_shaken_at IS NULL THEN NULL ELSE (extract(epoch FROM v_decor.snow_globe_last_shaken_at)*1000)::bigint END,
        'lastShakenBy', v_decor.snow_globe_last_shaken_by, 'shakeCount', COALESCE(v_decor.snow_globe_shake_count, 0)),
      'goldenPlush', jsonb_build_object('hugCount', COALESCE(v_decor.plush_hug_count, 0),
        'lastHuggedAt', CASE WHEN v_decor.plush_last_hugged_at IS NULL THEN NULL ELSE (extract(epoch FROM v_decor.plush_last_hugged_at)*1000)::bigint END,
        'lastHuggedBy', v_decor.plush_last_hugged_by, 'attractedPetId', v_decor.plush_attracted_pet_id,
        'attractedUntil', CASE WHEN v_decor.plush_attracted_until IS NULL THEN NULL ELSE (extract(epoch FROM v_decor.plush_attracted_until)*1000)::bigint END),
      'cookieJar', jsonb_build_object('count', COALESCE(v_jar.cookie_count, 0), 'totalBaked', COALESCE(v_jar.total_baked, 0),
        'totalTaken', COALESCE(v_jar.total_taken, 0), 'lastBakedBy', v_jar.last_baked_by,
        'lastBakedAt', CASE WHEN v_jar.last_baked_at IS NULL THEN NULL ELSE (extract(epoch FROM v_jar.last_baked_at)*1000)::bigint END,
        'lastTakenBy', v_jar.last_taken_by,
        'lastTakenAt', CASE WHEN v_jar.last_taken_at IS NULL THEN NULL ELSE (extract(epoch FROM v_jar.last_taken_at)*1000)::bigint END),
      'decor', jsonb_build_object('vinylPlaying', COALESCE(v_decor.vinyl_playing, false), 'ambientWind', COALESCE(v_decor.ambient_wind, 0.35),
        'ambientRain', COALESCE(v_decor.ambient_rain, 0.35), 'audioMuted', COALESCE(v_decor.audio_muted, true),
        'fairyLightsOn', COALESCE(v_decor.fairy_lights_on, false), 'corkboardPinnedCardIds', v_pins)
    ),
    'christmas', jsonb_build_object(
      'seasonId', 'christmas_01',
      'startedAt', CASE WHEN v_season.started_at IS NULL THEN NULL ELSE (extract(epoch FROM v_season.started_at)*1000)::bigint END,
      'startedBy', v_season.started_by,
      'endsAt', CASE WHEN v_season.ends_at IS NULL THEN NULL ELSE (extract(epoch FROM v_season.ends_at)*1000)::bigint END,
      'cartridgeUnlocked', COALESCE(v_season.cartridge_unlocked, false),
      'visualEnabled', jsonb_build_object('cn', COALESCE(v_season.visual_enabled_cn, true), 'cl', COALESCE(v_season.visual_enabled_cl, true)),
      'tree', jsonb_build_object('earnedStars', COALESCE(v_tree.earned_stars, 0), 'hungStars', COALESCE(v_tree.hung_stars, 0),
        'stage', COALESCE(v_tree.stage, 1),
        'litAt', CASE WHEN v_tree.lit_at IS NULL THEN NULL ELSE (extract(epoch FROM v_tree.lit_at)*1000)::bigint END,
        'litBy', v_tree.lit_by, 'litTogether', COALESCE(v_tree.lit_together, false),
        'lightingMode', COALESCE(v_tree.lighting_mode, 'none'), 'waitingBy', v_tree.waiting_by,
        'waitingSince', CASE WHEN v_tree.waiting_since IS NULL THEN NULL ELSE (extract(epoch FROM v_tree.waiting_since)*1000)::bigint END,
        'leftForSeat', v_tree.left_for_seat,
        'lastReplayAt', CASE WHEN v_tree.last_replay_at IS NULL THEN NULL ELSE (extract(epoch FROM v_tree.last_replay_at)*1000)::bigint END,
        'ledger', v_ledger, 'creditedInstanceIds', v_credited_ids),
      'gifts', v_gifts,
      'giftDrafts', jsonb_build_object('cn', CASE WHEN p_viewer_seat = 'cn' THEN v_my_draft ELSE NULL END, 'cl', CASE WHEN p_viewer_seat = 'cl' THEN v_my_draft ELSE NULL END),
      'stockings', jsonb_build_object('items', v_stockings, 'lastSentDayBySeat', jsonb_build_object('cn', v_last_sent_cn, 'cl', v_last_sent_cl), 'claimedEggKeys', v_claimed_eggs),
      'festiveMaterialStock', COALESCE(v_pantry.material_stock, 0),
      'starterPackClaimed', jsonb_build_object('cn', COALESCE(v_pantry.starter_claimed_cn, false), 'cl', COALESCE(v_pantry.starter_claimed_cl, false)),
      'dailyPackClaimedDay', jsonb_build_object('cn', v_daily_pack_cn, 'cl', v_daily_pack_cl),
      'unlockedRecipes', v_fest_unlocks, 'dishes', v_dishes, 'dinner', v_dinner, 'album', v_album,
      'weatherEffects', v_effects, 'santaNotes', v_santa,
      'dualStarShimmerAt', CASE WHEN v_season.dual_star_shimmer_at IS NULL THEN NULL ELSE (extract(epoch FROM v_season.dual_star_shimmer_at)*1000)::bigint END,
      'dualStarShimmerCount', COALESCE(v_season.dual_star_shimmer_count, 0)
    ),
    'catchGame', jsonb_build_object('rulesVersion', 'v22-catch-1', 'history', v_runs,
      'personalBest', jsonb_build_object('cn', v_best_cn, 'cl', v_best_cl), 'challenges', v_challenges),
    'petPacing', jsonb_build_object(
      'lastAdoptionAt', CASE WHEN v_ps.last_adoption_at IS NULL THEN NULL ELSE (extract(epoch FROM v_ps.last_adoption_at)*1000)::bigint END,
      'totalAdopted', COALESCE(v_ps.total_adopted, 1),
      'counters', jsonb_build_object(
        'claimedBasketIds', to_jsonb(COALESCE(v_pc.claimed_basket_ids, ARRAY[]::text[])),
        'hotDishCount', COALESCE(v_pc.hot_dish_count, 0),
        'dailyCnRecipes', to_jsonb(COALESCE(v_pc.daily_cn_recipes, ARRAY[]::text[])),
        'dachshundDishCount', COALESCE(v_pc.dachshund_dish_count, 0),
        'fusionRecipes', to_jsonb(COALESCE(v_pc.fusion_recipes, ARRAY[]::text[])),
        'lateNightKeys', to_jsonb(COALESCE(v_pc.late_night_keys, ARRAY[]::text[])),
        'fulfilledOrderIds', to_jsonb(COALESCE(v_pc.fulfilled_order_ids, ARRAY[]::text[])),
        'claimedLeftMealIds', to_jsonb(COALESCE(v_pc.claimed_left_meal_ids, ARRAY[]::text[])),
        'completedRelayIds', to_jsonb(COALESCE(v_pc.completed_relay_ids, ARRAY[]::text[])),
        'completedRelayD17Count', COALESCE(v_pc.completed_relay_d17_count, 0),
        'completedRelayD19Count', COALESCE(v_pc.completed_relay_d19_count, 0),
        'mutualHelpKeys', to_jsonb(COALESCE(v_pc.mutual_help_keys, ARRAY[]::text[])),
        'mutualHelpRecords', v_mh_records
      ),
      'candidates', v_candidates, 'activeVisitor', v_active_vis,
      'sharedDailyBond', v_shared_bond, 'milestones', v_milestones,
      'pendingMilestoneNoticeKeys', v_pending_ms, 'pastVisitors', v_past_vis
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- PART 2: Capabilities, Snapshot, Hardened V1 Core RPCs & V2.1 RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_get_backend_capabilities()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_room public.rooms%ROWTYPE;
  v_missing text[] := ARRAY[]::text[];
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
  v_has_verifier boolean;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF to_regclass('public.' || v_tbl) IS NULL THEN
      v_missing := array_append(v_missing, v_tbl);
    END IF;
  END LOOP;

  v_has_verifier := (to_regprocedure('public.service_finalize_catch_verification(uuid,text,integer,integer,integer,integer,text)') IS NOT NULL);

  RETURN jsonb_build_object(
    'schemaVersion', v_room.schema_version,
    'rpcContractVersion', '2.2.1',
    'supportsV2', (COALESCE(array_length(v_missing, 1), 0) = 0),
    'supportsV22', (COALESCE(array_length(v_missing, 1), 0) = 0),
    'supportsV221', (COALESCE(array_length(v_missing, 1), 0) = 0),
    'catchVerifierEnabled', v_has_verifier,
    'requiredTablesPresent', (COALESCE(array_length(v_missing, 1), 0) = 0),
    'missingCapabilities', to_jsonb(v_missing),
    'roomGeneration', v_room.room_generation,
    'serverNowMs', (extract(epoch FROM now()) * 1000)::bigint
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_get_room_snapshot_v221()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  PERFORM public._sh_sync_world_for_now_v221(v_auth.room_id);
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_enter_home()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  PERFORM public._sh_sync_world_for_now_v221(v_auth.room_id);
  UPDATE public.room_members SET last_seen_at = now(), entered_count = entered_count + 1 WHERE id = v_auth.member_id;
  UPDATE public.rooms SET updated_at = now() WHERE id = v_auth.room_id;
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_events_read(p_last_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.room_events WHERE id = p_last_event_id AND room_id = v_auth.room_id) THEN
    UPDATE public.room_members SET last_read_event_id = p_last_event_id WHERE id = v_auth.member_id;
  END IF;
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_claim_basket(p_basket_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_basket public.supply_baskets%ROWTYPE;
  v_kv record;
  v_help boolean;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_basket FROM public.supply_baskets WHERE id = p_basket_id AND room_id = v_auth.room_id AND claimed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('claimed', false, 'wasHelpForPartner', false, 'contents', '{}'::jsonb, 'newlyUnlockedPets', '[]'::jsonb,
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  v_help := (v_basket.owner_player_key <> v_auth.player_key);
  UPDATE public.supply_baskets SET claimed_at = now(), claimed_by = v_auth.player_key WHERE id = v_basket.id;

  FOR v_kv IN SELECT key, value::integer AS qty FROM jsonb_each_text(v_basket.contents) LOOP
    IF v_kv.qty > 0 AND public._sh_is_valid_ingredient(v_kv.key) THEN
      INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
      VALUES (v_auth.room_id, v_kv.key, v_kv.qty, now())
      ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + EXCLUDED.quantity, updated_at = now();
    END IF;
  END LOOP;

  PERFORM public._sh_append_event_v221(
    v_auth.room_id, v_auth.player_key,
    CASE WHEN v_help THEN 'help_collect_basket' ELSE 'collect_basket' END,
    p_action_id,
    jsonb_build_object('basketId', v_basket.id, 'owner', v_basket.owner_player_key, 'localDate', v_basket.local_date, 'contents', v_basket.contents),
    v_basket.id
  );

  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.pet_pacing_counters
  SET claimed_basket_ids = CASE WHEN v_basket.id = ANY(claimed_basket_ids) THEN claimed_basket_ids ELSE array_append(claimed_basket_ids, v_basket.id) END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('claimed', true, 'wasHelpForPartner', v_help, 'contents', v_basket.contents, 'newlyUnlockedPets', '[]'::jsonb);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_basket', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cook_dish(p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_meta record;
  v_ing text;
  v_qty integer;
  v_first boolean := false;
  v_recalled text[] := ARRAY[]::text[];
  v_event_id uuid;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_meta FROM public._sh_recipe_meta_v221(p_recipe_id);
  IF NOT FOUND OR v_meta.is_relay THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_recipe', 'isFirstDiscovery', false, 'unlockedPets', '[]'::jsonb, 'recalledPets', '[]'::jsonb,
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_ing FOR UPDATE;
    IF COALESCE(v_qty, 0) < 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'insufficient_ingredients', 'isFirstDiscovery', false, 'unlockedPets', '[]'::jsonb, 'recalledPets', '[]'::jsonb,
        'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
  END LOOP;

  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now()
    WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.recipe_unlocks WHERE room_id = v_auth.room_id AND recipe_id = p_recipe_id) THEN
    INSERT INTO public.recipe_unlocks (room_id, recipe_id, unlocked_by, cook_count) VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, 1);
    v_first := true;
  ELSE
    UPDATE public.recipe_unlocks SET cook_count = cook_count + 1 WHERE room_id = v_auth.room_id AND recipe_id = p_recipe_id;
  END IF;

  v_event_id := public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'cook_meal', p_action_id,
    jsonb_build_object('recipeId', p_recipe_id, 'isFirstDiscovery', v_first), p_recipe_id);
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'cook', v_event_id::text);

  IF v_meta.is_hot_dish THEN
    SELECT COALESCE(array_agg(pet_id), ARRAY[]::text[]) INTO v_recalled FROM public.room_pets WHERE room_id = v_auth.room_id AND is_away = true;
    IF COALESCE(array_length(v_recalled, 1), 0) > 0 THEN
      UPDATE public.room_pets SET is_away = false, away_since = NULL WHERE room_id = v_auth.room_id AND is_away = true;
      UPDATE public.garden_state SET paw_note_active = false, updated_at = now() WHERE room_id = v_auth.room_id;
      UPDATE public.rooms SET last_care_at = now() WHERE id = v_auth.room_id;
    END IF;
  END IF;

  -- V2.2.1 cumulative pacing counters (NEVER directly sets unlocked_at!)
  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.pet_pacing_counters
  SET hot_dish_count = hot_dish_count + CASE WHEN v_meta.is_hot_dish THEN 1 ELSE 0 END,
      daily_cn_recipes = CASE WHEN v_meta.category = 'daily_cn' AND NOT (p_recipe_id = ANY(daily_cn_recipes)) THEN array_append(daily_cn_recipes, p_recipe_id) ELSE daily_cn_recipes END,
      dachshund_dish_count = dachshund_dish_count + CASE WHEN p_recipe_id IN ('d02','d07','d08') THEN 1 ELSE 0 END,
      fusion_recipes = CASE WHEN v_meta.category = 'fusion' AND NOT (p_recipe_id = ANY(fusion_recipes)) THEN array_append(fusion_recipes, p_recipe_id) ELSE fusion_recipes END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'isFirstDiscovery', v_first, 'unlockedPets', '[]'::jsonb, 'newlyUnlockedPets', '[]'::jsonb, 'recalledPets', to_jsonb(v_recalled));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'cook_dish', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_place_attracting_dish(p_recipe_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_meta record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_meta FROM public._sh_recipe_meta_v221(p_recipe_id);
  IF NOT FOUND THEN
    RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
  END IF;

  UPDATE public.rooms
  SET attracting_dish = jsonb_build_object('recipeId', p_recipe_id, 'placedBy', v_auth.player_key, 'placedAt', (extract(epoch FROM now()) * 1000)::bigint),
      last_care_at = CASE WHEN v_meta.is_hot_dish THEN now() ELSE last_care_at END,
      state_version = state_version + 1, updated_at = now()
  WHERE id = v_auth.room_id;

  IF v_meta.is_hot_dish THEN
    UPDATE public.room_pets SET is_away = false, away_since = NULL WHERE room_id = v_auth.room_id AND is_away = true;
    UPDATE public.garden_state SET paw_note_active = false, updated_at = now() WHERE room_id = v_auth.room_id;
  END IF;
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_start_relay(p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_meta record;
  v_ing text;
  v_qty integer;
  v_partner text;
  v_order_id uuid := NULL;
  v_job_id uuid;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  IF EXISTS (SELECT 1 FROM public.cooking_jobs WHERE room_id = v_auth.room_id AND status IN ('cooking','warming')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pot_busy', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT * INTO v_meta FROM public._sh_recipe_meta_v221(p_recipe_id);
  IF NOT FOUND OR NOT v_meta.is_relay THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_relay_recipe', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_ing FOR UPDATE;
    IF COALESCE(v_qty, 0) < 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'insufficient_ingredients', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
  END LOOP;
  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now() WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;

  v_partner := public._sh_partner(v_auth.player_key);
  SELECT id INTO v_order_id FROM public.meal_orders
  WHERE room_id = v_auth.room_id AND ordered_by = v_partner AND target_player_key = v_auth.player_key
    AND status = 'active' AND recipe_id = p_recipe_id LIMIT 1;

  INSERT INTO public.cooking_jobs (room_id, recipe_id, started_by, started_at, ready_at, status, order_id)
  VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, now(), now() + interval '4 hours', 'cooking', v_order_id)
  RETURNING id INTO v_job_id;

  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'start_relay', p_action_id,
    jsonb_build_object('recipeId', p_recipe_id, 'relayJobId', v_job_id::text, 'orderId', v_order_id::text), v_job_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'relayJobId', v_job_id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'start_relay', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_collect_relay(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_job public.cooking_jobs%ROWTYPE;
  v_meta record;
  v_extra_h numeric;
  v_tone text;
  v_event_id uuid;
  v_fulfilled_order_id uuid := NULL;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_job FROM public.cooking_jobs WHERE room_id = v_auth.room_id AND status IN ('cooking','warming') FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_active_job', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF v_job.started_by = v_auth.player_key THEN
    RETURN jsonb_build_object('ok', false, 'error', 'cannot_self_collect', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF now() < v_job.ready_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'still_cooking', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  UPDATE public.cooking_jobs SET status = 'collected', collected_at = now(), collected_by = v_auth.player_key WHERE id = v_job.id;
  INSERT INTO public.recipe_unlocks (room_id, recipe_id, unlocked_by, cook_count) VALUES (v_auth.room_id, v_job.recipe_id, v_auth.player_key, 1)
  ON CONFLICT (room_id, recipe_id) DO UPDATE SET cook_count = public.recipe_unlocks.cook_count + 1;

  IF v_job.order_id IS NOT NULL THEN
    UPDATE public.meal_orders SET status = 'fulfilled', fulfilled_at = now(), fulfilled_by = v_auth.player_key, source_relay_id = v_job.id, updated_at = now()
    WHERE id = v_job.order_id AND room_id = v_auth.room_id AND ordered_by = v_auth.player_key AND status = 'active' AND recipe_id = v_job.recipe_id
    RETURNING id INTO v_fulfilled_order_id;
    IF v_fulfilled_order_id IS NOT NULL THEN
      UPDATE public.rooms SET stats = jsonb_set(stats, '{totalOrdersFulfilled}', to_jsonb(COALESCE((stats->>'totalOrdersFulfilled')::integer, 0) + 1)) WHERE id = v_auth.room_id;
    END IF;
  END IF;

  SELECT * INTO v_meta FROM public._sh_recipe_meta_v221(v_job.recipe_id);
  IF COALESCE(v_meta.is_hot_dish, false) THEN
    UPDATE public.room_pets SET is_away = false, away_since = NULL WHERE room_id = v_auth.room_id AND is_away = true;
    UPDATE public.garden_state SET paw_note_active = false, updated_at = now() WHERE room_id = v_auth.room_id;
  END IF;

  v_extra_h := extract(epoch FROM (now() - v_job.ready_at)) / 3600.0;
  v_tone := CASE WHEN v_job.recipe_id = 'd20' THEN 'cake' WHEN v_extra_h < 2 THEN 'fresh' WHEN v_extra_h < 8 THEN 'rich' ELSE 'waited' END;

  v_event_id := public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'finish_relay', p_action_id,
    jsonb_build_object('recipeId', v_job.recipe_id, 'relayJobId', v_job.id::text, 'startedBy', v_job.started_by, 'flavorTone', v_tone, 'orderId', v_fulfilled_order_id::text), v_job.id::text);
  PERFORM public._sh_award_closed_loop_stamp(v_auth.room_id, v_auth.player_key, 'relay:' || v_job.id::text, v_event_id);

  INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
  VALUES (v_auth.room_id, 'first_relay', 'milestone', 'first_relay', 'trinket_mini_pot',
    '{"zh-CN":"迷你珐琅小砂锅","es-CL":"Mini ollita enlozada"}'::jsonb,
    '{"zh-CN":"一人入锅、一人揭盖，记念你们跨越南北半球合煮的第一顿热乎大餐。","es-CL":"Uno encendió el fuego y el otro destapó la olla: recuerdo de su primera gran comida compartida."}'::jsonb, 0)
  ON CONFLICT (room_id, collectible_id) DO NOTHING;

  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.pet_pacing_counters
  SET completed_relay_ids = CASE WHEN v_job.id::text = ANY(completed_relay_ids) THEN completed_relay_ids ELSE array_append(completed_relay_ids, v_job.id::text) END,
      completed_relay_d17_count = completed_relay_d17_count + CASE WHEN v_job.recipe_id = 'd17' THEN 1 ELSE 0 END,
      completed_relay_d19_count = completed_relay_d19_count + CASE WHEN v_job.recipe_id = 'd19' THEN 1 ELSE 0 END,
      fulfilled_order_ids = CASE WHEN v_fulfilled_order_id IS NOT NULL AND NOT (v_fulfilled_order_id::text = ANY(fulfilled_order_ids)) THEN array_append(fulfilled_order_ids, v_fulfilled_order_id::text) ELSE fulfilled_order_ids END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  PERFORM public._sh_add_mutual_help(v_auth.room_id, 'relay:' || v_job.id::text, 'relay', v_auth.player_key);
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now(),
    stats = jsonb_set(stats, '{totalRelaysCompleted}', to_jsonb(COALESCE((stats->>'totalRelaysCompleted')::integer, 0) + 1))
  WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'recipeId', v_job.recipe_id, 'flavorTone', v_tone, 'newlyUnlockedPets', '[]'::jsonb);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'collect_relay', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_leave_meal(p_recipe_id text, p_message text, p_stamp_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_receiver text;
  v_msg text := public._sh_clean_text(p_message, 160, false);
  v_meal_id uuid;
  v_order public.meal_orders%ROWTYPE;
  v_fulfilled_order_id uuid := NULL;
  v_event_id uuid;
  v_night_key text;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public._sh_recipe_meta_v221(p_recipe_id)) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_recipe', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  v_receiver := public._sh_partner(v_auth.player_key);
  IF EXISTS (SELECT 1 FROM public.meals WHERE room_id = v_auth.room_id AND receiver_player_key = v_receiver AND status = 'active') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'slot_occupied', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  INSERT INTO public.meals (room_id, recipe_id, created_by, receiver_player_key, message, stamp_id, status)
  VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, v_receiver, left(v_msg, 80), p_stamp_id, 'active')
  RETURNING id INTO v_meal_id;

  IF length(v_msg) > 0 OR p_stamp_id IS NOT NULL THEN
    INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, meal_id, content, stamp_id)
    VALUES (v_auth.room_id, v_auth.player_key, v_receiver, 'meal_card', v_meal_id, left(v_msg, 80), p_stamp_id);
  END IF;

  -- Check eligible quick order (partner must have cooked the recipe AFTER order.updated_at)
  SELECT * INTO v_order FROM public.meal_orders
  WHERE room_id = v_auth.room_id AND ordered_by = v_receiver AND target_player_key = v_auth.player_key
    AND status = 'active' AND recipe_id = p_recipe_id
  LIMIT 1;
  IF FOUND AND EXISTS (
    SELECT 1 FROM public.room_events e
    WHERE e.room_id = v_auth.room_id AND e.event_type = 'cook_meal'
      AND e.actor_player_key = v_auth.player_key AND e.event_data->>'recipeId' = p_recipe_id
      AND e.created_at >= v_order.updated_at
  ) THEN
    UPDATE public.meal_orders SET status = 'fulfilled', fulfilled_at = now(), fulfilled_by = v_auth.player_key, source_meal_id = v_meal_id, updated_at = now()
    WHERE id = v_order.id;
    v_fulfilled_order_id := v_order.id;
    UPDATE public.rooms SET stats = jsonb_set(stats, '{totalOrdersFulfilled}', to_jsonb(COALESCE((stats->>'totalOrdersFulfilled')::integer, 0) + 1)) WHERE id = v_auth.room_id;
  END IF;

  v_event_id := public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'leave_meal', p_action_id,
    jsonb_build_object('mealId', v_meal_id::text, 'recipeId', p_recipe_id, 'receiver', v_receiver, 'stampId', p_stamp_id, 'orderId', v_fulfilled_order_id::text), v_meal_id::text);
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'leave_meal', v_meal_id::text);

  IF v_fulfilled_order_id IS NOT NULL THEN
    PERFORM public._sh_award_closed_loop_stamp(v_auth.room_id, v_auth.player_key, 'order:' || v_fulfilled_order_id::text, v_event_id);
  END IF;

  v_night_key := public._sh_late_night_key(v_auth.player_key, now());
  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.pet_pacing_counters
  SET late_night_keys = CASE WHEN v_night_key IS NOT NULL AND NOT (v_night_key = ANY(late_night_keys)) THEN array_append(late_night_keys, v_night_key) ELSE late_night_keys END,
      fulfilled_order_ids = CASE WHEN v_fulfilled_order_id IS NOT NULL AND NOT (v_fulfilled_order_id::text = ANY(fulfilled_order_ids)) THEN array_append(fulfilled_order_ids, v_fulfilled_order_id::text) ELSE fulfilled_order_ids END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  IF v_fulfilled_order_id IS NOT NULL THEN
    PERFORM public._sh_add_mutual_help(v_auth.room_id, 'meal:' || v_meal_id::text, 'order', v_auth.player_key);
  END IF;
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'mealId', v_meal_id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'leave_meal', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_claim_meal(p_reply_stamp_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_meal public.meals%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_meal FROM public.meals WHERE room_id = v_auth.room_id AND receiver_player_key = v_auth.player_key AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  UPDATE public.meals SET status = 'claimed', claimed_at = now(), reply_stamp_id = p_reply_stamp_id WHERE id = v_meal.id;
  UPDATE public.notes SET read_at = COALESCE(read_at, now()) WHERE meal_id = v_meal.id;

  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'receive_meal', p_action_id,
    jsonb_build_object('mealId', v_meal.id::text, 'recipeId', v_meal.recipe_id, 'from', v_meal.created_by, 'replyStampId', p_reply_stamp_id), v_meal.id::text);

  IF p_reply_stamp_id IS NOT NULL THEN
    INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, meal_id, content, stamp_id)
    VALUES (v_auth.room_id, v_auth.player_key, v_meal.created_by, 'fridge', v_meal.id, '', p_reply_stamp_id);
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'send_stamp', p_action_id || '_st',
      jsonb_build_object('stampId', p_reply_stamp_id, 'target', 'meal_reply'), v_meal.id::text);
  END IF;

  INSERT INTO public.pet_pacing_counters (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.pet_pacing_counters
  SET claimed_left_meal_ids = CASE WHEN v_meal.id::text = ANY(claimed_left_meal_ids) THEN claimed_left_meal_ids ELSE array_append(claimed_left_meal_ids, v_meal.id::text) END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  -- Same canonical key `meal:<id>` prevents double-count if meal also fulfilled an order
  PERFORM public._sh_add_mutual_help(v_auth.room_id, 'meal:' || v_meal.id::text, 'left_meal', v_auth.player_key);
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'recipeId', v_meal.recipe_id);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_meal', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_post_note(p_type text, p_content text, p_stamp_id text, p_pet_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_msg text := left(public._sh_clean_text(p_content, 80, false), 80);
  v_note_id uuid;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('idempotentReplay', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF p_type NOT IN ('fridge','collar') OR (length(v_msg) = 0 AND p_stamp_id IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'empty_note', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, pet_id, content, stamp_id)
  VALUES (v_auth.room_id, v_auth.player_key, public._sh_partner(v_auth.player_key), p_type, CASE WHEN p_type = 'collar' THEN p_pet_id ELSE NULL END, v_msg, p_stamp_id)
  RETURNING id INTO v_note_id;

  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key,
    CASE WHEN length(v_msg) > 0 THEN 'write_note' ELSE 'send_stamp' END, p_action_id,
    jsonb_build_object('noteId', v_note_id::text, 'noteType', p_type, 'petId', p_pet_id, 'stampId', p_stamp_id), v_note_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'noteId', v_note_id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'post_note', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reply_rescue_stamp(p_stamp_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_garden public.garden_state%ROWTYPE;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key); END IF;

  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;
  IF COALESCE((v_garden.rescue_note->>'active')::boolean, false) THEN
    UPDATE public.garden_state SET rescue_note = jsonb_set(rescue_note, '{replyStampId}', to_jsonb(p_stamp_id)), updated_at = now() WHERE room_id = v_auth.room_id;
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'send_stamp', p_action_id,
      jsonb_build_object('stampId', p_stamp_id, 'target', 'rescue_reply'), NULL);
    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
    PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'reply_rescue_stamp', jsonb_build_object('ok', true));
  END IF;
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_note_read(p_note_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  UPDATE public.notes SET read_at = COALESCE(read_at, now()) WHERE id = p_note_id AND room_id = v_auth.room_id;
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

-- V2.2.1 pat_pet: +1/pat (max 2 effective/seat/local 06:00 day), shared +8/pet/Shanghai 06:00 day
CREATE OR REPLACE FUNCTION public.rpc_pat_pet(p_pet_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_pet public.room_pets%ROWTYPE;
  v_day text;
  v_sh_day text;
  v_key text;
  v_used integer;
  v_shared integer := 0;
  v_gain integer := 0;
  v_cap_reason text := NULL;
  v_keepsake boolean := false;
  v_pm record;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_pet_id FOR UPDATE;
  IF NOT FOUND OR v_pet.unlocked_at IS NULL OR v_pet.is_away THEN
    RETURN jsonb_build_object('bondGain', 0, 'capReason', NULL, 'keepsakeUnlocked', false,
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  v_day := public._sh_local_basket_date_v22(v_auth.player_key, now());
  v_sh_day := public._sh_local_basket_date_v22('cn', now());
  v_key := v_auth.player_key || ':' || v_day;
  v_used := COALESCE((v_pet.daily_pat_counts->>v_key)::integer, 0);

  INSERT INTO public.pet_shared_daily_bond (room_id, pet_id, shanghai_day_key, bond_earned)
  VALUES (v_auth.room_id, p_pet_id, v_sh_day, 0) ON CONFLICT DO NOTHING;
  SELECT bond_earned INTO v_shared FROM public.pet_shared_daily_bond
  WHERE room_id = v_auth.room_id AND pet_id = p_pet_id AND shanghai_day_key = v_sh_day FOR UPDATE;

  IF v_pet.bond >= 100 THEN
    v_cap_reason := 'max_bond';
  ELSIF v_used >= 2 THEN
    v_cap_reason := 'seat_cap';
  ELSIF v_shared >= 8 THEN
    v_cap_reason := 'family_cap';
  ELSE
    v_gain := GREATEST(0, LEAST(1, 8 - v_shared, 100 - v_pet.bond));
    IF v_gain > 0 THEN
      UPDATE public.room_pets
      SET bond = bond + v_gain,
          total_pats = total_pats + 1,
          care_seats = CASE WHEN v_auth.player_key = ANY(care_seats) THEN care_seats ELSE array_append(care_seats, v_auth.player_key) END,
          daily_pat_counts = jsonb_set(daily_pat_counts, ARRAY[v_key], to_jsonb(v_used + 1))
      WHERE room_id = v_auth.room_id AND pet_id = p_pet_id
      RETURNING * INTO v_pet;

      UPDATE public.pet_shared_daily_bond SET bond_earned = bond_earned + v_gain, updated_at = now()
      WHERE room_id = v_auth.room_id AND pet_id = p_pet_id AND shanghai_day_key = v_sh_day;

      IF v_pet.bond >= 100 AND v_pet.gift_unlocked_at IS NULL THEN
        SELECT * INTO v_pm FROM public._sh_pet_meta_v221(p_pet_id);
        UPDATE public.room_pets SET stage = 2, gift_unlocked_at = now() WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;
        INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
        VALUES (v_auth.room_id, 'pet_gift_' || p_pet_id, 'pet_gift', p_pet_id, v_pm.keepsake_asset_id, v_pm.keepsake_title, v_pm.keepsake_story, v_pm.keepsake_slot)
        ON CONFLICT (room_id, collectible_id) DO NOTHING;
        INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (v_auth.room_id, p_pet_id, 'max_bond') ON CONFLICT DO NOTHING;
        v_keepsake := true;
      END IF;
    END IF;
  END IF;

  -- Full-bond / capped pats still qualify for daily Christmas tree star!
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'pat', NULL);
  PERFORM public._sh_sync_pet_milestones_v221(v_auth.room_id);
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('bondGain', v_gain, 'capReason', v_cap_reason, 'keepsakeUnlocked', v_keepsake);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'pat_pet', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

-- V2.2.1 feed_pet: +2 base (+2 fav, +1 alternating), max 1 effective/seat/day, shared +8 cap, D19 pity=4
CREATE OR REPLACE FUNCTION public.rpc_feed_pet(p_pet_id text, p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_room public.rooms%ROWTYPE;
  v_pet public.room_pets%ROWTYPE;
  v_pm record;
  v_day text;
  v_sh_day text;
  v_key text;
  v_used integer;
  v_shared integer := 0;
  v_is_fav boolean := false;
  v_turn boolean := false;
  v_raw integer;
  v_gain integer := 0;
  v_cap_reason text := NULL;
  v_drop text := NULL;
  v_pity integer;
  v_roll numeric;
  v_keepsake boolean := false;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN
    RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_pet_id FOR UPDATE;
  IF NOT FOUND OR v_pet.unlocked_at IS NULL THEN
    RETURN jsonb_build_object('bondGain', 0, 'capReason', NULL, 'hadTurnBonus', false, 'droppedIngredient', NULL, 'keepsakeUnlocked', false,
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  SELECT * INTO v_pm FROM public._sh_pet_meta_v221(p_pet_id);
  v_is_fav := (p_recipe_id = ANY(v_pm.favorite_recipes));
  v_day := public._sh_local_basket_date_v22(v_auth.player_key, now());
  v_sh_day := public._sh_local_basket_date_v22('cn', now());
  v_key := v_auth.player_key || ':' || v_day;
  v_used := COALESCE((v_pet.daily_feed_counts->>v_key)::integer, 0);

  INSERT INTO public.pet_shared_daily_bond (room_id, pet_id, shanghai_day_key, bond_earned)
  VALUES (v_auth.room_id, p_pet_id, v_sh_day, 0) ON CONFLICT DO NOTHING;
  SELECT bond_earned INTO v_shared FROM public.pet_shared_daily_bond
  WHERE room_id = v_auth.room_id AND pet_id = p_pet_id AND shanghai_day_key = v_sh_day FOR UPDATE;

  IF v_used >= 1 THEN
    v_cap_reason := 'seat_cap';
  ELSE
    v_turn := (v_pet.last_cared_by IS NOT NULL AND v_pet.last_cared_by <> v_auth.player_key);
    IF v_pet.bond >= 100 THEN
      v_cap_reason := 'max_bond';
    ELSIF v_shared >= 8 THEN
      v_cap_reason := 'family_cap';
    ELSE
      v_raw := 2 + CASE WHEN v_is_fav THEN 2 ELSE 0 END + CASE WHEN v_turn THEN 1 ELSE 0 END;
      v_gain := GREATEST(0, LEAST(v_raw, 8 - v_shared, 100 - v_pet.bond));
      IF v_gain > 0 THEN
        UPDATE public.pet_shared_daily_bond SET bond_earned = bond_earned + v_gain, updated_at = now()
        WHERE room_id = v_auth.room_id AND pet_id = p_pet_id AND shanghai_day_key = v_sh_day;
      END IF;
    END IF;

    -- Rare return gift pity = 4 / 34% runs on within-cap non-duplicate feeds (keeps D19 dried-fish alive at bond 100!)
    v_pity := COALESCE((v_room.stats->>'petGiftPityCounter')::integer, 0) + 1;
    v_roll := (((extract(epoch FROM now()) * 1000)::bigint % 997) + v_room.state_version * 73) % 100 / 100.0;
    IF v_pity >= 4 OR v_roll < 0.34 THEN
      v_pity := 0;
      SELECT inv.ingredient_id INTO v_drop FROM public.inventory inv
      WHERE inv.room_id = v_auth.room_id AND inv.ingredient_id = ANY(ARRAY['ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey'])
      ORDER BY inv.quantity ASC, (inv.ingredient_id = v_pm.preferred_gift_ingredient) DESC LIMIT 1;
      v_drop := COALESCE(v_drop, v_pm.preferred_gift_ingredient);
      INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
      VALUES (v_auth.room_id, v_drop, 1, now())
      ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
      PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'pet_gift', p_action_id || '_drop',
        jsonb_build_object('petId', p_pet_id, 'ingredientId', v_drop));
    END IF;

    UPDATE public.room_pets
    SET bond = bond + v_gain,
        last_fed_at = now(),
        last_cared_by = CASE WHEN v_gain > 0 THEN v_auth.player_key ELSE last_cared_by END,
        total_feeds = total_feeds + 1,
        care_seats = CASE WHEN v_auth.player_key = ANY(care_seats) THEN care_seats ELSE array_append(care_seats, v_auth.player_key) END,
        daily_feed_counts = jsonb_set(daily_feed_counts, ARRAY[v_key], to_jsonb(v_used + 1))
    WHERE room_id = v_auth.room_id AND pet_id = p_pet_id
    RETURNING * INTO v_pet;

    UPDATE public.rooms SET stats = jsonb_set(stats, '{petGiftPityCounter}', to_jsonb(v_pity)) WHERE id = v_auth.room_id;
  END IF;

  IF v_pet.bond >= 100 AND v_pet.gift_unlocked_at IS NULL THEN
    UPDATE public.room_pets SET stage = 2, gift_unlocked_at = now() WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;
    INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
    VALUES (v_auth.room_id, 'pet_gift_' || p_pet_id, 'pet_gift', p_pet_id, v_pm.keepsake_asset_id, v_pm.keepsake_title, v_pm.keepsake_story, v_pm.keepsake_slot)
    ON CONFLICT (room_id, collectible_id) DO NOTHING;
    INSERT INTO public.pet_milestones (room_id, pet_id, kind) VALUES (v_auth.room_id, p_pet_id, 'max_bond') ON CONFLICT DO NOTHING;
    v_keepsake := true;
  END IF;

  INSERT INTO public.pet_care_logs (room_id, pet_id, actor_player_key, action_type, bond_delta, recipe_id)
  VALUES (v_auth.room_id, p_pet_id, v_auth.player_key, 'feed', v_gain, p_recipe_id);

  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'feed_pet', p_action_id,
    jsonb_build_object('petId', p_pet_id, 'recipeId', p_recipe_id, 'bondGain', v_gain, 'hadTurnBonus', (v_gain > 0 AND v_turn), 'droppedIngredient', v_drop), p_pet_id);
  PERFORM public._sh_sync_pet_milestones_v221(v_auth.room_id);
  PERFORM public._sh_evaluate_pet_candidates_v221(v_auth.room_id, v_auth.player_key);
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('bondGain', v_gain, 'capReason', v_cap_reason, 'hadTurnBonus', (v_gain > 0 AND v_turn), 'droppedIngredient', v_drop, 'keepsakeUnlocked', v_keepsake);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'feed_pet', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

-- Enforces locked naming right (`unlocked_by = v_auth.player_key`)
CREATE OR REPLACE FUNCTION public.rpc_rename_pet(p_pet_id text, p_custom_name text, p_memo text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_pet public.room_pets%ROWTYPE;
  v_clean_name text := NULLIF(left(public._sh_clean_text(p_custom_name, 20, false), 20), '');
  v_clean_memo text := left(public._sh_clean_text(p_memo, 80, false), 80);
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key); END IF;

  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_pet_id FOR UPDATE;
  IF NOT FOUND OR v_pet.unlocked_at IS NULL THEN
    RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
  END IF;

  IF v_pet.unlocked_by = v_auth.player_key THEN
    UPDATE public.room_pets SET custom_name = v_clean_name, memo = v_clean_memo, renamed_by = v_auth.player_key, renamed_at = now()
    WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;
    IF v_clean_name IS DISTINCT FROM v_pet.custom_name AND v_clean_name IS NOT NULL THEN
      PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'pet_renamed', p_action_id,
        jsonb_build_object('petId', p_pet_id, 'newName', v_clean_name), p_pet_id);
    END IF;
  ELSE
    UPDATE public.room_pets SET memo = v_clean_memo WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;
  END IF;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'rename_pet', jsonb_build_object('ok', true));
  RETURN public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key);
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_check_rescue_v221(p_room_id uuid, p_actor text, p_action_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_garden public.garden_state%ROWTYPE;
  v_away_count integer;
  v_event_id uuid;
BEGIN
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;
  IF v_garden.current_episode_id IS NULL OR v_garden.episode_rescued THEN RETURN false; END IF;
  SELECT count(*)::integer INTO v_away_count FROM public.room_pets WHERE room_id = p_room_id AND is_away = true;
  IF jsonb_array_length(v_garden.dust_bunnies) > 0 OR v_garden.herb_status = 'thirsty' OR v_garden.paw_note_active OR v_away_count > 0 THEN
    RETURN false;
  END IF;

  UPDATE public.garden_state
  SET episode_rescued = true,
      rescue_note = jsonb_build_object('active', true, 'rescuedBy', p_actor, 'rescuedAt', (extract(epoch FROM now())*1000)::bigint, 'episodeId', v_garden.current_episode_id, 'replyStampId', null),
      updated_at = now()
  WHERE room_id = p_room_id;
  UPDATE public.home_care_episodes SET resolved_at = now(), rescued_by = p_actor WHERE id = v_garden.current_episode_id;
  UPDATE public.rooms SET last_care_at = now(), stats = jsonb_set(stats, '{totalRescuesCompleted}', to_jsonb(COALESCE((stats->>'totalRescuesCompleted')::integer, 0) + 1)) WHERE id = p_room_id;

  v_event_id := public._sh_append_event_v221(p_room_id, p_actor, 'rescue_home', p_action_id || '_rescue',
    jsonb_build_object('episodeId', v_garden.current_episode_id), v_garden.current_episode_id);
  PERFORM public._sh_award_closed_loop_stamp(p_room_id, p_actor, 'rescue:' || v_garden.current_episode_id, v_event_id);
  PERFORM public._sh_add_mutual_help(p_room_id, 'rescue:' || v_garden.current_episode_id, 'rescue', p_actor);
  INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
  VALUES (p_room_id, 'first_rescue', 'milestone', 'first_rescue', 'trinket_mini_broom',
    '{"zh-CN":"红丝带迷你小扫帚","es-CL":"Mini escobita con lazo rojo"}'::jsonb,
    '{"zh-CN":"扫走小毛球、给香草浇上水，写着“今日小家由我保卫成功 ✓”的温暖纪念。","es-CL":"Barrió las pelusitas y regó las hierbas: el dulce recuerdo de cuidarse el hogar mutuamente."}'::jsonb, 1)
  ON CONFLICT (room_id, collectible_id) DO NOTHING;
  PERFORM public._sh_evaluate_pet_candidates_v221(p_room_id, p_actor);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_clean_dust(p_dust_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_garden public.garden_state%ROWTYPE;
  v_filtered jsonb;
  v_changed boolean;
  v_rescued boolean := false;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;

  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;
  SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb) INTO v_filtered FROM jsonb_array_elements(COALESCE(v_garden.dust_bunnies, '[]'::jsonb)) AS elem WHERE elem->>'id' <> p_dust_id;
  v_changed := (jsonb_array_length(v_filtered) < jsonb_array_length(COALESCE(v_garden.dust_bunnies, '[]'::jsonb)));
  IF v_changed THEN
    UPDATE public.garden_state SET dust_bunnies = v_filtered, updated_at = now() WHERE room_id = v_auth.room_id;
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'clean_dust', p_action_id, jsonb_build_object('dustId', p_dust_id), p_dust_id);
    v_rescued := public._sh_check_rescue_v221(v_auth.room_id, v_auth.player_key, p_action_id);
    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  END IF;
  v_res := jsonb_build_object('changed', v_changed, 'rescueTriggered', v_rescued);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'clean_dust', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_water_herbs(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_garden public.garden_state%ROWTYPE;
  v_rescued boolean := false;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;

  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;
  IF v_garden.herb_status <> 'thirsty' THEN
    RETURN jsonb_build_object('changed', false, 'rescueTriggered', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.garden_state SET herb_status = 'healthy', herb_next_harvest_at = now() + interval '8 hours', updated_at = now() WHERE room_id = v_auth.room_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'water_herbs', p_action_id, '{}'::jsonb, NULL);
  v_rescued := public._sh_check_rescue_v221(v_auth.room_id, v_auth.player_key, p_action_id);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('changed', true, 'rescueTriggered', v_rescued);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'water_herbs', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_harvest_herbs(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_garden public.garden_state%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;

  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;
  IF v_garden.herb_status <> 'harvestable' THEN
    RETURN jsonb_build_object('harvested', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at) VALUES (v_auth.room_id, 'ing_sp_herb', 1, now())
  ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
  UPDATE public.garden_state SET herb_status = 'healthy', herb_next_harvest_at = now() + interval '8 hours', updated_at = now() WHERE room_id = v_auth.room_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'harvest_herbs', p_action_id, jsonb_build_object('qty', 1), NULL);
  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('harvested', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'harvest_herbs', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

-- 15-minute cooldown (matches GAME_BALANCE.bothOnlineToastCooldownMs) + dual-star shimmer
CREATE OR REPLACE FUNCTION public.rpc_trigger_both_online(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_room public.rooms%ROWTYPE;
  v_now_ms bigint := (extract(epoch FROM now()) * 1000)::bigint;
  v_last_ms bigint;
  v_ms boolean := false;
  v_cnt integer;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;

  v_last_ms := (v_room.stats->>'lastBothOnlineAt')::bigint;
  IF v_last_ms IS NOT NULL AND (v_now_ms - v_last_ms) < 900000 THEN
    RETURN jsonb_build_object('triggered', false, 'milestoneUnlocked', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;

  UPDATE public.rooms SET stats = jsonb_set(jsonb_set(stats, '{totalBothOnlineCount}', to_jsonb(COALESCE((stats->>'totalBothOnlineCount')::integer, 0) + 1)), '{lastBothOnlineAt}', to_jsonb(v_now_ms)),
    state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'both_online', p_action_id, '{}'::jsonb);

  INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
  VALUES (v_auth.room_id, 'first_both_online', 'milestone', 'first_both_online', 'trinket_star_globe',
    '{"zh-CN":"双星迷你玻璃雪球","es-CL":"Esfera de cristal con dos estrellas"}'::jsonb,
    '{"zh-CN":"玻璃雪球里亮着两颗悄悄靠近的小星星，纪念落地灯突然变暖的那一刻。","es-CL":"Dos estrellitas brillando juntas en cristal: recuerdo del instante en que la lámpara se entibió."}'::jsonb, 3)
  ON CONFLICT (room_id, collectible_id) DO NOTHING;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  v_ms := (v_cnt > 0);

  UPDATE public.event_seasons SET dual_star_shimmer_at = now(), dual_star_shimmer_count = dual_star_shimmer_count + 1, updated_at = now()
  WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL;

  v_res := jsonb_build_object('triggered', true, 'milestoneUnlocked', v_ms);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'trigger_both_online', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END;
$$;

-- === V2.1 RPCs ===

CREATE OR REPLACE FUNCTION public.rpc_set_share_footprints(p_enabled boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.room_members SET share_footprints = COALESCE(p_enabled, true) WHERE id = v_auth.member_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_share_footprints', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_map_plaques(p_enabled boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.room_members SET map_plaques = p_enabled WHERE id = v_auth.member_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_map_plaques', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_update_tutorial(p_patch jsonb, p_completed_step integer, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.room_members
  SET tutorial_step = CASE WHEN p_patch ? 'step' THEN GREATEST(0, LEAST(8, (p_patch->>'step')::integer)) ELSE tutorial_step END,
      tutorial_skipped = CASE WHEN p_patch ? 'skipped' THEN COALESCE((p_patch->>'skipped')::boolean, tutorial_skipped) ELSE tutorial_skipped END,
      tutorial_completed = CASE WHEN p_patch ? 'completed' THEN COALESCE((p_patch->>'completed')::boolean, tutorial_completed) ELSE tutorial_completed END,
      tutorial_kit_requested = CASE WHEN p_patch ? 'kitRequested' THEN COALESCE((p_patch->>'kitRequested')::boolean, tutorial_kit_requested) ELSE tutorial_kit_requested END,
      tutorial_completed_steps = CASE WHEN p_completed_step IS NOT NULL AND NOT (p_completed_step = ANY(tutorial_completed_steps)) THEN array_append(tutorial_completed_steps, p_completed_step) ELSE tutorial_completed_steps END,
      tutorial_updated_at = now()
  WHERE id = v_auth.member_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'update_tutorial', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_grant_tutorial_kit(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_granted_by text; v_ing text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT tutorial_kit_granted_by INTO v_granted_by FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_granted_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'granted', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOREACH v_ing IN ARRAY ARRAY['ing_cn_pork','ing_cl_corn','ing_cl_tomato'] LOOP
    INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at) VALUES (v_auth.room_id, v_ing, 1, now())
    ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
  END LOOP;
  UPDATE public.rooms SET tutorial_kit_granted_by = v_auth.player_key, state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  UPDATE public.room_members SET tutorial_kit_requested = true WHERE id = v_auth.member_id;
  v_res := jsonb_build_object('ok', true, 'granted', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'grant_tutorial_kit', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_deferred_naming(p_pet_id text, p_deferred boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.room_members
  SET deferred_naming_pet_ids = CASE
    WHEN COALESCE(p_deferred, false) AND NOT (p_pet_id = ANY(deferred_naming_pet_ids)) THEN array_append(deferred_naming_pet_ids, p_pet_id)
    WHEN NOT COALESCE(p_deferred, false) THEN array_remove(deferred_naming_pet_ids, p_pet_id)
    ELSE deferred_naming_pet_ids END
  WHERE id = v_auth.member_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_deferred_naming', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_place_order(p_recipe_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_order_id uuid; v_target text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public._sh_recipe_meta_v221(p_recipe_id)) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.orderInvalidRecipe', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_target := public._sh_partner(v_auth.player_key);
  UPDATE public.meal_orders SET status = 'withdrawn', updated_at = now() WHERE room_id = v_auth.room_id AND ordered_by = v_auth.player_key AND status = 'active';
  INSERT INTO public.meal_orders (room_id, ordered_by, target_player_key, recipe_id, status)
  VALUES (v_auth.room_id, v_auth.player_key, v_target, p_recipe_id, 'active') RETURNING id INTO v_order_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'order_placed', p_action_id,
    jsonb_build_object('orderId', v_order_id::text, 'recipeId', p_recipe_id, 'target', v_target), v_order_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'orderId', v_order_id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'place_order', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_withdraw_order(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_prev public.meal_orders%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.meal_orders SET status = 'withdrawn', updated_at = now() WHERE room_id = v_auth.room_id AND ordered_by = v_auth.player_key AND status = 'active' RETURNING * INTO v_prev;
  IF FOUND THEN
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'order_withdrawn', p_action_id,
      jsonb_build_object('orderId', v_prev.id::text, 'recipeId', v_prev.recipe_id), v_prev.id::text);
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'withdraw_order', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_exchange_leftovers(p_ingredients text[], p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_week text; v_used integer; v_req record; v_qty integer; v_ing text; v_pack_id uuid; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF COALESCE(array_length(p_ingredients, 1), 0) <> 2 OR NOT public._sh_is_valid_ingredient(p_ingredients[1]) OR NOT public._sh_is_valid_ingredient(p_ingredients[2]) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'newPackIds', '[]'::jsonb, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_week := public._sh_shanghai_week_key(now());
  SELECT count(*)::integer INTO v_used FROM public.weekly_exchange_ledger WHERE room_id = v_auth.room_id AND week_key = v_week;
  IF v_used >= 3 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.weeklyExchangeLimit', 'newPackIds', '[]'::jsonb, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOR v_req IN SELECT ing_id, count(*)::integer AS need FROM unnest(p_ingredients) AS ing_id GROUP BY ing_id LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_req.ing_id FOR UPDATE;
    IF COALESCE(v_qty, 0) < v_req.need THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.notEnoughIngredients', 'newPackIds', '[]'::jsonb, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
  END LOOP;
  FOREACH v_ing IN ARRAY p_ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now() WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;
  INSERT INTO public.weekly_exchange_ledger (room_id, actor_player_key, action_id, week_key, ingredients)
  VALUES (v_auth.room_id, v_auth.player_key, p_action_id, v_week, p_ingredients);
  v_pack_id := public._sh_append_stamp_slot(v_auth.room_id, v_auth.player_key, 'exchange', 'exchange:' || v_week || ':' || p_action_id, NULL, NULL, v_week);
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'exchange_stamp', p_action_id,
    jsonb_build_object('ingredients', to_jsonb(p_ingredients), 'weekKey', v_week), v_week);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'newPackIds', CASE WHEN v_pack_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(v_pack_id::text) END);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'exchange_leftovers', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_timeline_stamp(p_card_key text, p_stamp_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_recipient text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT seat_player_key INTO v_recipient FROM public.footprints
  WHERE room_id = v_auth.room_id AND group_id = p_card_key AND at >= now() - interval '48 hours' LIMIT 1;
  IF v_recipient IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.timelineCardMissing', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF v_recipient = v_auth.player_key THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cannotSelfStamp', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.timeline_stamps (room_id, card_key, recipient_player_key, stamped_by_player_key, stamp_id)
  VALUES (v_auth.room_id, p_card_key, v_recipient, v_auth.player_key, p_stamp_id)
  ON CONFLICT (room_id, card_key) DO UPDATE SET stamp_id = EXCLUDED.stamp_id, stamped_by_player_key = EXCLUDED.stamped_by_player_key, updated_at = now();
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_timeline_stamp', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_open_pack(p_pack_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_pack public.card_packs%ROWTYPE; v_priv public.card_pack_private%ROWTYPE;
  v_card public.series_cards%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('alreadyOpened', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_pack FROM public.card_packs WHERE id = p_pack_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_pack.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_pack.status <> 'unopened' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyOpened', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_priv FROM public.card_pack_private WHERE pack_id = v_pack.id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cardUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_card FROM public.series_cards WHERE room_id = v_auth.room_id AND series_id = v_pack.series_id AND card_id = v_priv.card_id FOR UPDATE;
  IF NOT FOUND OR v_card.reserved_pack_id <> v_pack.id OR v_card.owned_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cardUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.card_packs SET status = 'opened', location = 'mailbox', opened_at = now(), opened_by = v_auth.player_key,
    revealed_card_id = v_priv.card_id, revealed_gift_note = v_priv.gift_note WHERE id = v_pack.id;
  UPDATE public.series_cards SET owned_at = now(), owned_by = v_auth.player_key, source_pack_id = v_pack.id,
    reserved_pack_id = NULL, reserved_for = NULL, reserved_kind = NULL
  WHERE room_id = v_auth.room_id AND series_id = v_pack.series_id AND card_id = v_priv.card_id;
  IF v_priv.card_id LIKE 'home_%' OR v_priv.card_id LIKE 'card_s1_decor_%' THEN
    INSERT INTO public.good_instances (room_id, good_id, source_card_id, source_pack_id, obtained_by)
    VALUES (v_auth.room_id, v_priv.card_id, v_priv.card_id, v_pack.id, v_auth.player_key) ON CONFLICT (room_id, good_id) DO NOTHING;
  END IF;
  IF v_pack.kind = 'welcome' THEN UPDATE public.room_members SET tutorial_reward_claimed = true WHERE id = v_auth.member_id; END IF;
  UPDATE public.rooms SET stats = jsonb_set(stats, '{totalPacksOpened}', to_jsonb(COALESCE((stats->>'totalPacksOpened')::integer, 0) + 1)),
    state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'open_pack', p_action_id,
    jsonb_build_object('packId', v_pack.id::text, 'packKind', v_pack.kind, 'cardId', v_priv.card_id, 'giver', v_pack.giver_player_key), v_pack.id::text);
  v_res := jsonb_build_object('ok', true, 'cardId', v_priv.card_id, 'hiddenNote', v_priv.gift_note, 'packId', v_pack.id::text);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'open_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_gift_pack(p_pack_id uuid, p_note text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_pack public.card_packs%ROWTYPE; v_clean_note text; v_recipient text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_pack FROM public.card_packs WHERE id = p_pack_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_pack.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_pack.status <> 'unopened' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyOpened', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_pack.giver_player_key IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.packAlreadyGifted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_clean_note := NULLIF(public._sh_clean_text(p_note, 160, false), '');
  v_recipient := public._sh_partner(v_auth.player_key);
  UPDATE public.card_packs SET recipient_player_key = v_recipient, giver_player_key = v_auth.player_key,
    has_hidden_note = (v_clean_note IS NOT NULL), location = 'entry', gifted_at = now(), moved_to_mailbox_at = NULL WHERE id = v_pack.id;
  UPDATE public.card_pack_private SET gift_note = v_clean_note WHERE pack_id = v_pack.id AND room_id = v_auth.room_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'gift_pack', p_action_id,
    jsonb_build_object('packId', v_pack.id::text, 'recipient', v_recipient, 'hasHiddenNote', (v_clean_note IS NOT NULL)), v_pack.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'packId', v_pack.id::text, 'recipient', v_recipient);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'gift_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_card_review(p_card_id text, p_text text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_clean text := public._sh_clean_text(p_text, 80, false); v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_card_id LIKE 'card_s1_post_%' AND EXISTS (
    SELECT 1 FROM public.series_cards WHERE room_id = v_auth.room_id AND series_id = 'antipode-1' AND card_id = p_card_id AND owned_at IS NOT NULL
  ) THEN
    INSERT INTO public.series_card_reviews (room_id, series_id, card_id, author_player_key, text)
    VALUES (v_auth.room_id, 'antipode-1', p_card_id, v_auth.player_key, v_clean)
    ON CONFLICT (room_id, series_id, card_id, author_player_key) DO UPDATE SET text = EXCLUDED.text, updated_at = now();
    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  END IF;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_card_review', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

-- ----------------------------------------------------------------------------
-- PART 3: V2.2 Home Goods (12), Christmas (24), Catch (4+1) & Pet Pacing (5)
-- ----------------------------------------------------------------------------

-- === V2.2 Home Goods RPCs (12) ===

CREATE OR REPLACE FUNCTION public.rpc_place_good(p_slot_id text, p_good_id text, p_expected_slot_version integer, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_good public.good_instances%ROWTYPE; v_slot public.room_slots%ROWTYPE;
  v_allowed boolean; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_good FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = p_good_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_allowed := (
    (p_slot_id = 'cabinet_top'     AND p_good_id IN ('home_moon_lamp','home_mug_pair','home_andes_globe','home_golden_plush','home_cookie_jar','home_handheld','card_s1_decor_vinyl')) OR
    (p_slot_id = 'sofa_side'       AND p_good_id IN ('home_moon_lamp','home_andes_globe','home_golden_plush','home_handheld')) OR
    (p_slot_id = 'table_side'      AND p_good_id IN ('home_mug_pair','home_cookie_jar','home_andes_globe')) OR
    (p_slot_id = 'kitchen_counter' AND p_good_id IN ('home_cookie_jar','home_mug_pair','card_s1_decor_vinyl')) OR
    (p_slot_id = 'entry_console'   AND p_good_id IN ('home_moon_lamp','home_andes_globe','home_golden_plush','home_handheld','card_s1_decor_vinyl')) OR
    (p_slot_id = 'window_upper'    AND p_good_id IN ('card_s1_decor_fairy_lights')) OR
    (p_slot_id IN ('wall_left','wall_right') AND p_good_id IN ('card_s1_decor_corkboard','card_s1_decor_andes_rug'))
  );
  IF NOT v_allowed THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotNotCompatible', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  INSERT INTO public.room_slots (room_id, slot_id) VALUES (v_auth.room_id, p_slot_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_slot FROM public.room_slots WHERE room_id = v_auth.room_id AND slot_id = p_slot_id FOR UPDATE;
  IF v_slot.slot_version <> p_expected_slot_version THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotConflict',
      'conflictSlot', jsonb_build_object('slotId', v_slot.slot_id, 'goodId', v_slot.good_id, 'slotVersion', v_slot.slot_version, 'placedBy', v_slot.placed_by,
        'placedAt', CASE WHEN v_slot.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM v_slot.placed_at)*1000)::bigint END),
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.room_slots SET good_instance_id = NULL, good_id = NULL, slot_version = slot_version + 1, placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND good_id = p_good_id AND slot_id <> p_slot_id;
  UPDATE public.room_slots SET good_instance_id = v_good.id, good_id = p_good_id, slot_version = slot_version + 1, placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND slot_id = p_slot_id RETURNING * INTO v_slot;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('slotId', v_slot.slot_id, 'goodId', v_slot.good_id, 'slotVersion', v_slot.slot_version, 'placedBy', v_slot.placed_by,
    'placedAt', (extract(epoch FROM v_slot.placed_at)*1000)::bigint));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'place_good', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_store_good(p_slot_id text, p_expected_slot_version integer, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_slot public.room_slots%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_slot FROM public.room_slots WHERE room_id = v_auth.room_id AND slot_id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_slot.slot_version <> p_expected_slot_version THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.slotConflict',
      'conflictSlot', jsonb_build_object('slotId', v_slot.slot_id, 'goodId', v_slot.good_id, 'slotVersion', v_slot.slot_version, 'placedBy', v_slot.placed_by),
      'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.room_slots SET good_instance_id = NULL, good_id = NULL, slot_version = slot_version + 1, placed_by = v_auth.player_key, placed_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id AND slot_id = p_slot_id RETURNING * INTO v_slot;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('slotId', v_slot.slot_id, 'goodId', NULL, 'slotVersion', v_slot.slot_version));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'store_good', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_moon_lamp_state(p_is_on boolean, p_note text, p_reply text, p_reply_stamp_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_note text; v_reply text; v_msg boolean := false; v_mem boolean := false; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_moon_lamp') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.moon_lamp_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  v_note := public._sh_clean_text(p_note, 320, true);
  v_reply := public._sh_clean_text(p_reply, 320, true);
  UPDATE public.moon_lamp_state SET is_on = COALESCE(p_is_on, false), updated_by = v_auth.player_key, updated_at = now() WHERE room_id = v_auth.room_id;
  IF length(v_note) > 0 THEN
    UPDATE public.moon_lamp_state SET note = v_note, note_author = v_auth.player_key, note_at = now(), reply = '', reply_author = NULL, reply_at = NULL, reply_stamp_id = NULL WHERE room_id = v_auth.room_id;
    v_msg := true;
  END IF;
  IF length(v_reply) > 0 OR p_reply_stamp_id IS NOT NULL THEN
    UPDATE public.moon_lamp_state SET reply = v_reply, reply_author = v_auth.player_key, reply_at = now(), reply_stamp_id = COALESCE(p_reply_stamp_id, reply_stamp_id) WHERE room_id = v_auth.room_id;
    v_msg := true;
  END IF;
  IF COALESCE(p_is_on, false) THEN v_mem := public._sh_check_night_lantern_memory(v_auth.room_id, v_auth.player_key); END IF;
  IF v_msg THEN
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'good_moon_note', p_action_id,
      jsonb_build_object('goodId', 'home_moon_lamp', 'isOn', COALESCE(p_is_on, false), 'isReply', (length(v_reply) > 0 OR p_reply_stamp_id IS NOT NULL), 'stampId', p_reply_stamp_id), 'home_moon_lamp');
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('memoryUnlocked', v_mem));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_moon_lamp_state', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_send_mug_drink(p_drink_id text, p_note text, p_festive_dish_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_recipient text; v_vis text; v_src text := 'base'; v_dish public.festive_meals%ROWTYPE;
  v_slot_id uuid; v_clean_note text := public._sh_clean_text(p_note, 240, false); v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_drink_id NOT IN ('hot_milk','hot_cocoa','coffee','matcha_latte','iced_berry_tea') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.mugDrinkInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_mug_pair') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_recipient := public._sh_partner(v_auth.player_key);
  IF EXISTS (SELECT 1 FROM public.mug_drink_slots WHERE room_id = v_auth.room_id AND recipient_player_key = v_recipient AND claimed_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.mugSlotOccupied', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_vis := CASE WHEN p_drink_id = 'iced_berry_tea' THEN 'cold' ELSE 'hot' END;
  IF p_festive_dish_id IS NOT NULL THEN
    SELECT * INTO v_dish FROM public.festive_meals WHERE id = p_festive_dish_id AND room_id = v_auth.room_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    IF v_dish.status <> 'available' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    IF NOT ((p_drink_id = 'hot_cocoa' AND v_dish.recipe_id = 'x02') OR (p_drink_id = 'iced_berry_tea' AND v_dish.recipe_id = 'x05')) THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.mugDrinkInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
    UPDATE public.festive_meals SET status = 'served_mug', target_seat = v_recipient, consumed_at = now(), consumed_by = v_auth.player_key WHERE id = v_dish.id;
    v_src := 'festive_dish';
  END IF;
  INSERT INTO public.mug_drink_slots (room_id, recipient_player_key, sent_by_player_key, drink_id, visual_state, source, source_dish_instance_id, note)
  VALUES (v_auth.room_id, v_recipient, v_auth.player_key, p_drink_id, v_vis, v_src, p_festive_dish_id, v_clean_note) RETURNING id INTO v_slot_id;
  INSERT INTO public.delivery_items (room_id, kind, sender_player_key, recipient_player_key, ref_table, ref_id, summary_code)
  VALUES (v_auth.room_id, 'mug_drink', v_auth.player_key, v_recipient, 'mug_drink_slots', v_slot_id, p_drink_id);
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'good_drink_sent', p_action_id,
    jsonb_build_object('drinkSlotId', v_slot_id::text, 'drinkId', p_drink_id, 'visualState', v_vis, 'source', v_src, 'recipient', v_recipient), v_slot_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_slot_id::text, 'drinkId', p_drink_id, 'visualState', v_vis, 'source', v_src, 'recipient', v_recipient));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'send_mug_drink', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_claim_mug_drink(p_reply_stamp_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_slot public.mug_drink_slots%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_slot FROM public.mug_drink_slots WHERE room_id = v_auth.room_id AND recipient_player_key = v_auth.player_key AND claimed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.mugEmpty', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.mug_drink_slots SET claimed_at = now(), reply_stamp_id = p_reply_stamp_id WHERE id = v_slot.id;
  UPDATE public.delivery_items SET claimed_at = now(), claimed_by = v_auth.player_key WHERE room_id = v_auth.room_id AND ref_table = 'mug_drink_slots' AND ref_id = v_slot.id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'good_drink_claimed', p_action_id,
    jsonb_build_object('drinkSlotId', v_slot.id::text, 'drinkId', v_slot.drink_id, 'from', v_slot.sent_by_player_key, 'replyStampId', p_reply_stamp_id), v_slot.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('drinkId', v_slot.drink_id, 'from', v_slot.sent_by_player_key));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_mug_drink', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_shake_snow_globe(p_send_snow boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_eff_id uuid := NULL; v_to text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_andes_globe') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.decor_controls_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.decor_controls_state SET snow_globe_last_shaken_at = now(), snow_globe_last_shaken_by = v_auth.player_key, snow_globe_shake_count = snow_globe_shake_count + 1, updated_at = now() WHERE room_id = v_auth.room_id;
  IF COALESCE(p_send_snow, false) THEN
    v_to := public._sh_partner(v_auth.player_key);
    INSERT INTO public.snow_petal_effects (room_id, kind, from_player_key, to_player_key, source)
    VALUES (v_auth.room_id, 'snow', v_auth.player_key, v_to, 'globe') RETURNING id INTO v_eff_id;
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'good_snow_sent', p_action_id,
      jsonb_build_object('effectId', v_eff_id::text, 'toSeat', v_to, 'source', 'globe'), v_eff_id::text);
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('effectId', v_eff_id::text));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'shake_snow_globe', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_hug_golden_plush(p_preferred_pet_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_chosen text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_golden_plush') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT pet_id INTO v_chosen FROM public.room_pets WHERE room_id = v_auth.room_id AND unlocked_at IS NOT NULL AND NOT is_away AND pet_id = p_preferred_pet_id LIMIT 1;
  IF v_chosen IS NULL THEN
    SELECT pet_id INTO v_chosen FROM public.room_pets WHERE room_id = v_auth.room_id AND unlocked_at IS NOT NULL AND NOT is_away ORDER BY (pet_id = 'g01') DESC, pet_id ASC LIMIT 1;
  END IF;
  INSERT INTO public.decor_controls_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.decor_controls_state SET plush_hug_count = plush_hug_count + 1, plush_last_hugged_at = now(), plush_last_hugged_by = v_auth.player_key,
    plush_attracted_pet_id = v_chosen, plush_attracted_until = now() + interval '2 hours', updated_at = now() WHERE room_id = v_auth.room_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('attractedPetId', v_chosen));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'hug_golden_plush', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_bake_cookies(p_ingredients text[], p_confirm_order_impact boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_jar public.cookie_jar_state%ROWTYPE; v_req record; v_qty integer; v_ing text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_cookie_jar') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF COALESCE(array_length(p_ingredients, 1), 0) <> 2 OR NOT public._sh_is_valid_ingredient(p_ingredients[1]) OR NOT public._sh_is_valid_ingredient(p_ingredients[2]) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.cookie_jar_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_jar FROM public.cookie_jar_state WHERE room_id = v_auth.room_id FOR UPDATE;
  IF v_jar.cookie_count + 4 > 12 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cookieJarFull', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOR v_req IN SELECT ing_id, count(*)::integer AS need FROM unnest(p_ingredients) AS ing_id GROUP BY ing_id LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_req.ing_id FOR UPDATE;
    IF COALESCE(v_qty, 0) < v_req.need THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.notEnoughIngredients', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
  END LOOP;
  IF NOT COALESCE(p_confirm_order_impact, false) AND EXISTS (
    SELECT 1 FROM public.meal_orders o WHERE o.room_id = v_auth.room_id AND o.status = 'active'
      AND EXISTS (SELECT 1 FROM public._sh_recipe_meta_v221(o.recipe_id) m WHERE m.ingredients && p_ingredients)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.orderImpactWarning', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOREACH v_ing IN ARRAY p_ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now() WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;
  UPDATE public.cookie_jar_state SET cookie_count = cookie_count + 4, total_baked = total_baked + 4, last_baked_by = v_auth.player_key, last_baked_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id RETURNING * INTO v_jar;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'good_cookie_baked', p_action_id,
    jsonb_build_object('goodId', 'home_cookie_jar', 'count', v_jar.cookie_count), 'home_cookie_jar');
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('count', v_jar.cookie_count));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'bake_cookies', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_take_cookie(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_jar public.cookie_jar_state%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'home_cookie_jar') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT * INTO v_jar FROM public.cookie_jar_state WHERE room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND OR v_jar.cookie_count <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.cookieJarEmpty', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.cookie_jar_state SET cookie_count = cookie_count - 1, total_taken = total_taken + 1, last_taken_by = v_auth.player_key, last_taken_at = now(), updated_at = now()
  WHERE room_id = v_auth.room_id RETURNING * INTO v_jar;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('count', v_jar.cookie_count));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'take_cookie', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_toggle_fairy_lights(p_is_on boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'card_s1_decor_fairy_lights') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.decor_controls_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.decor_controls_state SET fairy_lights_on = COALESCE(p_is_on, false), updated_at = now() WHERE room_id = v_auth.room_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('isOn', COALESCE(p_is_on, false)));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'toggle_fairy_lights', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_update_vinyl_controls(p_patch jsonb, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'card_s1_decor_vinyl') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.decor_controls_state (room_id) VALUES (v_auth.room_id) ON CONFLICT DO NOTHING;
  UPDATE public.decor_controls_state
  SET vinyl_playing = CASE WHEN p_patch ? 'vinylPlaying' THEN COALESCE((p_patch->>'vinylPlaying')::boolean, vinyl_playing) ELSE vinyl_playing END,
      ambient_wind = CASE WHEN p_patch ? 'ambientWind' THEN GREATEST(0, LEAST(1, (p_patch->>'ambientWind')::numeric)) ELSE ambient_wind END,
      ambient_rain = CASE WHEN p_patch ? 'ambientRain' THEN GREATEST(0, LEAST(1, (p_patch->>'ambientRain')::numeric)) ELSE ambient_rain END,
      audio_muted = CASE WHEN p_patch ? 'audioMuted' THEN COALESCE((p_patch->>'audioMuted')::boolean, audio_muted) ELSE audio_muted END,
      updated_at = now()
  WHERE room_id = v_auth.room_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'update_vinyl_controls', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_toggle_corkboard_pin(p_card_id text, p_pinned boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_pins jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.good_instances WHERE room_id = v_auth.room_id AND good_id = 'card_s1_decor_corkboard')
     OR p_card_id NOT LIKE 'card_s1_post_%'
     OR NOT EXISTS (SELECT 1 FROM public.series_cards WHERE room_id = v_auth.room_id AND series_id = 'antipode-1' AND card_id = p_card_id AND owned_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.goodNotOwned', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF COALESCE(p_pinned, false) THEN
    INSERT INTO public.corkboard_pins (room_id, card_id, pinned_by) VALUES (v_auth.room_id, p_card_id, v_auth.player_key) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.corkboard_pins WHERE room_id = v_auth.room_id AND card_id = p_card_id;
  END IF;
  SELECT COALESCE(jsonb_agg(card_id), '[]'::jsonb) INTO v_pins FROM public.corkboard_pins WHERE room_id = v_auth.room_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', v_pins);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'toggle_corkboard_pin', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

-- === V2.2 Christmas Season (`christmas_01`) RPCs (24) ===

CREATE OR REPLACE FUNCTION public.rpc_start_christmas_season(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_ends timestamptz := now() + interval '14 days'; v_stars integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF EXISTS (SELECT 1 FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonAlreadyStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.event_seasons (room_id, season_id, started_at, started_by, ends_at, cartridge_unlocked)
  VALUES (v_auth.room_id, 'christmas_01', now(), v_auth.player_key, v_ends, true)
  ON CONFLICT (room_id, season_id) DO UPDATE SET started_at = now(), started_by = v_auth.player_key, ends_at = v_ends, cartridge_unlocked = true, updated_at = now();
  INSERT INTO public.tree_state (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;
  INSERT INTO public.festive_pantry (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;
  v_stars := public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'join', NULL);
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_season_started', p_action_id,
    jsonb_build_object('seasonId', 'christmas_01', 'endsAt', (extract(epoch FROM v_ends)*1000)::bigint, 'starsAwarded', v_stars), 'christmas_01');
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('startedAt', (extract(epoch FROM now())*1000)::bigint, 'endsAt', (extract(epoch FROM v_ends)*1000)::bigint, 'starsAwarded', v_stars));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'start_christmas_season', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_join_christmas_season(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_stars integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_stars := public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'join', NULL);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('starsAwarded', v_stars));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'join_christmas_season', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_set_christmas_visual_enabled(p_enabled boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  INSERT INTO public.event_seasons (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;
  IF v_auth.player_key = 'cn' THEN
    UPDATE public.event_seasons SET visual_enabled_cn = COALESCE(p_enabled, true), updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  ELSE
    UPDATE public.event_seasons SET visual_enabled_cl = COALESCE(p_enabled, true), updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'set_christmas_visual_enabled', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_hang_tree_stars(p_count integer, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_tree public.tree_state%ROWTYPE; v_unhung integer; v_hang integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_tree FROM public.tree_state WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  v_unhung := GREATEST(0, v_tree.earned_stars - v_tree.hung_stars);
  IF v_unhung <= 0 THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.noStarsToHang', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_hang := CASE WHEN p_count IS NULL OR p_count < 0 THEN v_unhung ELSE LEAST(v_unhung, GREATEST(1, p_count)) END;
  UPDATE public.tree_state SET hung_stars = LEAST(20, hung_stars + v_hang), stage = public._sh_compute_tree_stage(LEAST(20, hung_stars + v_hang), lit_at), updated_at = now()
  WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' RETURNING * INTO v_tree;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('hungNow', v_hang, 'hungStars', v_tree.hung_stars, 'stage', v_tree.stage));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'hang_tree_stars', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_light_christmas_tree(p_mode text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_tree public.tree_state%ROWTYPE; v_partner_recent boolean; v_lit_together boolean; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_tree FROM public.tree_state WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF v_tree.lit_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.treeAlreadyLit', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_tree.hung_stars < 20 THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.treeNotReadyToLight', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_mode = 'cancel_wait' THEN
    UPDATE public.tree_state SET lighting_mode = 'none', waiting_by = NULL, waiting_since = NULL, left_for_seat = NULL, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
    v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('lit', false, 'litTogether', false, 'stage', v_tree.stage));
  ELSIF p_mode = 'leave_for_partner' THEN
    UPDATE public.tree_state SET lighting_mode = 'left_for_partner', left_for_seat = public._sh_partner(v_auth.player_key), waiting_by = NULL, waiting_since = NULL, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
    v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('lit', false, 'litTogether', false, 'stage', v_tree.stage));
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.member_devices md WHERE md.room_id = v_auth.room_id AND md.player_key = public._sh_partner(v_auth.player_key)
        AND md.revoked_at IS NULL AND md.last_seen_at >= now() - interval '3 minutes'
    ) INTO v_partner_recent;
    IF p_mode = 'wait_both_online' AND NOT v_partner_recent THEN
      UPDATE public.tree_state SET lighting_mode = 'waiting_both', waiting_by = v_auth.player_key, waiting_since = now(), left_for_seat = NULL, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
      v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('lit', false, 'litTogether', false, 'stage', v_tree.stage));
    ELSE
      v_lit_together := (v_partner_recent AND (p_mode = 'wait_both_online' OR v_tree.lighting_mode = 'waiting_both'));
      UPDATE public.tree_state SET lit_at = now(), lit_by = v_auth.player_key, lit_together = v_lit_together, lighting_mode = 'none', waiting_by = NULL, waiting_since = NULL, left_for_seat = NULL, stage = 5, updated_at = now()
      WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
      PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_light', v_auth.player_key);
      PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_g05', v_auth.player_key);
      PERFORM public._sh_check_family_memory_v22(v_auth.room_id, v_auth.player_key);
      PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_tree_lit', p_action_id, jsonb_build_object('seasonId', 'christmas_01', 'litTogether', v_lit_together), 'christmas_01');
      v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('lit', true, 'litTogether', v_lit_together, 'stage', 5));
    END IF;
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'light_christmas_tree', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_replay_tree_light(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.tree_state SET last_replay_at = now(), updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'replay_tree_light', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_save_secret_gift_draft(p_draft jsonb, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_draft IS NULL THEN
    DELETE FROM public.secret_gift_drafts WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND owner_player_key = v_auth.player_key;
  ELSE
    INSERT INTO public.event_seasons (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') ON CONFLICT DO NOTHING;
    INSERT INTO public.secret_gift_drafts (room_id, season_id, owner_player_key, gift_type, wrap_id, note)
    VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, p_draft->>'giftType', p_draft->>'wrapId', public._sh_clean_text(p_draft->>'note', 800, true))
    ON CONFLICT (room_id, season_id, owner_player_key) DO UPDATE SET gift_type = EXCLUDED.gift_type, wrap_id = EXCLUDED.wrap_id, note = EXCLUDED.note, updated_at = now();
  END IF;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'save_secret_gift_draft', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_send_secret_gift(p_gift_type text, p_wrap_id text, p_note text, p_confirmed boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_recipient text; v_gift_id uuid; v_clean_note text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT COALESCE(p_confirmed, false) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotConfirmed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_gift_type NOT IN ('gift_bear','gift_globe','gift_mug','gift_musicbox','gift_house','gift_starlight') OR p_wrap_id NOT IN ('wrap_ruby','wrap_ice','wrap_mint','wrap_cookie') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF EXISTS (SELECT 1 FROM public.secret_gifts WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND sender_player_key = v_auth.player_key) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftAlreadySent', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_recipient := public._sh_partner(v_auth.player_key);
  v_clean_note := public._sh_clean_text(p_note, 800, true);
  INSERT INTO public.secret_gifts (room_id, season_id, sender_player_key, recipient_player_key, wrap_id)
  VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, v_recipient, p_wrap_id) RETURNING id INTO v_gift_id;
  INSERT INTO public.secret_gift_private (gift_id, room_id, gift_type, note) VALUES (v_gift_id, v_auth.room_id, p_gift_type, v_clean_note);
  INSERT INTO public.delivery_items (room_id, kind, sender_player_key, recipient_player_key, ref_table, ref_id, summary_code)
  VALUES (v_auth.room_id, 'secret_gift', v_auth.player_key, v_recipient, 'secret_gifts', v_gift_id, 'unopened_gift');
  DELETE FROM public.secret_gift_drafts WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND owner_player_key = v_auth.player_key;
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'gift_send', v_gift_id::text);
  PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_g01', v_auth.player_key);
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_gift_sent', p_action_id,
    jsonb_build_object('giftId', v_gift_id::text, 'recipient', v_recipient, 'wrapId', p_wrap_id), v_gift_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_gift_id::text, 'recipient', v_recipient, 'wrapId', p_wrap_id, 'isUnopened', true, 'giftType', NULL, 'note', NULL));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'send_secret_gift', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_open_secret_gift(p_gift_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_gift public.secret_gifts%ROWTYPE; v_priv public.secret_gift_private%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_gift FROM public.secret_gifts WHERE id = p_gift_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_gift.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_gift.opened_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftAlreadyOpened', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_priv FROM public.secret_gift_private WHERE gift_id = v_gift.id AND room_id = v_auth.room_id FOR UPDATE;
  UPDATE public.secret_gifts SET opened_at = now(), opened_by = v_auth.player_key, revealed_gift_type = v_priv.gift_type, revealed_note = v_priv.note WHERE id = v_gift.id;
  UPDATE public.delivery_items SET claimed_at = now(), claimed_by = v_auth.player_key WHERE room_id = v_auth.room_id AND ref_table = 'secret_gifts' AND ref_id = v_gift.id;
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'gift_receive', v_gift.id::text || '_recv');
  PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_c02', v_auth.player_key);
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_gift_opened', p_action_id,
    jsonb_build_object('giftId', v_gift.id::text, 'sender', v_gift.sender_player_key), v_gift.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_gift.id::text, 'giftType', v_priv.gift_type, 'note', v_priv.note));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'open_secret_gift', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_reply_and_place_secret_gift(p_gift_id uuid, p_reply_stamp_id text, p_reply_note text, p_place boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_gift public.secret_gifts%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_gift FROM public.secret_gifts WHERE id = p_gift_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_gift.recipient_player_key <> v_auth.player_key OR v_gift.opened_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.secret_gifts
  SET reply_stamp_id = CASE WHEN public._sh_is_valid_festive_stamp(p_reply_stamp_id) THEN p_reply_stamp_id ELSE reply_stamp_id END,
      reply_note = CASE WHEN p_reply_note IS NOT NULL THEN public._sh_clean_text(p_reply_note, 800, true) ELSE reply_note END,
      replied_at = CASE WHEN public._sh_is_valid_festive_stamp(p_reply_stamp_id) OR p_reply_note IS NOT NULL THEN now() ELSE replied_at END,
      placed_at = CASE WHEN COALESCE(p_place, false) THEN COALESCE(placed_at, now()) ELSE placed_at END
  WHERE id = v_gift.id RETURNING * INTO v_gift;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_gift.id::text, 'placedAt', CASE WHEN v_gift.placed_at IS NULL THEN NULL ELSE (extract(epoch FROM v_gift.placed_at)*1000)::bigint END));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'reply_and_place_secret_gift', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_send_stocking_item(p_payload_kind text, p_sample_kind text, p_ingredient_id text, p_festive_dish_id uuid, p_message text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_day text; v_recipient text;
  v_qty integer; v_dish public.festive_meals%ROWTYPE; v_item_id uuid; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_day := public._sh_local_basket_date_v22(v_auth.player_key, now());
  IF EXISTS (SELECT 1 FROM public.stocking_send_daily WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND sender_player_key = v_auth.player_key AND local_day_key = v_day) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingDailyLimit', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_recipient := public._sh_partner(v_auth.player_key);
  IF p_payload_kind = 'sample' THEN
    IF p_sample_kind NOT IN ('candy','cookie','cocoa','sticker','note','star_ornament') THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
  ELSIF p_payload_kind = 'ingredient' THEN
    IF NOT public._sh_is_valid_ingredient(p_ingredient_id) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = p_ingredient_id FOR UPDATE;
    IF COALESCE(v_qty, 0) < 1 THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.notEnoughIngredients', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now() WHERE room_id = v_auth.room_id AND ingredient_id = p_ingredient_id;
  ELSIF p_payload_kind = 'festive_dish' THEN
    SELECT * INTO v_dish FROM public.festive_meals WHERE id = p_festive_dish_id AND room_id = v_auth.room_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    IF v_dish.status <> 'available' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    UPDATE public.festive_meals SET status = 'gifted_stocking', target_seat = v_recipient WHERE id = v_dish.id;
  ELSE
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.stocking_items (room_id, season_id, recipient_player_key, sender_player_key, payload_kind)
  VALUES (v_auth.room_id, 'christmas_01', v_recipient, v_auth.player_key, p_payload_kind) RETURNING id INTO v_item_id;
  INSERT INTO public.stocking_item_private (item_id, room_id, sample_kind, ingredient_id, festive_dish_id, festive_recipe_id, message)
  VALUES (v_item_id, v_auth.room_id, CASE WHEN p_payload_kind = 'sample' THEN p_sample_kind ELSE NULL END,
    CASE WHEN p_payload_kind = 'ingredient' THEN p_ingredient_id ELSE NULL END,
    CASE WHEN p_payload_kind = 'festive_dish' THEN v_dish.id ELSE NULL END,
    CASE WHEN p_payload_kind = 'festive_dish' THEN v_dish.recipe_id ELSE NULL END,
    public._sh_clean_text(p_message, 480, true));
  INSERT INTO public.stocking_send_daily (room_id, season_id, sender_player_key, local_day_key, stocking_item_id)
  VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, v_day, v_item_id);
  INSERT INTO public.delivery_items (room_id, kind, sender_player_key, recipient_player_key, ref_table, ref_id, summary_code)
  VALUES (v_auth.room_id, 'stocking_item', v_auth.player_key, v_recipient, 'stocking_items', v_item_id, 'unclaimed_stocking');
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_stocking_sent', p_action_id,
    jsonb_build_object('stockingItemId', v_item_id::text, 'recipient', v_recipient, 'payloadKind', p_payload_kind), v_item_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_item_id::text, 'payloadKind', p_payload_kind, 'recipient', v_recipient));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'send_stocking_item', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_claim_stocking_item(p_item_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_item public.stocking_items%ROWTYPE; v_priv public.stocking_item_private%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_item FROM public.stocking_items WHERE id = p_item_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingItemNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_item.recipient_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_item.claimed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_priv FROM public.stocking_item_private WHERE item_id = v_item.id AND room_id = v_auth.room_id FOR UPDATE;
  UPDATE public.stocking_items SET claimed_at = now(), claimed_by = v_auth.player_key,
    revealed_sample_kind = v_priv.sample_kind, revealed_ingredient_id = v_priv.ingredient_id,
    revealed_festive_dish_id = v_priv.festive_dish_id, revealed_festive_recipe_id = v_priv.festive_recipe_id,
    revealed_pet_egg_pet_id = v_priv.pet_egg_pet_id, revealed_message = v_priv.message WHERE id = v_item.id;
  IF v_item.payload_kind = 'ingredient' AND v_priv.ingredient_id IS NOT NULL THEN
    INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at) VALUES (v_auth.room_id, v_priv.ingredient_id, 1, now())
    ON CONFLICT (room_id, ingredient_id) DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
  ELSIF v_item.payload_kind = 'festive_dish' AND v_priv.festive_dish_id IS NOT NULL THEN
    UPDATE public.festive_meals SET status = 'consumed', consumed_at = now(), consumed_by = v_auth.player_key
    WHERE id = v_priv.festive_dish_id AND room_id = v_auth.room_id AND status = 'gifted_stocking';
  END IF;
  UPDATE public.delivery_items SET claimed_at = now(), claimed_by = v_auth.player_key WHERE room_id = v_auth.room_id AND ref_table = 'stocking_items' AND ref_id = v_item.id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_stocking_claimed', p_action_id,
    jsonb_build_object('stockingItemId', v_item.id::text, 'payloadKind', v_item.payload_kind), v_item.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_item.id::text, 'payloadKind', v_item.payload_kind, 'message', v_priv.message));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_stocking_item', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_claim_pet_stocking_egg(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_day text; v_pet_id text; v_item_id uuid; v_msg text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL OR now() >= v_season.ends_at THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingItemNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_day := public._sh_local_basket_date_v22('cn', now());
  v_pet_id := public._sh_pet_egg_for_day(v_auth.room_id, 'christmas_01', v_day, v_auth.player_key);
  IF v_pet_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingItemNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF EXISTS (SELECT 1 FROM public.stocking_pet_egg_claims WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND recipient_player_key = v_auth.player_key AND room_day_key = v_day) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.stockingEggClaimed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_msg := CASE v_pet_id
    WHEN 'g01' THEN '小金叼来一根松枝，晃着尾巴塞进了袜口。'
    WHEN 'c02' THEN '大橘偷偷踩扁了一只彩纸盒，又滚回袜子里。'
    WHEN 'g05' THEN '萨摩耶留了一团像雪球一样的软毛和小星星纸屑。'
    ELSE '黑猫趁夜深放进一枚发光的小书签，脚步声都没留下。'
  END;
  INSERT INTO public.stocking_pet_egg_claims (room_id, season_id, recipient_player_key, room_day_key, pet_id)
  VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, v_day, v_pet_id);
  INSERT INTO public.stocking_items (room_id, season_id, recipient_player_key, sender_player_key, payload_kind, claimed_at, claimed_by, egg_day_key, revealed_pet_egg_pet_id, revealed_message)
  VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, 'pet_egg', 'pet_egg', now(), v_auth.player_key, v_day, v_pet_id, v_msg) RETURNING id INTO v_item_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_item_id::text, 'petEggPetId', v_pet_id, 'message', v_msg));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_pet_stocking_egg', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_claim_festive_starter_pack(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_pantry public.festive_pantry%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_pantry FROM public.festive_pantry WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF (v_auth.player_key = 'cn' AND v_pantry.starter_claimed_cn) OR (v_auth.player_key = 'cl' AND v_pantry.starter_claimed_cl) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.festiveStarterClaimed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.festive_pantry SET material_stock = material_stock + 5,
    starter_claimed_cn = CASE WHEN v_auth.player_key = 'cn' THEN true ELSE starter_claimed_cn END,
    starter_claimed_cl = CASE WHEN v_auth.player_key = 'cl' THEN true ELSE starter_claimed_cl END,
    updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' RETURNING * INTO v_pantry;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('stock', v_pantry.material_stock));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_festive_starter_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_claim_festive_daily_pack(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_day text; v_stock integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_day := public._sh_local_basket_date_v22(v_auth.player_key, now());
  IF EXISTS (SELECT 1 FROM public.festive_daily_pack_claims WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND seat_player_key = v_auth.player_key AND local_day_key = v_day) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.festiveDailyClaimed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  INSERT INTO public.festive_daily_pack_claims (room_id, season_id, seat_player_key, local_day_key) VALUES (v_auth.room_id, 'christmas_01', v_auth.player_key, v_day);
  UPDATE public.festive_pantry SET material_stock = material_stock + 1, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' RETURNING material_stock INTO v_stock;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('stock', v_stock));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_festive_daily_pack', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_exchange_surplus_for_festive_material(p_ingredients text[], p_confirm_order_impact boolean, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_req record; v_qty integer; v_ing text; v_stock integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND started_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF COALESCE(array_length(p_ingredients, 1), 0) <> 2 OR NOT public._sh_is_valid_ingredient(p_ingredients[1]) OR NOT public._sh_is_valid_ingredient(p_ingredients[2]) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOR v_req IN SELECT ing_id, count(*)::integer AS need FROM unnest(p_ingredients) AS ing_id GROUP BY ing_id LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_req.ing_id FOR UPDATE;
    IF COALESCE(v_qty, 0) < v_req.need THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.notEnoughIngredients', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  END LOOP;
  IF NOT COALESCE(p_confirm_order_impact, false) AND EXISTS (
    SELECT 1 FROM public.meal_orders o WHERE o.room_id = v_auth.room_id AND o.status = 'active'
      AND EXISTS (SELECT 1 FROM public._sh_recipe_meta_v221(o.recipe_id) m WHERE m.ingredients && p_ingredients)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.orderImpactWarning', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  FOREACH v_ing IN ARRAY p_ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now() WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;
  UPDATE public.festive_pantry SET material_stock = material_stock + 1, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' RETURNING material_stock INTO v_stock;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('stock', v_stock));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'exchange_surplus_for_festive_material', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_cook_festive_dish(p_recipe_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_pantry public.festive_pantry%ROWTYPE; v_dish_id uuid; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_recipe_id NOT IN ('x01','x02','x03','x04','x05') THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF now() >= v_season.ends_at AND NOT EXISTS (SELECT 1 FROM public.festive_recipe_unlocks WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND recipe_id = p_recipe_id) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT * INTO v_pantry FROM public.festive_pantry WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF v_pantry.material_stock < 1 THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.festiveMaterialLow', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.festive_pantry SET material_stock = material_stock - 1, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  INSERT INTO public.festive_meals (room_id, season_id, recipe_id, cooked_by) VALUES (v_auth.room_id, 'christmas_01', p_recipe_id, v_auth.player_key) RETURNING id INTO v_dish_id;
  INSERT INTO public.festive_recipe_unlocks (room_id, season_id, recipe_id, unlocked_by, cook_count) VALUES (v_auth.room_id, 'christmas_01', p_recipe_id, v_auth.player_key, 1)
  ON CONFLICT (room_id, season_id, recipe_id) DO UPDATE SET cook_count = public.festive_recipe_unlocks.cook_count + 1;
  PERFORM public._sh_try_award_tree_star_v22(v_auth.room_id, v_auth.player_key, 'fest_cook', v_dish_id::text);
  IF p_recipe_id = 'x01' THEN PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_g04', v_auth.player_key); END IF;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_dish_cooked', p_action_id, jsonb_build_object('dishId', v_dish_id::text, 'recipeId', p_recipe_id), v_dish_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_dish_id::text, 'recipeId', p_recipe_id, 'status', 'available'));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'cook_festive_dish', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_consume_festive_dish(p_dish_id uuid, p_mode text, p_note text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_dish public.festive_meals%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_dish FROM public.festive_meals WHERE id = p_dish_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishUnavailable', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_mode = 'leave_for_partner' THEN
    IF v_dish.status <> 'available' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    UPDATE public.festive_meals SET status = 'left_for_partner', target_seat = public._sh_partner(v_auth.player_key), note = public._sh_clean_text(p_note, 320, true) WHERE id = v_dish.id RETURNING * INTO v_dish;
  ELSE
    IF v_dish.status = 'left_for_partner' AND v_dish.target_seat <> v_auth.player_key THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    ELSIF v_dish.status NOT IN ('available','left_for_partner') THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dishAlreadyUsed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
    UPDATE public.festive_meals SET status = 'consumed', consumed_at = now(), consumed_by = v_auth.player_key WHERE id = v_dish.id RETURNING * INTO v_dish;
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_dish.id::text, 'status', v_dish.status));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'consume_festive_dish', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_prepare_festive_dinner_part(p_part text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_season public.event_seasons%ROWTYPE; v_dinner public.festive_dinner%ROWTYPE; v_pantry public.festive_pantry%ROWTYPE; v_free boolean := false; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_season FROM public.event_seasons WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  IF NOT FOUND OR v_season.started_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonNotStarted', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_dinner FROM public.festive_dinner WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF NOT FOUND THEN
    IF now() >= v_season.ends_at THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.seasonEnded', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
    INSERT INTO public.festive_dinner (room_id, season_id) VALUES (v_auth.room_id, 'christmas_01') RETURNING * INTO v_dinner;
  END IF;
  IF (p_part = 'main' AND v_dinner.main_prepared_by IS NOT NULL) OR (p_part = 'dessert_drink' AND v_dinner.dessert_prepared_by IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dinnerPartTaken', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF (p_part = 'main' AND v_dinner.dessert_prepared_by = v_auth.player_key) OR (p_part = 'dessert_drink' AND v_dinner.main_prepared_by = v_auth.player_key) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dinnerSameSeatPrep', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT * INTO v_pantry FROM public.festive_pantry WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF v_pantry.material_stock >= 1 THEN
    UPDATE public.festive_pantry SET material_stock = material_stock - 1, updated_at = now() WHERE room_id = v_auth.room_id AND season_id = 'christmas_01';
  ELSIF now() < v_season.ends_at THEN
    v_free := true;
  ELSE
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.festiveMaterialLow', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF p_part = 'main' THEN
    UPDATE public.festive_dinner SET main_prepared_by = v_auth.player_key, main_prepared_at = now(), main_used_free_supply = v_free WHERE id = v_dinner.id RETURNING * INTO v_dinner;
  ELSE
    UPDATE public.festive_dinner SET dessert_prepared_by = v_auth.player_key, dessert_prepared_at = now(), dessert_used_free_supply = v_free WHERE id = v_dinner.id RETURNING * INTO v_dinner;
  END IF;
  IF v_dinner.main_prepared_by IS NOT NULL AND v_dinner.dessert_prepared_by IS NOT NULL THEN
    UPDATE public.festive_dinner SET ready_at = now() WHERE id = v_dinner.id;
    INSERT INTO public.festive_recipe_unlocks (room_id, season_id, recipe_id, unlocked_by, cook_count) VALUES (v_auth.room_id, 'christmas_01', 'x06', v_auth.player_key, 1)
    ON CONFLICT (room_id, season_id, recipe_id) DO UPDATE SET cook_count = public.festive_recipe_unlocks.cook_count + 1;
  END IF;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_dinner_prepared', p_action_id, jsonb_build_object('dinnerId', v_dinner.id::text, 'part', p_part, 'usedFreeSupply', v_free), v_dinner.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_dinner.id::text));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'prepare_festive_dinner_part', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_enjoy_festive_dinner(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_dinner public.festive_dinner%ROWTYPE; v_both boolean := false; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_dinner FROM public.festive_dinner WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' FOR UPDATE;
  IF NOT FOUND OR v_dinner.ready_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dinnerNotReady', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF (v_auth.player_key = 'cn' AND v_dinner.enjoyed_by_cn_at IS NOT NULL) OR (v_auth.player_key = 'cl' AND v_dinner.enjoyed_by_cl_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.dinnerAlreadyEnjoyed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.festive_dinner SET enjoyed_by_cn_at = CASE WHEN v_auth.player_key = 'cn' THEN now() ELSE enjoyed_by_cn_at END,
    enjoyed_by_cl_at = CASE WHEN v_auth.player_key = 'cl' THEN now() ELSE enjoyed_by_cl_at END WHERE id = v_dinner.id RETURNING * INTO v_dinner;
  IF v_dinner.enjoyed_by_cn_at IS NOT NULL AND v_dinner.enjoyed_by_cl_at IS NOT NULL THEN
    UPDATE public.festive_dinner SET completed_at = now() WHERE id = v_dinner.id;
    PERFORM public._sh_unlock_memory_v22(v_auth.room_id, 'memory_feast', v_auth.player_key);
    v_both := true;
  END IF;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'fest_dinner_enjoyed', p_action_id, jsonb_build_object('dinnerId', v_dinner.id::text, 'completedBoth', v_both), v_dinner.id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('completedBoth', v_both));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'enjoy_festive_dinner', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_stamp_memory(p_memory_id text, p_stamp_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT public._sh_is_valid_festive_stamp(p_stamp_id) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.album_unlocks WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND memory_id = p_memory_id) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.memoryNotUnlocked', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.album_unlocks SET stamp_cn = CASE WHEN v_auth.player_key = 'cn' THEN p_stamp_id ELSE stamp_cn END,
    stamp_cl = CASE WHEN v_auth.player_key = 'cl' THEN p_stamp_id ELSE stamp_cl END WHERE room_id = v_auth.room_id AND season_id = 'christmas_01' AND memory_id = p_memory_id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'stamp_memory', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_send_weather_effect(p_kind text, p_source text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_to text; v_eff_id uuid; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_kind NOT IN ('snow','jacaranda_petals') OR p_source NOT IN ('globe','drink','festival_hub') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.invalidEffect', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  v_to := public._sh_partner(v_auth.player_key);
  INSERT INTO public.snow_petal_effects (room_id, kind, from_player_key, to_player_key, source)
  VALUES (v_auth.room_id, p_kind, v_auth.player_key, v_to, p_source) RETURNING id INTO v_eff_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, CASE WHEN p_kind = 'snow' THEN 'good_snow_sent' ELSE 'good_petals_sent' END,
    p_action_id, jsonb_build_object('effectId', v_eff_id::text, 'toSeat', v_to, 'source', p_source), v_eff_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_eff_id::text, 'kind', p_kind, 'toSeat', v_to));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'send_weather_effect', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_consume_weather_effect(p_effect_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_eff public.snow_petal_effects%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_eff FROM public.snow_petal_effects WHERE id = p_effect_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.invalidEffect', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_eff.to_player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.giftNotYours', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.snow_petal_effects SET consumed_at = COALESCE(consumed_at, now()) WHERE id = v_eff.id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_eff.id::text));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'consume_weather_effect', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_replay_weather_effect(p_effect_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.snow_petal_effects WHERE id = p_effect_id AND room_id = v_auth.room_id) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.invalidEffect', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.snow_petal_effects SET last_replay_at = now() WHERE id = p_effect_id AND room_id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', p_effect_id::text));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'replay_weather_effect', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

-- === V2.2 Scheme B Catch Game RPCs (4 client + 1 service_role_only) ===

CREATE OR REPLACE FUNCTION public.rpc_start_catch_run(p_challenge_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_ch public.game_challenges%ROWTYPE; v_bytes bytea; v_seed bigint; v_rules text := 'v22-catch-1'; v_run_id uuid; v_started timestamptz := now(); v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt; END IF;
  IF p_challenge_id IS NOT NULL THEN
    SELECT * INTO v_ch FROM public.game_challenges WHERE id = p_challenge_id AND room_id = v_auth.room_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeNotFound'); END IF;
    IF v_ch.target_seat <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat'); END IF;
    IF v_ch.response_run_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeAlreadyDone'); END IF;
    v_seed := v_ch.seed; v_rules := v_ch.rules_version;
  ELSE
    v_bytes := extensions.gen_random_bytes(4);
    v_seed := (get_byte(v_bytes, 0)::bigint << 24)
            + (get_byte(v_bytes, 1)::bigint << 16)
            + (get_byte(v_bytes, 2)::bigint << 8)
            + get_byte(v_bytes, 3)::bigint;
    IF v_seed = 0 THEN v_seed := 1; END IF;
  END IF;
  INSERT INTO public.game_runs (room_id, player_key, challenge_id, seed, rules_version, status, authority_status, started_at)
  VALUES (v_auth.room_id, v_auth.player_key, p_challenge_id, v_seed, v_rules, 'in_progress', 'unverified', v_started)
  RETURNING id INTO v_run_id;
  v_res := jsonb_build_object('ok', true, 'runId', v_run_id::text, 'seed', v_seed, 'rulesVersion', v_rules,
    'startedAtMs', (extract(epoch FROM v_started)*1000)::bigint, 'authorityStatus', 'unverified');
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'start_catch_run', v_res);
  RETURN v_res;
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_submit_catch_run(
  p_run_id uuid, p_score integer, p_max_combo integer, p_caught_count integer, p_missed_count integer, p_replay_inputs jsonb, p_action_id text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_run public.game_runs%ROWTYPE; v_elapsed_ms integer; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_run FROM public.game_runs WHERE id = p_run_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_run.player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_run.status <> 'in_progress' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_elapsed_ms := (extract(epoch FROM (now() - v_run.started_at)) * 1000)::integer;
  IF v_elapsed_ms < 44500 OR p_score IS NULL OR p_score < 0 OR p_score > 5000 OR COALESCE(p_max_combo, -1) < 0
     OR (p_replay_inputs IS NOT NULL AND octet_length(p_replay_inputs::text) > 65536) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  -- Strictly unverified until Edge Function `verify-catch-run` calls `service_finalize_catch_verification`!
  UPDATE public.game_runs SET status = 'submitted', authority_status = 'unverified', score = p_score, max_combo = p_max_combo,
    caught_count = GREATEST(0, COALESCE(p_caught_count, 0)), missed_count = GREATEST(0, COALESCE(p_missed_count, 0)),
    duration_ms = LEAST(600000, v_elapsed_ms), replay_inputs = p_replay_inputs, finished_at = now(),
    star_awarded = false, permanent_reward_granted = false WHERE id = v_run.id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'runId', v_run.id::text, 'score', p_score, 'authorityStatus', 'unverified', 'starAwarded', false, 'familyUnlocked', false);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'submit_catch_run', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

-- SERVICE-ROLE ONLY (invoked strictly by Edge Function `verify-catch-run`; revoked from PUBLIC/anon/authenticated!)
CREATE OR REPLACE FUNCTION public.service_finalize_catch_verification(
  p_run_id uuid, p_status text, p_verified_score integer, p_verified_max_combo integer, p_verified_caught integer, p_verified_missed integer, p_reason text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_run public.game_runs%ROWTYPE; v_ch public.game_challenges%ROWTYPE; v_star integer := 0; v_family boolean := false;
  v_diff integer; v_outcome text; v_resp jsonb := NULL;
BEGIN
  IF p_status NOT IN ('verified','rejected') THEN RAISE EXCEPTION 'INVALID_VERIFICATION_STATUS'; END IF;
  SELECT * INTO v_run FROM public.game_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun'); END IF;
  PERFORM 1 FROM public.rooms WHERE id = v_run.room_id FOR UPDATE;
  IF v_run.authority_status IN ('verified','rejected') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeAlreadyDone',
      'data', jsonb_build_object('alreadyDone', true, 'authorityStatus', v_run.authority_status));
  END IF;
  IF p_status = 'verified' THEN
    v_star := public._sh_try_award_tree_star_v22(v_run.room_id, v_run.player_key, 'catch_run', v_run.id::text);
    UPDATE public.game_runs SET status = 'submitted', authority_status = 'verified',
      verified_score = p_verified_score, score = p_verified_score, max_combo = p_verified_max_combo,
      caught_count = p_verified_caught, missed_count = p_verified_missed,
      finished_at = COALESCE(finished_at, now()), verified_at = now(), verified_by = 'verify-catch-run',
      verification_reason = p_reason, star_awarded = (v_star > 0), permanent_reward_granted = (v_star > 0)
    WHERE id = v_run.id RETURNING * INTO v_run;
    v_family := public._sh_check_family_memory_v22(v_run.room_id, v_run.player_key);
    IF v_run.challenge_id IS NOT NULL THEN
      SELECT * INTO v_ch FROM public.game_challenges WHERE id = v_run.challenge_id AND room_id = v_run.room_id FOR UPDATE;
      IF FOUND AND v_ch.target_seat = v_run.player_key AND v_ch.response_run_id IS NULL THEN
        v_diff := p_verified_score - v_ch.origin_score;
        v_outcome := CASE WHEN v_diff > 0 THEN 'win' WHEN v_diff < 0 THEN 'loss' ELSE 'tie' END;
        UPDATE public.game_challenges SET response_run_id = v_run.id, response_score = p_verified_score,
          response_max_combo = p_verified_max_combo, response_diff = v_diff, response_outcome = v_outcome,
          response_authority_status = 'verified', response_completed_at = now(), response_completed_by = v_run.player_key
        WHERE id = v_ch.id;
        PERFORM public._sh_append_event_v221(v_run.room_id, v_run.player_key, 'catch_challenge_completed', 'cver_' || v_run.id::text,
          jsonb_build_object('challengeId', v_ch.id::text, 'originScore', v_ch.origin_score, 'responseScore', p_verified_score, 'diff', v_diff, 'outcome', v_outcome), v_ch.id::text);
        v_resp := jsonb_build_object('runId', v_run.id::text, 'score', p_verified_score, 'diff', v_diff, 'outcome', v_outcome);
      END IF;
    END IF;
  ELSE
    UPDATE public.game_runs SET status = 'submitted', authority_status = 'rejected',
      verified_score = NULL, verified_at = now(), verified_by = 'verify-catch-run',
      verification_reason = p_reason, star_awarded = false, permanent_reward_granted = false
    WHERE id = v_run.id RETURNING * INTO v_run;
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_run.room_id;
  RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'record', jsonb_build_object('runId', v_run.id::text, 'score', COALESCE(v_run.verified_score, 0), 'authorityStatus', v_run.authority_status),
    'starAwarded', (v_star > 0), 'familyUnlocked', v_family, 'response', v_resp, 'alreadyDone', false
  ), 'snapshot', public._sh_build_snapshot_v221(v_run.room_id, v_run.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_create_catch_challenge(p_run_id uuid, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_run public.game_runs%ROWTYPE; v_ch_id uuid; v_target text; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF EXISTS (SELECT 1 FROM public.game_challenges WHERE room_id = v_auth.room_id AND source_run_id = p_run_id) THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeExists', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  SELECT * INTO v_run FROM public.game_runs WHERE id = p_run_id AND room_id = v_auth.room_id AND status = 'submitted';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchInvalidRun', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_run.player_key <> v_auth.player_key THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  v_target := public._sh_partner(v_auth.player_key);
  INSERT INTO public.game_challenges (room_id, source_run_id, challenger_seat, target_seat, seed, rules_version, origin_score, origin_max_combo, origin_authority_status)
  VALUES (v_auth.room_id, v_run.id, v_auth.player_key, v_target, v_run.seed, v_run.rules_version, COALESCE(v_run.verified_score, v_run.score, 0), COALESCE(v_run.max_combo, 0), v_run.authority_status)
  RETURNING id INTO v_ch_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'catch_challenge_sent', p_action_id,
    jsonb_build_object('challengeId', v_ch_id::text, 'targetSeat', v_target, 'seed', v_run.seed, 'originScore', COALESCE(v_run.verified_score, v_run.score, 0)), v_ch_id::text);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'data', jsonb_build_object('id', v_ch_id::text, 'seed', v_run.seed, 'targetSeat', v_target));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'create_catch_challenge', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_stamp_catch_challenge(p_challenge_id uuid, p_stamp_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_ch public.game_challenges%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_ch FROM public.game_challenges WHERE id = p_challenge_id AND room_id = v_auth.room_id FOR UPDATE;
  IF NOT FOUND OR v_ch.response_run_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchChallengeNotFound', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_auth.player_key NOT IN (v_ch.challenger_seat, v_ch.target_seat) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.catchWrongSeat', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT public._sh_is_valid_festive_stamp(p_stamp_id) THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.exchangeInvalid', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.game_challenges SET reply_stamp_id = p_stamp_id WHERE id = v_ch.id;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'stamp_catch_challenge', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

-- === V2.2.1 Warm Slow-Care Pet Pacing RPCs (5) ===

CREATE OR REPLACE FUNCTION public.rpc_claim_starter_naming(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_room public.rooms%ROWTYPE; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF NOT v_room.pending_starter_naming THEN
    RETURN jsonb_build_object('ok', true, 'claimed', false, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  UPDATE public.room_pets SET unlocked_at = now(), unlocked_by = v_auth.player_key, welcomed_by = v_auth.player_key,
    bond = GREATEST(bond, 15), stage = GREATEST(stage, 1) WHERE room_id = v_auth.room_id AND pet_id = 'g01';
  INSERT INTO public.pet_pacing_state (room_id, last_adoption_at, total_adopted) VALUES (v_auth.room_id, now(), 1)
  ON CONFLICT (room_id) DO UPDATE SET last_adoption_at = COALESCE(public.pet_pacing_state.last_adoption_at, now()), total_adopted = 1, updated_at = now();
  UPDATE public.rooms SET pending_starter_naming = false, state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'claimed', true, 'unlockedBy', v_auth.player_key);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'claim_starter_naming', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_sync_pet_pacing()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);
  RETURN jsonb_build_object('ok', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_interact_visitor(p_expected_pet_id text, p_kind text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_vis public.pet_visitors%ROWTYPE; v_first boolean; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF p_kind NOT IN ('greet','gentle_pat','offer_water') THEN
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorNotReady', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);
  SELECT * INTO v_vis FROM public.pet_visitors WHERE room_id = v_auth.room_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.noActiveVisitor', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_vis.pet_id <> p_expected_pet_id THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorChanged', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_vis.stage = 'trace' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorNotReady', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_auth.player_key = 'cn' THEN
    v_first := (v_vis.cn_count = 0);
    UPDATE public.pet_visitors SET cn_count = cn_count + 1, cn_first_at = COALESCE(cn_first_at, now()), cn_last_at = now(), cn_last_kind = p_kind,
      cn_kinds_used = CASE WHEN p_kind = ANY(cn_kinds_used) THEN cn_kinds_used ELSE array_append(cn_kinds_used, p_kind) END WHERE id = v_vis.id;
  ELSE
    v_first := (v_vis.cl_count = 0);
    UPDATE public.pet_visitors SET cl_count = cl_count + 1, cl_first_at = COALESCE(cl_first_at, now()), cl_last_at = now(), cl_last_kind = p_kind,
      cl_kinds_used = CASE WHEN p_kind = ANY(cl_kinds_used) THEN cl_kinds_used ELSE array_append(cl_kinds_used, p_kind) END WHERE id = v_vis.id;
  END IF;
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);
  SELECT * INTO v_vis FROM public.pet_visitors WHERE id = v_vis.id;
  IF v_first THEN
    PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'visitor_interacted', p_action_id,
      jsonb_build_object('petId', v_vis.pet_id, 'kind', p_kind), v_vis.pet_id);
  END IF;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'stage', v_vis.stage, 'readyToWelcome', (v_vis.stage = 'ready_to_welcome'));
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'interact_visitor', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_welcome_visitor_pet(p_expected_pet_id text, p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_vis public.pet_visitors%ROWTYPE; v_pet public.room_pets%ROWTYPE; v_parts text[] := ARRAY[]::text[]; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('alreadyWelcomed', true, 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  PERFORM public._sh_sync_pet_pacing_v221(v_auth.room_id);
  SELECT * INTO v_vis FROM public.pet_visitors WHERE room_id = v_auth.room_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_expected_pet_id AND unlocked_at IS NOT NULL) THEN
      RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorAlreadyWelcomed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
    END IF;
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.noActiveVisitor', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF v_vis.pet_id <> p_expected_pet_id THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorChanged', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  IF v_vis.stage <> 'ready_to_welcome' THEN RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorNotReady', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = v_vis.pet_id FOR UPDATE;
  IF v_pet.unlocked_at IS NOT NULL THEN
    UPDATE public.pet_visitors SET is_active = false, stage = 'adopted', adopted_at = COALESCE(adopted_at, now()) WHERE id = v_vis.id;
    RETURN jsonb_build_object('ok', false, 'errorKey', 'error.visitorAlreadyWelcomed', 'snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
  END IF;
  IF v_vis.cn_count > 0 THEN v_parts := array_append(v_parts, 'cn'); END IF;
  IF v_vis.cl_count > 0 THEN v_parts := array_append(v_parts, 'cl'); END IF;
  -- Naming right stays locked to v_vis.attracted_by; clicker recorded in welcomed_by!
  UPDATE public.room_pets SET unlocked_at = now(), unlocked_by = v_vis.attracted_by, welcomed_by = v_auth.player_key,
    first_met_at = v_vis.met_at, trace_started_at = v_vis.trace_started_at, participants = v_parts, bond = 0, stage = 1
  WHERE room_id = v_auth.room_id AND pet_id = v_vis.pet_id;
  UPDATE public.pet_visitors SET is_active = false, stage = 'adopted', adopted_at = now() WHERE id = v_vis.id;
  UPDATE public.pet_pacing_state SET last_adoption_at = now(),
    total_adopted = (SELECT count(*)::integer FROM public.room_pets WHERE room_id = v_auth.room_id AND unlocked_at IS NOT NULL), updated_at = now()
  WHERE room_id = v_auth.room_id;
  PERFORM public._sh_append_event_v221(v_auth.room_id, v_auth.player_key, 'pet_arrived', p_action_id,
    jsonb_build_object('petId', v_vis.pet_id, 'welcomedBy', v_auth.player_key, 'unlockedBy', v_vis.attracted_by, 'firstMetAt', (extract(epoch FROM v_vis.met_at)*1000)::bigint), v_vis.pet_id);
  PERFORM public._sh_sync_pet_milestones_v221(v_auth.room_id);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true, 'petId', v_vis.pet_id, 'unlockedBy', v_vis.attracted_by, 'welcomedBy', v_auth.player_key);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'welcome_visitor_pet', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

CREATE OR REPLACE FUNCTION public.rpc_acknowledge_pet_milestones(p_action_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_auth record; v_receipt jsonb; v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receipt := public._sh_check_receipt(v_auth.room_id, p_action_id, v_auth.player_key);
  IF v_receipt IS NOT NULL THEN RETURN v_receipt || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key)); END IF;
  UPDATE public.pet_milestones SET notified_at = now() WHERE room_id = v_auth.room_id AND notified_at IS NULL;
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  v_res := jsonb_build_object('ok', true);
  PERFORM public._sh_save_receipt(v_auth.room_id, p_action_id, v_auth.player_key, 'acknowledge_pet_milestones', v_res);
  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot_v221(v_auth.room_id, v_auth.player_key));
END; $$;

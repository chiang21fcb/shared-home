-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Migration 0002: Server-Authoritative RPCs
-- ============================================================================
-- All game mutations execute atomically inside PostgreSQL transactions with:
--   1. Active non-revoked member_devices auth.uid() verification
--   2. Row-level room locking (FOR UPDATE) preventing concurrent race conditions
--   3. Authoritative server wall-clock now() + native IANA timezones (Asia/Shanghai, America/Santiago)
--   4. Strict action_receipts idempotency
--   5. Explicit SET search_path = public, extensions, pg_temp on every SECURITY DEFINER function

-- ----------------------------------------------------------------------------
-- Internal Helpers (Revoked from PUBLIC, anon, authenticated)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._sh_hash_token(p_token text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions, pg_temp
AS $$
  SELECT encode(extensions.digest(convert_to(trim(p_token), 'UTF8'), 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public._sh_partner(p_actor text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_actor = 'cn' THEN 'cl' ELSE 'cn' END;
$$;

CREATE OR REPLACE FUNCTION public._sh_local_basket_date(p_player_key text, p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_tz text := CASE WHEN p_player_key = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_local timestamp := timezone(v_tz, p_ts);
BEGIN
  IF extract(hour FROM v_local) >= 6 THEN
    RETURN to_char(v_local, 'YYYY-MM-DD');
  ELSE
    RETURN to_char(timezone(v_tz, p_ts - interval '7 hours'), 'YYYY-MM-DD');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_local_season(p_player_key text, p_ts timestamptz)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_tz text := CASE WHEN p_player_key = 'cn' THEN 'Asia/Shanghai' ELSE 'America/Santiago' END;
  v_m integer := extract(month FROM timezone(v_tz, p_ts))::int;
BEGIN
  IF p_player_key = 'cn' THEN
    IF v_m IN (12, 1, 2) THEN RETURN 'winter';
    ELSIF v_m BETWEEN 3 AND 5 THEN RETURN 'spring';
    ELSIF v_m BETWEEN 6 AND 8 THEN RETURN 'summer';
    ELSE RETURN 'autumn';
    END IF;
  ELSE
    IF v_m IN (12, 1, 2) THEN RETURN 'summer';
    ELSIF v_m BETWEEN 3 AND 5 THEN RETURN 'autumn';
    ELSIF v_m BETWEEN 6 AND 8 THEN RETURN 'winter';
    ELSE RETURN 'spring';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_recipe_meta(p_recipe_id text)
RETURNS TABLE(is_relay boolean, category text, ingredients text[])
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT * FROM (VALUES
    ('d01', false, 'daily',  ARRAY['ing_cn_shrimp']),
    ('d02', false, 'daily',  ARRAY['ing_cn_veggie','ing_cn_ribs']),
    ('d03', false, 'daily',  ARRAY['ing_cn_tofu','ing_cn_veggie']),
    ('d04', false, 'daily',  ARRAY['ing_cn_matcha','ing_cn_redbean']),
    ('d05', false, 'daily',  ARRAY['ing_cl_avocado']),
    ('d06', false, 'daily',  ARRAY['ing_cl_salmon','ing_cl_tomato']),
    ('d07', false, 'daily',  ARRAY['ing_cl_cheese','ing_cl_corn']),
    ('d08', false, 'daily',  ARRAY['ing_cl_avocado','ing_cl_tomato']),
    ('d09', false, 'fusion', ARRAY['ing_cn_matcha','ing_cl_salmon','ing_cl_avocado']),
    ('d10', false, 'fusion', ARRAY['ing_cn_shrimp','ing_cl_avocado']),
    ('d11', false, 'fusion', ARRAY['ing_cn_veggie','ing_cl_tomato']),
    ('d12', false, 'fusion', ARRAY['ing_cn_veggie','ing_cl_corn','ing_cl_cheese']),
    ('d13', false, 'fusion', ARRAY['ing_cl_salmon','ing_cl_tomato','ing_rare_mushroom']),
    ('d14', false, 'fusion', ARRAY['ing_cl_salmon','ing_rare_herb','ing_rare_honey']),
    ('d15', false, 'fusion', ARRAY['ing_cn_matcha','ing_cl_cheese']),
    ('d16', false, 'fusion', ARRAY['ing_cn_matcha','ing_cn_redbean','ing_cl_berry']),
    ('d17', true,  'relay',  ARRAY['ing_cn_ribs','ing_cl_corn','ing_cl_tomato']),
    ('d18', true,  'relay',  ARRAY['ing_cl_corn','ing_cl_cheese','ing_cn_ribs']),
    ('d19', true,  'relay',  ARRAY['ing_cn_shrimp','ing_cn_tofu','ing_cl_salmon','ing_rare_driedfish']),
    ('d20', true,  'relay',  ARRAY['ing_cn_matcha','ing_cl_berry','ing_rare_honey'])
  ) AS t(rid, rel, cat, ings)
  WHERE t.rid = p_recipe_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_pet_keepsake_meta(p_pet_id text)
RETURNS TABLE(asset_id text, shelf_slot integer, title jsonb, story jsonb)
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT * FROM (VALUES
    ('c01','trinket_fish_cookie',4,  '{"zh-CN":"抹茶糖霜小鱼饼","es-CL":"Galletita de pez con matcha"}'::jsonb, '{"zh-CN":"暹罗猫在暖灯下替你藏好的酥脆抹茶小鱼干。","es-CL":"Guardada por el Gato Siamés junto a la lámpara tibia."}'::jsonb),
    ('c02','trinket_fish_cookie',5,  '{"zh-CN":"圆滚滚双倍鱼饼","es-CL":"Galletita doble de pescadito"}'::jsonb, '{"zh-CN":"大橘猫难得忍住没吃完，专程留了一块完整的小鱼饼。","es-CL":"El Gato Naranja resistió la tentación y te dejó una entera."}'::jsonb),
    ('c03','trinket_fish_cookie',6,  '{"zh-CN":"冰箱贴小鱼饼干","es-CL":"Galletita de pez del refri"}'::jsonb, '{"zh-CN":"奶牛猫巡逻冰箱后郑重颁发的「今日满仓勋章」。","es-CL":"Medalla oficial del Gato Vaquita tras vigilar el refrigerador."}'::jsonb),
    ('c04','trinket_marble',7,       '{"zh-CN":"暖阳折射玻璃珠","es-CL":"Canica de sol de ventana"}'::jsonb, '{"zh-CN":"三花猫在窗台晒太阳时滚过来的琥珀色小玻璃珠。","es-CL":"Una bolita tibia que la Gata Calicó encontró en el alféizar."}'::jsonb),
    ('c05','trinket_marble',8,       '{"zh-CN":"午夜星尘弹珠","es-CL":"Canica de estrellas nocturnas"}'::jsonb, '{"zh-CN":"黑猫在深夜守护留饭时悄悄放在餐桌旁的小宇宙。","es-CL":"Un pequeño universo que el Gato Negro dejó junto a tu cena."}'::jsonb),
    ('c06','trinket_fish_cookie',9,  '{"zh-CN":"慢炖锅黄油鱼饼","es-CL":"Galletita tibia de olla lenta"}'::jsonb, '{"zh-CN":"英短蓝猫伴着慢炖锅咕嘟声送来的温柔慢热回礼。","es-CL":"Un detalle lento y cariñoso del Gato Británico Azul."}'::jsonb),
    ('g01','trinket_pinecone',10,    '{"zh-CN":"玄关守门小松果","es-CL":"Piña guardiana de la entrada"}'::jsonb, '{"zh-CN":"大黄狗每天在门口等你们轮流推门回家时叼来的暖松果。","es-CL":"Traída con cariño por tu Perrito Dorado al esperarte en la puerta."}'::jsonb),
    ('g02','trinket_pinecone',11,    '{"zh-CN":"沙发底藏宝松果","es-CL":"Piña tesoro del sofá"}'::jsonb, '{"zh-CN":"德国腊肠犬摇着小短腿从沙发边捧出的秘密松果。","es-CL":"El tesoro escondido que el Perro Salchicha compartió contigo."}'::jsonb),
    ('g03','trinket_pinecone',12,    '{"zh-CN":"秋日烤栗香松果","es-CL":"Piña aromática de cocina"}'::jsonb, '{"zh-CN":"赤柴犬认证「跨半球大厨」后颁发的诚意小松果。","es-CL":"Un premio solemne del Shiba Inu por tantas comidas ricas."}'::jsonb),
    ('g04','trinket_marble',13,      '{"zh-CN":"霞光双色玻璃珠","es-CL":"Canica de atardecer compartido"}'::jsonb, '{"zh-CN":"柯基在沪圣霞光交汇时刻滚到你脚边的橘紫小弹珠。","es-CL":"Rodó hasta tus pies durante el encuentro del atardecer."}'::jsonb),
    ('g05','trinket_marble',14,      '{"zh-CN":"雪白云朵小地球","es-CL":"Bolita nube de Samoyedo"}'::jsonb, '{"zh-CN":"萨摩耶在暖锅旁笑眯眯送出的清澈地球小弹珠。","es-CL":"Una bolita luminosa regalada con la sonrisa del Samoyedo."}'::jsonb),
    ('g06','trinket_pinecone',15,    '{"zh-CN":"小管家巡逻松果","es-CL":"Piña de guardián del hogar"}'::jsonb, '{"zh-CN":"边境牧羊犬在见证互救与接力后亲手交托的信赖信物。","es-CL":"Símbolo de confianza del Border Collie tras cuidar juntos la casa."}'::jsonb)
  ) AS t(pid, aid, slot, tt, st)
  WHERE t.pid = p_pet_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_resolve_actor()
RETURNS TABLE(room_id uuid, member_id uuid, player_key text, device_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  RETURN QUERY
  SELECT md.room_id, md.room_member_id, md.player_key, md.id
  FROM public.member_devices md
  WHERE md.auth_user_id = v_uid
    AND md.revoked_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DEVICE_NOT_BOUND_OR_REVOKED';
  END IF;

  UPDATE public.member_devices
  SET last_seen_at = now()
  WHERE auth_user_id = v_uid AND revoked_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_append_event(
  p_room_id uuid,
  p_actor text,
  p_event_type text,
  p_action_id text,
  p_event_data jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.room_events (room_id, actor_player_key, event_type, event_data, action_id)
  VALUES (p_room_id, p_actor, p_event_type, COALESCE(p_event_data, '{}'::jsonb), p_action_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_grant_milestone(
  p_room_id uuid,
  p_milestone_id text,
  p_actor text,
  p_action_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asset text;
  v_slot integer;
  v_title jsonb;
  v_story jsonb;
  v_inserted integer;
BEGIN
  IF p_milestone_id = 'first_relay' THEN
    v_asset := 'trinket_mini_pot'; v_slot := 0;
    v_title := '{"zh-CN":"迷你珐琅小砂锅","es-CL":"Ollita esmaltada en miniatura"}'::jsonb;
    v_story := '{"zh-CN":"纪念你们第一次跨时差接力炖出一锅热腾腾的料理。","es-CL":"Recuerdo de su primera comida preparada en relevo entre hemisferios."}'::jsonb;
  ELSIF p_milestone_id = 'first_rescue' THEN
    v_asset := 'trinket_mini_broom'; v_slot := 1;
    v_title := '{"zh-CN":"红丝带迷你小扫帚","es-CL":"Escobita con lazo rojo"}'::jsonb;
    v_story := '{"zh-CN":"谢谢你在我忙不过来时，悄悄回来替我把小家收拾得亮堂堂。","es-CL":"Gracias por pasar a ordenar nuestra casita cuando tuve días ocupados."}'::jsonb;
  ELSIF p_milestone_id = 'first_full_month_or_season' THEN
    v_asset := 'trinket_sun_moon'; v_slot := 2;
    v_title := '{"zh-CN":"日月依偎木质摆件","es-CL":"Adorno de sol y luna"}'::jsonb;
    v_story := '{"zh-CN":"一起走过满月与换季，北半球的冬与南半球的夏都在窗前流转。","es-CL":"Un mes completo y estaciones opuestas compartidas frente a las ventanas."}'::jsonb;
  ELSIF p_milestone_id = 'first_both_online' THEN
    v_asset := 'trinket_star_globe'; v_slot := 3;
    v_title := '{"zh-CN":"双星迷你玻璃雪球","es-CL":"Bola de cristal con estrellas"}'::jsonb;
    v_story := '{"zh-CN":"隔着 11～12 小时时差，难得在同一刻推开这扇木门。","es-CL":"A pesar de la diferencia horaria, coincidieron abriendo la puerta al mismo tiempo."}'::jsonb;
  ELSE
    RETURN false;
  END IF;

  INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
  VALUES (p_room_id, 'ms_' || p_milestone_id, 'milestone', p_milestone_id, v_asset, v_title, v_story, v_slot)
  ON CONFLICT (room_id, collectible_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted > 0 THEN
    PERFORM public._sh_append_event(p_room_id, p_actor, 'unlock_milestone', p_action_id || '_ms_' || p_milestone_id,
      jsonb_build_object('milestoneId', p_milestone_id));
    RETURN true;
  END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_unlock_pet_if_locked(
  p_room_id uuid,
  p_pet_id text,
  p_actor text,
  p_action_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.room_pets
  SET unlocked_at = now(), stage = GREATEST(stage, 1), bond = GREATEST(bond, 5)
  WHERE room_id = p_room_id AND pet_id = p_pet_id AND unlocked_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated > 0 THEN
    PERFORM public._sh_append_event(p_room_id, p_actor, 'pet_arrived', p_action_id || '_pet_' || p_pet_id,
      jsonb_build_object('petId', p_pet_id));
    RETURN true;
  END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_evaluate_pet_unlocks(
  p_room_id uuid,
  p_actor text,
  p_action_id text,
  p_recipe_id text DEFAULT NULL,
  p_collected_basket boolean DEFAULT false,
  p_left_meal boolean DEFAULT false,
  p_finished_relay boolean DEFAULT false,
  p_finished_rescue boolean DEFAULT false
)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_unlocked text[] := ARRAY[]::text[];
  v_stats jsonb;
  v_relays int;
  v_rescues int;
  v_cn_hour int := extract(hour FROM timezone('Asia/Shanghai', now()))::int;
  v_cl_hour int := extract(hour FROM timezone('America/Santiago', now()))::int;
  v_actor_hour int := CASE WHEN p_actor = 'cn' THEN v_cn_hour ELSE v_cl_hour END;
  v_is_fusion boolean := p_recipe_id IN ('d09','d10','d11','d12','d13','d14','d15','d16');
BEGIN
  SELECT stats INTO v_stats FROM public.rooms WHERE id = p_room_id;
  v_relays := COALESCE((v_stats->>'totalRelaysCompleted')::int, 0);
  v_rescues := COALESCE((v_stats->>'totalRescuesCompleted')::int, 0);

  -- Tier 1
  IF p_recipe_id IS NOT NULL THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c02', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c02'; END IF;
  END IF;
  IF p_collected_basket OR p_recipe_id IN ('d01','d02','d03','d04','d05','d06','d07','d08') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c03', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c03'; END IF;
  END IF;
  IF p_recipe_id IN ('d01','d02','d03','d04','d09','d15','d16','d20') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c01', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c01'; END IF;
  END IF;
  IF p_recipe_id IN ('d02','d07','d08','d18') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g02', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'g02'; END IF;
  END IF;

  -- Tier 2
  IF p_recipe_id IN ('d05','d06','d09','d10','d13','d14') AND (v_actor_hour BETWEEN 6 AND 19) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c04', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c04'; END IF;
  END IF;
  IF p_left_meal AND (v_actor_hour >= 22 OR v_actor_hour < 5) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c05', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c05'; END IF;
  END IF;
  IF p_recipe_id IN ('d09','d10','d11','d12','d13') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g03', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'g03'; END IF;
  END IF;
  IF v_is_fusion AND (v_cl_hour BETWEEN 7 AND 19) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g04', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'g04'; END IF;
  END IF;

  -- Tier 3
  IF p_finished_relay OR v_relays >= 1 THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c06', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'c06'; END IF;
  END IF;
  IF p_finished_relay AND p_recipe_id IN ('d17','d19') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g05', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'g05'; END IF;
  END IF;
  IF v_relays >= 1 AND v_rescues >= 1 THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g06', p_actor, p_action_id) THEN v_unlocked := v_unlocked || 'g06'; END IF;
  END IF;

  RETURN v_unlocked;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_ensure_baskets(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_owner text;
  v_member_id uuid;
  v_pool text[];
  v_dates text[];
  v_d text;
  v_start_d text;
  v_i int;
  v_unclaimed int;
  v_cursor int;
  v_lowest text;
  v_cand text;
  v_chosen text[];
  v_idx int;
  v_guard int;
  v_contents jsonb;
  v_stats jsonb;
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  v_stats := v_room.stats;

  FOREACH v_owner IN ARRAY ARRAY['cn','cl'] LOOP
    SELECT id INTO v_member_id FROM public.room_members WHERE room_id = p_room_id AND player_key = v_owner;
    IF v_member_id IS NULL THEN CONTINUE; END IF;

    v_pool := CASE WHEN v_owner = 'cn'
      THEN ARRAY['ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_ribs','ing_cn_redbean','ing_cn_matcha']
      ELSE ARRAY['ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry']
    END;

    v_start_d := public._sh_local_basket_date(v_owner, v_room.created_at);
    v_dates := ARRAY[]::text[];
    FOR v_i IN 0..4 LOOP
      v_d := public._sh_local_basket_date(v_owner, now() - (v_i || ' days')::interval);
      IF v_d < v_start_d THEN EXIT; END IF;
      IF NOT (v_d = ANY(v_dates)) THEN
        v_dates := array_prepend(v_d, v_dates);
      END IF;
      IF array_length(v_dates, 1) >= 3 THEN EXIT; END IF;
    END LOOP;

    SELECT count(*)::int INTO v_unclaimed
    FROM public.supply_baskets
    WHERE room_id = p_room_id AND owner_player_key = v_owner AND claimed_at IS NULL;

    v_cursor := COALESCE((v_stats->'basketRotationCursor'->>v_owner)::int, 0);

    FOREACH v_d IN ARRAY v_dates LOOP
      IF EXISTS (SELECT 1 FROM public.supply_baskets WHERE room_id = p_room_id AND owner_member_id = v_member_id AND local_date = v_d) THEN
        CONTINUE;
      END IF;
      IF v_unclaimed >= 3 THEN EXIT; END IF;

      -- Pity: pick lowest-stock item in this player's pool
      SELECT inv.ingredient_id INTO v_lowest
      FROM public.inventory inv
      WHERE inv.room_id = p_room_id AND inv.ingredient_id = ANY(v_pool)
      ORDER BY inv.quantity ASC, array_position(v_pool, inv.ingredient_id) ASC
      LIMIT 1;

      v_chosen := ARRAY[]::text[];
      IF v_lowest IS NOT NULL THEN v_chosen := v_chosen || v_lowest; END IF;

      v_idx := (v_cursor % 6) + 1;
      v_guard := 0;
      WHILE COALESCE(array_length(v_chosen, 1), 0) < 3 AND v_guard < 12 LOOP
        v_cand := v_pool[v_idx];
        IF NOT (v_cand = ANY(v_chosen)) THEN
          v_chosen := v_chosen || v_cand;
        END IF;
        v_idx := (v_idx % 6) + 1;
        v_guard := v_guard + 1;
      END LOOP;

      v_contents := '{}'::jsonb;
      FOREACH v_cand IN ARRAY v_chosen LOOP
        v_contents := jsonb_set(v_contents, ARRAY[v_cand], to_jsonb(1));
      END LOOP;

      INSERT INTO public.supply_baskets (id, room_id, owner_member_id, owner_player_key, local_date, contents, generated_at)
      VALUES ('basket_' || v_owner || '_' || v_d || '_' || left(p_room_id::text, 6), p_room_id, v_member_id, v_owner, v_d, v_contents, now())
      ON CONFLICT (room_id, owner_member_id, local_date) DO NOTHING;

      v_cursor := (v_cursor + 2) % 6;
      v_unclaimed := v_unclaimed + 1;
    END LOOP;

    v_stats := jsonb_set(v_stats, ARRAY['basketRotationCursor', v_owner], to_jsonb(v_cursor));
  END LOOP;

  UPDATE public.rooms SET stats = v_stats WHERE id = p_room_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_sync_world_for_now(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_garden public.garden_state%ROWTYPE;
  v_hours numeric;
  v_cn_season text := public._sh_local_season('cn', now());
  v_seasons jsonb;
  v_ep text;
  v_away_ids text[];
  v_pid text;
BEGIN
  PERFORM public._sh_ensure_baskets(p_room_id);

  -- Relay cooking -> warming automatically once ready_at passed (never burns!)
  UPDATE public.cooking_jobs
  SET status = 'warming'
  WHERE room_id = p_room_id AND status = 'cooking' AND ready_at <= now();

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;

  -- Track seasons & 30-day milestone
  v_seasons := COALESCE(v_room.stats->'seasonsSeen', '[]'::jsonb);
  IF NOT (v_seasons ? v_cn_season) THEN
    v_seasons := v_seasons || to_jsonb(v_cn_season);
    UPDATE public.rooms SET stats = jsonb_set(stats, '{seasonsSeen}', v_seasons) WHERE id = p_room_id;
  END IF;
  IF jsonb_array_length(v_seasons) >= 2 OR (now() - v_room.created_at) >= interval '30 days' THEN
    PERFORM public._sh_grant_milestone(p_room_id, 'first_full_month_or_season', 'cn', 'auto_season_ms');
  END IF;

  -- Herbs become harvestable every 12h if healthy
  IF v_garden.herb_status = 'healthy' AND now() >= v_garden.herb_next_harvest_at THEN
    UPDATE public.garden_state SET herb_status = 'harvestable', updated_at = now() WHERE room_id = p_room_id;
    v_garden.herb_status := 'harvestable';
  END IF;

  -- Clear expired attracting dish (> 6 hours)
  IF v_room.attracting_dish IS NOT NULL
     AND ((v_room.attracting_dish->>'placedAt')::bigint + 21600000) < (extract(epoch FROM now()) * 1000)::bigint THEN
    UPDATE public.rooms SET attracting_dish = NULL WHERE id = p_room_id;
  END IF;

  -- Mild care thresholds: 24h (dust + thirsty herbs) & 48h (1-2 pets sunbathe next door + paw note), capped at 72h+!
  v_hours := extract(epoch FROM (now() - v_room.last_care_at)) / 3600.0;
  IF v_hours >= 24 THEN
    v_ep := COALESCE(v_garden.current_episode_id, 'ep_' || to_char(now(), 'YYYYMMDDHH24MISS'));
    INSERT INTO public.home_care_episodes (id, room_id, started_at, stage_reached)
    VALUES (v_ep, p_room_id, now(), CASE WHEN v_hours >= 48 THEN 'away_48h' ELSE 'dust_24h' END)
    ON CONFLICT (id) DO UPDATE SET stage_reached = CASE WHEN v_hours >= 48 THEN 'away_48h' ELSE home_care_episodes.stage_reached END;

    IF jsonb_array_length(v_garden.dust_bunnies) = 0 THEN
      v_garden.dust_bunnies := jsonb_build_array(
        jsonb_build_object('id', 'dust_' || v_ep || '_1', 'x', 356, 'y', 616, 'spawnedAt', (extract(epoch FROM now()) * 1000)::bigint),
        jsonb_build_object('id', 'dust_' || v_ep || '_2', 'x', 942, 'y', 626, 'spawnedAt', (extract(epoch FROM now()) * 1000)::bigint)
      );
    END IF;
    v_garden.herb_status := 'thirsty';

    IF v_hours >= 48 AND NOT v_garden.paw_note_active THEN
      v_garden.paw_note_active := true;
      SELECT array_agg(pet_id) INTO v_away_ids FROM (
        SELECT rp.pet_id FROM public.room_pets rp
        WHERE rp.room_id = p_room_id AND rp.unlocked_at IS NOT NULL AND NOT rp.is_away
        ORDER BY array_position(ARRAY['c02','g04','g03','c03','g02','c01','g01'], rp.pet_id) NULLS LAST
        LIMIT 2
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
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_check_and_complete_rescue(
  p_room_id uuid,
  p_actor text,
  p_action_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_garden public.garden_state%ROWTYPE;
  v_away_count int;
  v_rescue_note jsonb;
BEGIN
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;
  IF v_garden.current_episode_id IS NULL OR v_garden.episode_rescued THEN
    RETURN false;
  END IF;

  SELECT count(*)::int INTO v_away_count FROM public.room_pets WHERE room_id = p_room_id AND is_away = true;
  IF jsonb_array_length(v_garden.dust_bunnies) > 0
     OR v_garden.herb_status = 'thirsty'
     OR v_garden.paw_note_active
     OR v_away_count > 0 THEN
    RETURN false;
  END IF;

  v_rescue_note := jsonb_build_object(
    'active', true,
    'rescuedBy', p_actor,
    'rescuedAt', (extract(epoch FROM now()) * 1000)::bigint,
    'episodeId', v_garden.current_episode_id,
    'replyStampId', null
  );

  UPDATE public.garden_state
  SET episode_rescued = true,
      rescue_note = v_rescue_note,
      updated_at = now()
  WHERE room_id = p_room_id;

  UPDATE public.home_care_episodes
  SET resolved_at = now(), rescued_by = p_actor
  WHERE id = v_garden.current_episode_id;

  UPDATE public.rooms
  SET last_care_at = now(),
      stats = jsonb_set(stats, '{totalRescuesCompleted}', to_jsonb(COALESCE((stats->>'totalRescuesCompleted')::int, 0) + 1))
  WHERE id = p_room_id;

  PERFORM public._sh_append_event(p_room_id, p_actor, 'rescue_home', p_action_id || '_rescue',
    jsonb_build_object('episodeId', v_garden.current_episode_id));
  PERFORM public._sh_grant_milestone(p_room_id, 'first_rescue', p_actor, p_action_id);
  PERFORM public._sh_evaluate_pet_unlocks(p_room_id, p_actor, p_action_id, NULL, false, false, false, true);

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_build_snapshot(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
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
BEGIN
  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = p_room_id;

  SELECT jsonb_object_agg(
    m.player_key,
    jsonb_build_object(
      'playerId', m.player_key,
      'displayName', m.display_name,
      'locale', m.locale,
      'lastSeenAt', (extract(epoch FROM m.last_seen_at) * 1000)::bigint,
      'lastReadEventId', m.last_read_event_id::text,
      'enteredCount', m.entered_count
    )
  ) INTO v_members
  FROM public.room_members m WHERE m.room_id = p_room_id;

  SELECT COALESCE(jsonb_object_agg(ingredient_id, quantity), '{}'::jsonb)
  INTO v_inv FROM public.inventory WHERE room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'owner', b.owner_player_key,
      'localDate', b.local_date,
      'contents', b.contents,
      'generatedAt', (extract(epoch FROM b.generated_at) * 1000)::bigint,
      'claimedAt', CASE WHEN b.claimed_at IS NULL THEN NULL ELSE (extract(epoch FROM b.claimed_at) * 1000)::bigint END,
      'claimedBy', b.claimed_by
    ) ORDER BY b.generated_at ASC
  ), '[]'::jsonb) INTO v_baskets
  FROM (
    SELECT * FROM public.supply_baskets
    WHERE room_id = p_room_id AND (claimed_at IS NULL OR generated_at > now() - interval '14 days')
    ORDER BY generated_at DESC LIMIT 30
  ) b;

  SELECT COALESCE(jsonb_object_agg(
    p.pet_id,
    jsonb_build_object(
      'petId', p.pet_id,
      'unlockedAt', CASE WHEN p.unlocked_at IS NULL THEN NULL ELSE (extract(epoch FROM p.unlocked_at) * 1000)::bigint END,
      'customName', p.custom_name,
      'renamedBy', p.renamed_by,
      'renamedAt', CASE WHEN p.renamed_at IS NULL THEN NULL ELSE (extract(epoch FROM p.renamed_at) * 1000)::bigint END,
      'memo', p.memo,
      'bond', p.bond,
      'stage', p.stage,
      'lastFedAt', CASE WHEN p.last_fed_at IS NULL THEN NULL ELSE (extract(epoch FROM p.last_fed_at) * 1000)::bigint END,
      'lastCaredBy', p.last_cared_by,
      'dailyPatCounts', p.daily_pat_counts,
      'dailyFeedCounts', p.daily_feed_counts,
      'giftUnlockedAt', CASE WHEN p.gift_unlocked_at IS NULL THEN NULL ELSE (extract(epoch FROM p.gift_unlocked_at) * 1000)::bigint END,
      'isAway', p.is_away,
      'awaySince', CASE WHEN p.away_since IS NULL THEN NULL ELSE (extract(epoch FROM p.away_since) * 1000)::bigint END
    )
  ), '{}'::jsonb) INTO v_pets
  FROM public.room_pets p WHERE p.room_id = p_room_id;

  SELECT COALESCE(jsonb_object_agg(
    r.recipe_id,
    jsonb_build_object(
      'recipeId', r.recipe_id,
      'unlockedAt', (extract(epoch FROM r.unlocked_at) * 1000)::bigint,
      'unlockedBy', r.unlocked_by,
      'cookCount', r.cook_count
    )
  ), '{}'::jsonb) INTO v_recipes
  FROM public.recipe_unlocks r WHERE r.room_id = p_room_id;

  SELECT jsonb_build_object(
    'id', j.id::text,
    'recipeId', j.recipe_id,
    'startedBy', j.started_by,
    'startedAt', (extract(epoch FROM j.started_at) * 1000)::bigint,
    'readyAt', (extract(epoch FROM j.ready_at) * 1000)::bigint,
    'collectedAt', CASE WHEN j.collected_at IS NULL THEN NULL ELSE (extract(epoch FROM j.collected_at) * 1000)::bigint END,
    'collectedBy', j.collected_by,
    'status', j.status
  ) INTO v_relay
  FROM public.cooking_jobs j
  WHERE j.room_id = p_room_id AND j.status IN ('cooking', 'warming')
  LIMIT 1;

  SELECT jsonb_build_object(
    'id', m.id::text,
    'recipeId', m.recipe_id,
    'createdBy', m.created_by,
    'receiver', m.receiver_player_key,
    'message', m.message,
    'stampId', m.stamp_id,
    'createdAt', (extract(epoch FROM m.created_at) * 1000)::bigint
  ) INTO v_meal_cn
  FROM public.meals m WHERE m.room_id = p_room_id AND m.receiver_player_key = 'cn' AND m.status = 'active' LIMIT 1;

  SELECT jsonb_build_object(
    'id', m.id::text,
    'recipeId', m.recipe_id,
    'createdBy', m.created_by,
    'receiver', m.receiver_player_key,
    'message', m.message,
    'stampId', m.stamp_id,
    'createdAt', (extract(epoch FROM m.created_at) * 1000)::bigint
  ) INTO v_meal_cl
  FROM public.meals m WHERE m.room_id = p_room_id AND m.receiver_player_key = 'cl' AND m.status = 'active' LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', n.id::text,
      'type', n.type,
      'author', n.author_player_key,
      'receiver', n.receiver_player_key,
      'content', n.content,
      'stampId', n.stamp_id,
      'petId', n.pet_id,
      'mealId', n.meal_id::text,
      'createdAt', (extract(epoch FROM n.created_at) * 1000)::bigint,
      'readAt', CASE WHEN n.read_at IS NULL THEN NULL ELSE (extract(epoch FROM n.read_at) * 1000)::bigint END
    ) ORDER BY n.created_at ASC
  ), '[]'::jsonb) INTO v_notes
  FROM (
    SELECT * FROM public.notes WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 60
  ) n;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.collectible_id,
      'sourceType', c.source_type,
      'sourceId', c.source_id,
      'assetId', c.asset_id,
      'title', c.title,
      'story', c.story,
      'obtainedAt', (extract(epoch FROM c.obtained_at) * 1000)::bigint,
      'shelfSlot', c.shelf_slot
    ) ORDER BY c.shelf_slot ASC
  ), '[]'::jsonb) INTO v_collectibles
  FROM public.collectibles c WHERE c.room_id = p_room_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', e.id::text,
      'actionId', e.action_id,
      'actor', e.actor_player_key,
      'type', e.event_type,
      'createdAt', (extract(epoch FROM e.created_at) * 1000)::bigint,
      'data', e.event_data
    ) ORDER BY e.created_at ASC
  ), '[]'::jsonb) INTO v_events
  FROM (
    SELECT * FROM public.room_events WHERE room_id = p_room_id ORDER BY created_at DESC LIMIT 200
  ) e;

  RETURN jsonb_build_object(
    'roomId', v_room.id::text,
    'schemaVersion', v_room.schema_version,
    'stateVersion', v_room.state_version,
    'createdAt', (extract(epoch FROM v_room.created_at) * 1000)::bigint,
    'updatedAt', (extract(epoch FROM v_room.updated_at) * 1000)::bigint,
    'members', v_members,
    'inventory', v_inv,
    'baskets', v_baskets,
    'pets', v_pets,
    'recipes', v_recipes,
    'relayPot', v_relay,
    'leftMeals', jsonb_build_object('cn', v_meal_cn, 'cl', v_meal_cl),
    'attractingDish', v_room.attracting_dish,
    'notes', v_notes,
    'collectibles', v_collectibles,
    'care', jsonb_build_object(
      'lastCareAt', (extract(epoch FROM v_room.last_care_at) * 1000)::bigint,
      'dustBunnies', COALESCE(v_garden.dust_bunnies, '[]'::jsonb),
      'herbStatus', COALESCE(v_garden.herb_status, 'healthy'),
      'herbNextHarvestAt', (extract(epoch FROM COALESCE(v_garden.herb_next_harvest_at, now())) * 1000)::bigint,
      'pawNoteActive', COALESCE(v_garden.paw_note_active, false),
      'rescueNote', COALESCE(v_garden.rescue_note, jsonb_build_object('active', false, 'rescuedBy', null, 'rescuedAt', null, 'episodeId', null, 'replyStampId', null)),
      'currentEpisodeId', v_garden.current_episode_id,
      'episodeRescued', COALESCE(v_garden.episode_rescued, false)
    ),
    'events', v_events,
    'stats', v_room.stats,
    'processedActionIds', '[]'::jsonb
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Admin-Only Provisioning Helpers (Executable ONLY via SQL Editor / postgres!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_shared_home(p_room_name text DEFAULT '我们的小家')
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
BEGIN
  INSERT INTO public.rooms (name, stats)
  VALUES (
    p_room_name,
    jsonb_build_object(
      'totalRelaysCompleted', 0,
      'totalRescuesCompleted', 0,
      'totalBothOnlineCount', 0,
      'lastBothOnlineAt', null,
      'seasonsSeen', jsonb_build_array(public._sh_local_season('cn', now())),
      'basketRotationCursor', jsonb_build_object('cn', 0, 'cl', 0),
      'petGiftPityCounter', 0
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

  -- Starter 16 collectible ingredients (gentle day-1 supply so either player can cook right away)
  FOREACH v_ing IN ARRAY ARRAY[
    'ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_ribs','ing_cn_redbean','ing_cn_matcha',
    'ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry',
    'ing_rare_herb','ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey'
  ] LOOP
    INSERT INTO public.inventory (room_id, ingredient_id, quantity)
    VALUES (
      v_room_id,
      v_ing,
      CASE WHEN v_ing IN ('ing_cn_shrimp','ing_cn_veggie','ing_cl_avocado','ing_cl_tomato') THEN 1 ELSE 0 END
    );
  END LOOP;

  -- 12 pets (G01 Golden Dog starts unlocked as loyal Day-1 greeter)
  FOREACH v_pet IN ARRAY ARRAY['c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'] LOOP
    INSERT INTO public.room_pets (room_id, pet_id, unlocked_at, bond, stage)
    VALUES (
      v_room_id,
      v_pet,
      CASE WHEN v_pet = 'g01' THEN now() ELSE NULL END,
      CASE WHEN v_pet = 'g01' THEN 10 ELSE 0 END,
      CASE WHEN v_pet = 'g01' THEN 1 ELSE 0 END
    );
  END LOOP;

  INSERT INTO public.garden_state (room_id, herb_status, herb_next_harvest_at)
  VALUES (v_room_id, 'harvestable', now());

  -- Generate two high-entropy 256-bit cryptographic invite tokens (stored ONLY as SHA-256 digests!)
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

CREATE OR REPLACE FUNCTION public.admin_rotate_invite(p_room_id uuid, p_player_key text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_member_id uuid;
  v_token text;
BEGIN
  IF p_player_key NOT IN ('cn', 'cl') THEN
    RAISE EXCEPTION 'INVALID_PLAYER_KEY';
  END IF;
  SELECT id INTO v_member_id FROM public.room_members WHERE room_id = p_room_id AND player_key = p_player_key;
  IF v_member_id IS NULL THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND'; END IF;

  UPDATE public.room_invites
  SET revoked_at = now()
  WHERE room_id = p_room_id AND member_id = v_member_id AND revoked_at IS NULL;

  v_token := p_player_key || '_' || encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.room_invites (room_id, member_id, player_key, token_digest)
  VALUES (p_room_id, v_member_id, p_player_key, public._sh_hash_token(v_token));

  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_device(p_device_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_cnt int;
BEGIN
  UPDATE public.member_devices SET revoked_at = now() WHERE id = p_device_id AND revoked_at IS NULL;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN v_cnt > 0;
END;
$$;

-- ----------------------------------------------------------------------------
-- Client-Callable Auth & Invite RPCs (Anonymous Sign-In -> Seat Binding)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_invite(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_rec record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_token IS NULL OR length(trim(p_token)) < 16 THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'invalid_token');
  END IF;

  SELECT ri.room_id, ri.player_key, r.name AS room_name, rm.display_name
  INTO v_rec
  FROM public.room_invites ri
  JOIN public.rooms r ON r.id = ri.room_id
  JOIN public.room_members rm ON rm.id = ri.member_id
  WHERE ri.token_digest = public._sh_hash_token(p_token)
    AND ri.revoked_at IS NULL
    AND (ri.expires_at IS NULL OR ri.expires_at > now())
    AND (ri.max_uses IS NULL OR ri.use_count < ri.max_uses)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'expired_or_invalid');
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'roomId', v_rec.room_id::text,
    'roomName', v_rec.room_name,
    'playerId', v_rec.player_key,
    'displayName', v_rec.display_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_invite(p_token text, p_device_label text DEFAULT 'web')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.room_invites%ROWTYPE;
  v_device_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_inv
  FROM public.room_invites
  WHERE token_digest = public._sh_hash_token(p_token)
    AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
    AND (max_uses IS NULL OR use_count < max_uses)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_or_revoked_invite');
  END IF;

  -- Revoke any prior active binding for this auth_user_id before binding new seat
  UPDATE public.member_devices
  SET revoked_at = now()
  WHERE auth_user_id = v_uid AND revoked_at IS NULL;

  INSERT INTO public.member_devices (room_id, room_member_id, player_key, auth_user_id, device_label)
  VALUES (v_inv.room_id, v_inv.member_id, v_inv.player_key, v_uid, left(COALESCE(p_device_label, 'web'), 48))
  RETURNING id INTO v_device_id;

  UPDATE public.room_invites
  SET use_count = use_count + 1, last_redeemed_at = now()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'ok', true,
    'roomId', v_inv.room_id::text,
    'playerId', v_inv.player_key,
    'deviceId', v_device_id::text
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_seat()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rec record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('bound', false);
  END IF;

  SELECT md.id AS device_id, md.room_id, md.player_key, r.name AS room_name
  INTO v_rec
  FROM public.member_devices md
  JOIN public.rooms r ON r.id = md.room_id
  WHERE md.auth_user_id = v_uid AND md.revoked_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('bound', false);
  END IF;

  RETURN jsonb_build_object(
    'bound', true,
    'roomId', v_rec.room_id::text,
    'playerId', v_rec.player_key,
    'deviceId', v_rec.device_id::text,
    'roomName', v_rec.room_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_my_device()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_cnt int;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  UPDATE public.member_devices SET revoked_at = now()
  WHERE auth_user_id = auth.uid() AND revoked_at IS NULL;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN v_cnt > 0;
END;
$$;

-- ----------------------------------------------------------------------------
-- Client-Callable Core Gameplay RPCs (Strict Lock + Idempotency + Server Clock)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_room_snapshot()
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
  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_enter_home()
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

  UPDATE public.room_members
  SET last_seen_at = now(), entered_count = entered_count + 1
  WHERE id = v_auth.member_id;

  UPDATE public.rooms SET updated_at = now() WHERE id = v_auth.room_id;
  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_events_read(p_last_event_id uuid)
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

  UPDATE public.room_members
  SET last_read_event_id = p_last_event_id
  WHERE id = v_auth.member_id;

  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_claim_basket(p_basket_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receipt jsonb;
  v_basket public.supply_baskets%ROWTYPE;
  v_kv record;
  v_help boolean;
  v_new_pets text[];
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  SELECT result INTO v_receipt FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id;
  IF FOUND THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'claimed', false, 'wasHelpForPartner', false, 'contents', '{}'::jsonb, 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  SELECT * INTO v_basket
  FROM public.supply_baskets
  WHERE id = p_basket_id AND room_id = v_auth.room_id AND claimed_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'claimed', false, 'wasHelpForPartner', false, 'contents', '{}'::jsonb, 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  v_help := (v_basket.owner_player_key <> v_auth.player_key);

  UPDATE public.supply_baskets
  SET claimed_at = now(), claimed_by = v_auth.player_key
  WHERE id = v_basket.id;

  FOR v_kv IN SELECT key, value::int AS qty FROM jsonb_each_text(v_basket.contents) LOOP
    IF v_kv.qty > 0 THEN
      INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
      VALUES (v_auth.room_id, v_kv.key, v_kv.qty, now())
      ON CONFLICT (room_id, ingredient_id)
      DO UPDATE SET quantity = public.inventory.quantity + EXCLUDED.quantity, updated_at = now();
    END IF;
  END LOOP;

  PERFORM public._sh_append_event(
    v_auth.room_id, v_auth.player_key,
    CASE WHEN v_help THEN 'help_collect_basket' ELSE 'collect_basket' END,
    p_action_id,
    jsonb_build_object('basketId', v_basket.id, 'owner', v_basket.owner_player_key, 'localDate', v_basket.local_date, 'contents', v_basket.contents)
  );

  v_new_pets := public._sh_evaluate_pet_unlocks(v_auth.room_id, v_auth.player_key, p_action_id, NULL, true, false, false, false);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('claimed', true, 'wasHelpForPartner', v_help, 'contents', v_basket.contents, 'newlyUnlockedPets', to_jsonb(v_new_pets));
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'claim_basket', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cook_dish(p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_meta record;
  v_ing text;
  v_qty int;
  v_first boolean := false;
  v_recalled text[];
  v_new_pets text[];
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'duplicate', 'isFirstDiscovery', false, 'newlyUnlockedPets', '[]'::jsonb, 'recalledPets', '[]'::jsonb);
  END IF;

  SELECT * INTO v_meta FROM public._sh_recipe_meta(p_recipe_id);
  IF NOT FOUND OR v_meta.is_relay THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'invalid_recipe', 'isFirstDiscovery', false, 'newlyUnlockedPets', '[]'::jsonb, 'recalledPets', '[]'::jsonb);
  END IF;

  -- Verify stock atomically before deducting
  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
    IF COALESCE(v_qty, 0) < 1 THEN
      RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'insufficient_ingredients', 'isFirstDiscovery', false, 'newlyUnlockedPets', '[]'::jsonb, 'recalledPets', '[]'::jsonb);
    END IF;
  END LOOP;

  -- Deduct ingredients
  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now()
    WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;

  -- Unlock or increment recipe cook_count
  IF NOT EXISTS (SELECT 1 FROM public.recipe_unlocks WHERE room_id = v_auth.room_id AND recipe_id = p_recipe_id) THEN
    INSERT INTO public.recipe_unlocks (room_id, recipe_id, unlocked_by, cook_count)
    VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, 1);
    v_first := true;
  ELSE
    UPDATE public.recipe_unlocks SET cook_count = cook_count + 1
    WHERE room_id = v_auth.room_id AND recipe_id = p_recipe_id;
  END IF;

  -- Recall any sunbathing pets & clear paw note!
  SELECT COALESCE(array_agg(pet_id), ARRAY[]::text[]) INTO v_recalled
  FROM public.room_pets WHERE room_id = v_auth.room_id AND is_away = true;

  IF COALESCE(array_length(v_recalled, 1), 0) > 0 THEN
    UPDATE public.room_pets SET is_away = false, away_since = NULL WHERE room_id = v_auth.room_id AND is_away = true;
    UPDATE public.garden_state SET paw_note_active = false, updated_at = now() WHERE room_id = v_auth.room_id;
  END IF;

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'cook_meal', p_action_id,
    jsonb_build_object('recipeId', p_recipe_id, 'isFirstDiscovery', v_first));

  IF COALESCE(array_length(v_recalled, 1), 0) > 0 THEN
    PERFORM public._sh_check_and_complete_rescue(v_auth.room_id, v_auth.player_key, p_action_id);
  END IF;

  v_new_pets := public._sh_evaluate_pet_unlocks(v_auth.room_id, v_auth.player_key, p_action_id, p_recipe_id, false, false, false, false);

  v_res := jsonb_build_object('ok', true, 'isFirstDiscovery', v_first, 'newlyUnlockedPets', to_jsonb(v_new_pets), 'recalledPets', to_jsonb(v_recalled));
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'cook_dish', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_place_attracting_dish(p_recipe_id text)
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

  UPDATE public.rooms
  SET attracting_dish = jsonb_build_object('recipeId', p_recipe_id, 'placedBy', v_auth.player_key, 'placedAt', (extract(epoch FROM now()) * 1000)::bigint),
      state_version = state_version + 1,
      updated_at = now()
  WHERE id = v_auth.room_id;

  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_start_relay(p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_meta record;
  v_ing text;
  v_qty int;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'duplicate');
  END IF;

  IF EXISTS (SELECT 1 FROM public.cooking_jobs WHERE room_id = v_auth.room_id AND status IN ('cooking', 'warming')) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'pot_busy');
  END IF;

  SELECT * INTO v_meta FROM public._sh_recipe_meta(p_recipe_id);
  IF NOT FOUND OR NOT v_meta.is_relay THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'invalid_relay_recipe');
  END IF;

  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    SELECT COALESCE(quantity, 0) INTO v_qty FROM public.inventory WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
    IF COALESCE(v_qty, 0) < 1 THEN
      RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'insufficient_ingredients');
    END IF;
  END LOOP;

  FOREACH v_ing IN ARRAY v_meta.ingredients LOOP
    UPDATE public.inventory SET quantity = quantity - 1, updated_at = now()
    WHERE room_id = v_auth.room_id AND ingredient_id = v_ing;
  END LOOP;

  INSERT INTO public.cooking_jobs (room_id, recipe_id, started_by, started_at, ready_at, status)
  VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, now(), now() + interval '4 hours', 'cooking');

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'start_relay', p_action_id,
    jsonb_build_object('recipeId', p_recipe_id));

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true);
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'start_relay', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_collect_relay(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_job public.cooking_jobs%ROWTYPE;
  v_extra_h numeric;
  v_tone text;
  v_new_pets text[];
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'duplicate', 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  SELECT * INTO v_job FROM public.cooking_jobs
  WHERE room_id = v_auth.room_id AND status IN ('cooking', 'warming')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'no_active_job', 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  -- Rule 1: Initiator CANNOT collect their own relay pot!
  IF v_job.started_by = v_auth.player_key THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'cannot_self_collect', 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  -- Rule 2: Must have reached server ready_at (never burns, never expires!)
  IF now() < v_job.ready_at THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'still_cooking', 'newlyUnlockedPets', '[]'::jsonb);
  END IF;

  UPDATE public.cooking_jobs
  SET status = 'collected', collected_at = now(), collected_by = v_auth.player_key
  WHERE id = v_job.id;

  INSERT INTO public.recipe_unlocks (room_id, recipe_id, unlocked_by, cook_count)
  VALUES (v_auth.room_id, v_job.recipe_id, v_auth.player_key, 1)
  ON CONFLICT (room_id, recipe_id)
  DO UPDATE SET cook_count = public.recipe_unlocks.cook_count + 1;

  UPDATE public.rooms
  SET last_care_at = now(),
      state_version = state_version + 1,
      updated_at = now(),
      stats = jsonb_set(stats, '{totalRelaysCompleted}', to_jsonb(COALESCE((stats->>'totalRelaysCompleted')::int, 0) + 1))
  WHERE id = v_auth.room_id;

  v_extra_h := extract(epoch FROM (now() - v_job.ready_at)) / 3600.0;
  v_tone := CASE WHEN v_extra_h < 2 THEN 'fresh' WHEN v_extra_h < 8 THEN 'simmered' ELSE 'overnight' END;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'finish_relay', p_action_id,
    jsonb_build_object('recipeId', v_job.recipe_id, 'startedBy', v_job.started_by, 'flavorTone', v_tone));
  PERFORM public._sh_grant_milestone(v_auth.room_id, 'first_relay', v_auth.player_key, p_action_id);
  v_new_pets := public._sh_evaluate_pet_unlocks(v_auth.room_id, v_auth.player_key, p_action_id, v_job.recipe_id, false, false, true, false);

  v_res := jsonb_build_object('ok', true, 'recipeId', v_job.recipe_id, 'flavorTone', v_tone, 'newlyUnlockedPets', to_jsonb(v_new_pets));
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'collect_relay', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_leave_meal(
  p_recipe_id text,
  p_message text,
  p_stamp_id text,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_receiver text;
  v_msg text := left(trim(COALESCE(p_message, '')), 80);
  v_meal_id uuid;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receiver := public._sh_partner(v_auth.player_key);

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'duplicate');
  END IF;

  IF EXISTS (SELECT 1 FROM public.meals WHERE room_id = v_auth.room_id AND receiver_player_key = v_receiver AND status = 'active') THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false, 'reason', 'slot_occupied');
  END IF;

  INSERT INTO public.meals (room_id, recipe_id, created_by, receiver_player_key, message, stamp_id, status)
  VALUES (v_auth.room_id, p_recipe_id, v_auth.player_key, v_receiver, v_msg, p_stamp_id, 'active')
  RETURNING id INTO v_meal_id;

  IF length(v_msg) > 0 OR p_stamp_id IS NOT NULL THEN
    INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, meal_id, content, stamp_id)
    VALUES (v_auth.room_id, v_auth.player_key, v_receiver, 'meal_card', v_meal_id, v_msg, p_stamp_id);
  END IF;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'leave_meal', p_action_id,
    jsonb_build_object('recipeId', p_recipe_id, 'stampId', p_stamp_id));
  PERFORM public._sh_evaluate_pet_unlocks(v_auth.room_id, v_auth.player_key, p_action_id, p_recipe_id, false, true, false, false);

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true);
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'leave_meal', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_claim_meal(p_reply_stamp_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_meal public.meals%ROWTYPE;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false);
  END IF;

  SELECT * INTO v_meal FROM public.meals
  WHERE room_id = v_auth.room_id AND receiver_player_key = v_auth.player_key AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false);
  END IF;

  UPDATE public.meals
  SET status = 'claimed', claimed_at = now(), reply_stamp_id = p_reply_stamp_id
  WHERE id = v_meal.id;

  UPDATE public.notes SET read_at = COALESCE(read_at, now()) WHERE meal_id = v_meal.id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'receive_meal', p_action_id,
    jsonb_build_object('recipeId', v_meal.recipe_id, 'replyStampId', p_reply_stamp_id));

  IF p_reply_stamp_id IS NOT NULL THEN
    INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, content, stamp_id)
    VALUES (v_auth.room_id, v_auth.player_key, v_meal.created_by, 'fridge', '', p_reply_stamp_id);
    PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'send_stamp', p_action_id || '_st',
      jsonb_build_object('stampId', p_reply_stamp_id));
  END IF;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true, 'recipeId', v_meal.recipe_id);
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'claim_meal', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_post_note(
  p_type text,
  p_content text,
  p_stamp_id text,
  p_pet_id text,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_msg text := left(trim(COALESCE(p_content, '')), 80);
  v_receiver text;
  v_res jsonb;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  v_receiver := public._sh_partner(v_auth.player_key);

  IF p_type NOT IN ('fridge', 'collar') OR (length(v_msg) = 0 AND p_stamp_id IS NULL) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false);
  END IF;

  IF EXISTS (SELECT 1 FROM public.action_receipts WHERE room_id = v_auth.room_id AND action_id = p_action_id) THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'ok', false);
  END IF;

  INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, pet_id, content, stamp_id)
  VALUES (v_auth.room_id, v_auth.player_key, v_receiver, p_type, CASE WHEN p_type = 'collar' THEN p_pet_id ELSE NULL END, v_msg, p_stamp_id);

  PERFORM public._sh_append_event(
    v_auth.room_id, v_auth.player_key,
    CASE WHEN length(v_msg) = 0 AND p_stamp_id IS NOT NULL THEN 'send_stamp' ELSE 'write_note' END,
    p_action_id,
    jsonb_build_object('noteType', p_type, 'petId', p_pet_id, 'stampId', p_stamp_id)
  );

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  v_res := jsonb_build_object('ok', true);
  INSERT INTO public.action_receipts (room_id, action_id, actor_player_key, action_type, result)
  VALUES (v_auth.room_id, p_action_id, v_auth.player_key, 'post_note', v_res);

  RETURN v_res || jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reply_rescue_stamp(p_stamp_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_garden public.garden_state%ROWTYPE;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;

  IF COALESCE((v_garden.rescue_note->>'active')::boolean, false) THEN
    UPDATE public.garden_state
    SET rescue_note = jsonb_set(rescue_note, '{replyStampId}', to_jsonb(p_stamp_id)), updated_at = now()
    WHERE room_id = v_auth.room_id;

    INSERT INTO public.notes (room_id, author_player_key, receiver_player_key, type, content, stamp_id)
    VALUES (v_auth.room_id, v_auth.player_key, public._sh_partner(v_auth.player_key), 'fridge', '', p_stamp_id);

    PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'send_stamp', p_action_id,
      jsonb_build_object('stampId', p_stamp_id, 'forRescue', true));
    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  END IF;

  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_note_read(p_note_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  UPDATE public.notes SET read_at = COALESCE(read_at, now())
  WHERE id = p_note_id AND room_id = v_auth.room_id;
  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_pat_pet(p_pet_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_pet public.room_pets%ROWTYPE;
  v_day text;
  v_key text;
  v_used int;
  v_gain int := 0;
  v_new_bond int;
  v_keepsake boolean := false;
  v_ks record;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;
  IF NOT FOUND OR v_pet.unlocked_at IS NULL THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'bondGain', 0, 'keepsakeUnlocked', false);
  END IF;

  v_day := public._sh_local_basket_date(v_auth.player_key, now());
  v_key := v_auth.player_key || ':' || v_day;
  v_used := COALESCE((v_pet.daily_pat_counts->>v_key)::int, 0);

  IF v_used < 2 AND v_pet.bond < 100 THEN
    v_gain := LEAST(2, 100 - v_pet.bond);
    v_new_bond := v_pet.bond + v_gain;

    UPDATE public.room_pets
    SET bond = v_new_bond,
        stage = CASE WHEN v_new_bond >= 100 THEN 2 ELSE stage END,
        gift_unlocked_at = CASE WHEN v_new_bond >= 100 AND gift_unlocked_at IS NULL THEN now() ELSE gift_unlocked_at END,
        daily_pat_counts = jsonb_set(daily_pat_counts, ARRAY[v_key], to_jsonb(v_used + 1))
    WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;

    INSERT INTO public.pet_care_logs (room_id, pet_id, actor_player_key, action_type, bond_delta)
    VALUES (v_auth.room_id, p_pet_id, v_auth.player_key, 'pat', v_gain);

    IF v_new_bond >= 100 AND v_pet.gift_unlocked_at IS NULL THEN
      SELECT * INTO v_ks FROM public._sh_pet_keepsake_meta(p_pet_id);
      INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
      VALUES (v_auth.room_id, 'pet_ks_' || p_pet_id, 'pet_keepsake', p_pet_id, v_ks.asset_id, v_ks.title, v_ks.story, v_ks.shelf_slot)
      ON CONFLICT (room_id, collectible_id) DO NOTHING;
      v_keepsake := true;
    END IF;

    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  END IF;

  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'bondGain', v_gain, 'keepsakeUnlocked', v_keepsake);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_feed_pet(p_pet_id text, p_recipe_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_pet public.room_pets%ROWTYPE;
  v_room public.rooms%ROWTYPE;
  v_day text;
  v_key text;
  v_used int;
  v_turn boolean;
  v_gain int := 0;
  v_new_bond int;
  v_keepsake boolean := false;
  v_ks record;
  v_pity int;
  v_drop text := NULL;
  v_drops text[] := ARRAY['ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey'];
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_pet FROM public.room_pets WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;

  IF NOT FOUND OR v_pet.unlocked_at IS NULL THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'bondGain', 0, 'hadTurnBonus', false, 'droppedIngredient', NULL, 'keepsakeUnlocked', false);
  END IF;

  v_day := public._sh_local_basket_date(v_auth.player_key, now());
  v_key := v_auth.player_key || ':' || v_day;
  v_used := COALESCE((v_pet.daily_feed_counts->>v_key)::int, 0);
  v_turn := (v_pet.last_cared_by IS NOT NULL AND v_pet.last_cared_by <> v_auth.player_key);

  IF v_used < 3 AND v_pet.bond < 100 THEN
    v_gain := LEAST(6 + CASE WHEN v_turn THEN 4 ELSE 0 END, 100 - v_pet.bond);
  END IF;
  v_new_bond := LEAST(100, v_pet.bond + v_gain);

  -- Pity rare gift drop every 3rd feed (or 35% chance), picking lowest-stock rare item
  v_pity := COALESCE((v_room.stats->>'petGiftPityCounter')::int, 0) + 1;
  IF v_pity >= 3 OR random() < 0.35 THEN
    SELECT inv.ingredient_id INTO v_drop
    FROM public.inventory inv
    WHERE inv.room_id = v_auth.room_id AND inv.ingredient_id = ANY(v_drops)
    ORDER BY inv.quantity ASC LIMIT 1;
    v_drop := COALESCE(v_drop, 'ing_rare_driedfish');
    UPDATE public.inventory SET quantity = quantity + 1, updated_at = now()
    WHERE room_id = v_auth.room_id AND ingredient_id = v_drop;
    v_pity := 0;
    PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'pet_gift', p_action_id || '_gift',
      jsonb_build_object('petId', p_pet_id, 'ingredientId', v_drop));
  END IF;

  UPDATE public.room_pets
  SET bond = v_new_bond,
      stage = CASE WHEN v_new_bond >= 100 THEN 2 ELSE stage END,
      last_fed_at = now(),
      last_cared_by = v_auth.player_key,
      is_away = false,
      away_since = NULL,
      gift_unlocked_at = CASE WHEN v_new_bond >= 100 AND gift_unlocked_at IS NULL THEN now() ELSE gift_unlocked_at END,
      daily_feed_counts = jsonb_set(daily_feed_counts, ARRAY[v_key], to_jsonb(v_used + 1))
  WHERE room_id = v_auth.room_id AND pet_id = p_pet_id;

  IF v_new_bond >= 100 AND v_pet.gift_unlocked_at IS NULL THEN
    SELECT * INTO v_ks FROM public._sh_pet_keepsake_meta(p_pet_id);
    INSERT INTO public.collectibles (room_id, collectible_id, source_type, source_id, asset_id, title, story, shelf_slot)
    VALUES (v_auth.room_id, 'pet_ks_' || p_pet_id, 'pet_keepsake', p_pet_id, v_ks.asset_id, v_ks.title, v_ks.story, v_ks.shelf_slot)
    ON CONFLICT (room_id, collectible_id) DO NOTHING;
    v_keepsake := true;
  END IF;

  INSERT INTO public.pet_care_logs (room_id, pet_id, actor_player_key, action_type, bond_delta, recipe_id)
  VALUES (v_auth.room_id, p_pet_id, v_auth.player_key, 'feed', v_gain, p_recipe_id);

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'feed_pet', p_action_id,
    jsonb_build_object('petId', p_pet_id, 'recipeId', p_recipe_id, 'bondGain', v_gain));

  UPDATE public.rooms
  SET last_care_at = now(),
      state_version = state_version + 1,
      updated_at = now(),
      stats = jsonb_set(stats, '{petGiftPityCounter}', to_jsonb(v_pity))
  WHERE id = v_auth.room_id;

  RETURN jsonb_build_object(
    'snapshot', public._sh_build_snapshot(v_auth.room_id),
    'bondGain', v_gain,
    'hadTurnBonus', v_turn,
    'droppedIngredient', v_drop,
    'keepsakeUnlocked', v_keepsake
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_rename_pet(
  p_pet_id text,
  p_custom_name text,
  p_memo text,
  p_action_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_clean_name text := NULLIF(left(trim(COALESCE(p_custom_name, '')), 24), '');
  v_clean_memo text := left(trim(COALESCE(p_memo, '')), 80);
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  UPDATE public.room_pets
  SET custom_name = v_clean_name,
      memo = v_clean_memo,
      renamed_by = v_auth.player_key,
      renamed_at = now()
  WHERE room_id = v_auth.room_id AND pet_id = p_pet_id AND unlocked_at IS NOT NULL;

  IF v_clean_name IS NOT NULL THEN
    PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'pet_renamed', p_action_id,
      jsonb_build_object('petId', p_pet_id, 'newName', v_clean_name));
  END IF;

  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  RETURN public._sh_build_snapshot(v_auth.room_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_clean_dust(p_dust_id text, p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_garden public.garden_state%ROWTYPE;
  v_filtered jsonb;
  v_changed boolean;
  v_rescued boolean := false;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;

  SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb) INTO v_filtered
  FROM jsonb_array_elements(COALESCE(v_garden.dust_bunnies, '[]'::jsonb)) AS elem
  WHERE elem->>'id' <> p_dust_id;

  v_changed := (jsonb_array_length(v_filtered) < jsonb_array_length(COALESCE(v_garden.dust_bunnies, '[]'::jsonb)));
  IF v_changed THEN
    UPDATE public.garden_state SET dust_bunnies = v_filtered, updated_at = now() WHERE room_id = v_auth.room_id;
    PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'clean_dust', p_action_id, jsonb_build_object('dustId', p_dust_id));
    v_rescued := public._sh_check_and_complete_rescue(v_auth.room_id, v_auth.player_key, p_action_id);
    UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  END IF;

  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'changed', v_changed, 'rescueTriggered', v_rescued);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_water_herbs(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_garden public.garden_state%ROWTYPE;
  v_rescued boolean := false;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;

  IF v_garden.herb_status <> 'thirsty' THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'changed', false, 'rescueTriggered', false);
  END IF;

  UPDATE public.garden_state
  SET herb_status = 'healthy', herb_next_harvest_at = now() + interval '12 hours', updated_at = now()
  WHERE room_id = v_auth.room_id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'water_herbs', p_action_id, '{}'::jsonb);
  v_rescued := public._sh_check_and_complete_rescue(v_auth.room_id, v_auth.player_key, p_action_id);
  UPDATE public.rooms SET state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;

  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'changed', true, 'rescueTriggered', v_rescued);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_harvest_herbs(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_garden public.garden_state%ROWTYPE;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  PERFORM 1 FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;
  SELECT * INTO v_garden FROM public.garden_state WHERE room_id = v_auth.room_id;

  IF v_garden.herb_status <> 'harvestable' THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'harvested', false);
  END IF;

  UPDATE public.inventory SET quantity = quantity + 1, updated_at = now()
  WHERE room_id = v_auth.room_id AND ingredient_id = 'ing_rare_herb';

  UPDATE public.garden_state
  SET herb_status = 'healthy', herb_next_harvest_at = now() + interval '12 hours', updated_at = now()
  WHERE room_id = v_auth.room_id;

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'harvested', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_trigger_both_online(p_action_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_auth record;
  v_room public.rooms%ROWTYPE;
  v_last_ms bigint;
  v_now_ms bigint := (extract(epoch FROM now()) * 1000)::bigint;
  v_ms boolean := false;
BEGIN
  SELECT * INTO v_auth FROM public._sh_resolve_actor();
  SELECT * INTO v_room FROM public.rooms WHERE id = v_auth.room_id FOR UPDATE;

  v_last_ms := (v_room.stats->>'lastBothOnlineAt')::bigint;
  IF v_last_ms IS NOT NULL AND (v_now_ms - v_last_ms) < 300000 THEN
    RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'triggered', false, 'milestoneUnlocked', false);
  END IF;

  UPDATE public.rooms
  SET stats = jsonb_set(
        jsonb_set(stats, '{totalBothOnlineCount}', to_jsonb(COALESCE((stats->>'totalBothOnlineCount')::int, 0) + 1)),
        '{lastBothOnlineAt}', to_jsonb(v_now_ms)
      ),
      state_version = state_version + 1,
      updated_at = now()
  WHERE id = v_auth.room_id;

  PERFORM public._sh_append_event(v_auth.room_id, v_auth.player_key, 'both_online', p_action_id, '{}'::jsonb);
  v_ms := public._sh_grant_milestone(v_auth.room_id, 'first_both_online', v_auth.player_key, p_action_id);

  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'triggered', true, 'milestoneUnlocked', v_ms);
END;
$$;

-- ----------------------------------------------------------------------------
-- Least-Privilege Function Grants (Revoke PUBLIC; Admin functions stay Admin-Only!)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._sh_hash_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_resolve_actor() FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_append_event(uuid, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_grant_milestone(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_unlock_pet_if_locked(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_evaluate_pet_unlocks(uuid, text, text, text, boolean, boolean, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_ensure_baskets(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_sync_world_for_now(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_check_and_complete_rescue(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._sh_build_snapshot(uuid) FROM PUBLIC;

-- Admin helpers: NEVER grant to anon or authenticated!
REVOKE ALL ON FUNCTION public.admin_create_shared_home(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_rotate_invite(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_revoke_device(uuid) FROM PUBLIC, anon, authenticated;

-- Client RPCs: grant strictly to authenticated (anonymous sign-ins receive the authenticated role)
REVOKE ALL ON FUNCTION public.preview_invite(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.redeem_invite(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_seat() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_my_device() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_room_snapshot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_record_enter_home() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_mark_events_read(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_claim_basket(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_cook_dish(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_place_attracting_dish(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_start_relay(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_collect_relay(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_leave_meal(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_claim_meal(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_post_note(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_reply_rescue_stamp(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_mark_note_read(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_pat_pet(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_feed_pet(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_rename_pet(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_clean_dust(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_water_herbs(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_harvest_herbs(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_trigger_both_online(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.preview_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_invite(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_seat() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_my_device() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_room_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_record_enter_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_events_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_claim_basket(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_cook_dish(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_place_attracting_dish(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_start_relay(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_collect_relay(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_leave_meal(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_claim_meal(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_post_note(text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reply_rescue_stamp(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_note_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_pat_pet(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_feed_pet(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_rename_pet(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_clean_dust(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_water_herbs(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_harvest_herbs(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_trigger_both_online(text) TO authenticated;

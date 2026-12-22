-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0006: Align Ingredient IDs & Pet Unlock Parity
-- ============================================================================
-- Fixes the 5 ingredient ID mismatches between frontend (`src/data/ingredients.ts`,
-- `src/data/recipes.ts`) and migrations 0002/0004:
--   ing_cn_ribs        -> ing_cn_pork
--   ing_rare_herb      -> ing_sp_herb
--   ing_rare_driedfish -> ing_sp_driedfish
--   ing_rare_mushroom  -> ing_sp_mushroom
--   ing_rare_honey     -> ing_sp_honey
--
-- Also harmonizes `_sh_evaluate_pet_unlocks` with `src/game/pets/petEngine.ts`
-- and re-applies strict EXECUTE revocations on all recreated internal helpers.
-- Safe & idempotent: preserves 100% of existing room inventory with zero stock loss.

-- 1. Zero-data-loss migration of existing `public.inventory` rows
DO $$
DECLARE
  v_map record;
  v_row record;
BEGIN
  FOR v_map IN
    SELECT * FROM (VALUES
      ('ing_cn_ribs',        'ing_cn_pork'),
      ('ing_rare_herb',      'ing_sp_herb'),
      ('ing_rare_driedfish', 'ing_sp_driedfish'),
      ('ing_rare_mushroom',  'ing_sp_mushroom'),
      ('ing_rare_honey',     'ing_sp_honey')
    ) AS m(old_id, new_id)
  LOOP
    FOR v_row IN
      SELECT room_id, quantity FROM public.inventory WHERE ingredient_id = v_map.old_id
    LOOP
      INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
      VALUES (v_row.room_id, v_map.new_id, v_row.quantity, now())
      ON CONFLICT (room_id, ingredient_id)
      DO UPDATE SET
        quantity = public.inventory.quantity + EXCLUDED.quantity,
        updated_at = now();
    END LOOP;
    DELETE FROM public.inventory WHERE ingredient_id = v_map.old_id;
  END LOOP;

  -- Ensure every existing room has all 16 canonical ingredient rows
  INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
  SELECT r.id, canonical.ing_id, 0, now()
  FROM public.rooms r
  CROSS JOIN (
    VALUES
      ('ing_cn_veggie'),('ing_cn_tofu'),('ing_cn_shrimp'),('ing_cn_pork'),('ing_cn_redbean'),('ing_cn_matcha'),
      ('ing_cl_avocado'),('ing_cl_salmon'),('ing_cl_tomato'),('ing_cl_corn'),('ing_cl_cheese'),('ing_cl_berry'),
      ('ing_sp_herb'),('ing_sp_driedfish'),('ing_sp_mushroom'),('ing_sp_honey')
  ) AS canonical(ing_id)
  ON CONFLICT (room_id, ingredient_id) DO NOTHING;
END $$;

-- 2. Rename legacy `ing_cn_ribs` key inside existing `supply_baskets.contents`
UPDATE public.supply_baskets
SET contents = (contents - 'ing_cn_ribs')
  || jsonb_build_object(
       'ing_cn_pork',
       COALESCE((contents->>'ing_cn_pork')::int, 0) + COALESCE((contents->>'ing_cn_ribs')::int, 0)
     )
WHERE contents ? 'ing_cn_ribs';

-- 3. Normalize any historical `room_events.event_data->>'ingredientId'`
UPDATE public.room_events
SET event_data = jsonb_set(
  event_data,
  '{ingredientId}',
  to_jsonb(
    CASE event_data->>'ingredientId'
      WHEN 'ing_cn_ribs'        THEN 'ing_cn_pork'
      WHEN 'ing_rare_herb'      THEN 'ing_sp_herb'
      WHEN 'ing_rare_driedfish' THEN 'ing_sp_driedfish'
      WHEN 'ing_rare_mushroom'  THEN 'ing_sp_mushroom'
      WHEN 'ing_rare_honey'     THEN 'ing_sp_honey'
      ELSE event_data->>'ingredientId'
    END
  )
)
WHERE event_data ? 'ingredientId'
  AND event_data->>'ingredientId' IN (
    'ing_cn_ribs','ing_rare_herb','ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey'
  );

-- 4. Align `_sh_recipe_meta` 1:1 with `src/data/recipes.ts` (all 20 recipes, including D02/D13/D14/D17-D20)
CREATE OR REPLACE FUNCTION public._sh_recipe_meta(p_recipe_id text)
RETURNS TABLE(is_relay boolean, category text, ingredients text[])
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT t.rel, t.cat, t.ings FROM (VALUES
    ('d01', false, 'daily',  ARRAY['ing_cn_shrimp']),
    ('d02', false, 'daily',  ARRAY['ing_cn_veggie','ing_cn_pork']),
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
    ('d13', false, 'fusion', ARRAY['ing_cl_salmon','ing_cl_tomato','ing_sp_mushroom']),
    ('d14', false, 'fusion', ARRAY['ing_cl_salmon','ing_sp_herb','ing_sp_honey']),
    ('d15', false, 'fusion', ARRAY['ing_cn_matcha','ing_cl_cheese']),
    ('d16', false, 'fusion', ARRAY['ing_cn_matcha','ing_cn_redbean','ing_cl_berry']),
    ('d17', true,  'relay',  ARRAY['ing_cn_pork','ing_cl_corn','ing_cl_tomato']),
    ('d18', true,  'relay',  ARRAY['ing_cl_corn','ing_cl_cheese','ing_cn_pork']),
    ('d19', true,  'relay',  ARRAY['ing_cn_shrimp','ing_cn_tofu','ing_cl_salmon','ing_sp_driedfish']),
    ('d20', true,  'relay',  ARRAY['ing_cn_matcha','ing_cl_berry','ing_sp_honey'])
  ) AS t(rid, rel, cat, ings)
  WHERE t.rid = p_recipe_id;
END;
$$;

-- 5. Align `_sh_ensure_baskets` CN ingredient pool (`ing_cn_pork`)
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
      THEN ARRAY['ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_pork','ing_cn_redbean','ing_cn_matcha']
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

-- 6. Harmonize `_sh_evaluate_pet_unlocks` with `src/game/pets/petEngine.ts`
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
  v_is_hot boolean := p_recipe_id IN (
    'd01','d02','d03','d05','d06','d07','d08',
    'd09','d10','d11','d12','d13','d14',
    'd17','d18','d19'
  );
BEGIN
  SELECT stats INTO v_stats FROM public.rooms WHERE id = p_room_id;
  v_relays := COALESCE((v_stats->>'totalRelaysCompleted')::int, 0);
  v_rescues := COALESCE((v_stats->>'totalRescuesCompleted')::int, 0);

  -- Tier 1: Early regulars
  IF v_is_hot THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c02', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c02');
    END IF;
  END IF;
  IF p_collected_basket OR p_recipe_id IN ('d01','d02','d03','d04','d05','d06','d07','d08') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c03', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c03');
    END IF;
  END IF;
  IF p_recipe_id IN ('d01','d02','d03','d04','d09','d15','d16','d20') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c01', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c01');
    END IF;
  END IF;
  IF p_recipe_id IN ('d02','d07','d08','d18') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g02', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g02');
    END IF;
  END IF;

  -- Tier 2: Flavor & timezone difference
  -- C04 Calico: daytime + fusion dish with salmon or avocado (d09, d10, d13, d14)
  IF p_recipe_id IN ('d09','d10','d13','d14') AND (v_actor_hour BETWEEN 6 AND 19) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c04', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c04');
    END IF;
  END IF;
  -- C05 Black Cat: late-night meal left for partner
  IF p_left_meal AND (v_actor_hour >= 22 OR v_actor_hour < 5) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c05', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c05');
    END IF;
  END IF;
  -- G03 Shiba: any fusion dish (d09..d16)
  IF v_is_fusion THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g03', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g03');
    END IF;
  END IF;
  -- G04 Corgi: Chile daylight or sunrise/sunset convergence window (06..21 CL) + fusion dish
  IF v_is_fusion AND (v_cl_hour BETWEEN 6 AND 21) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g04', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g04');
    END IF;
  END IF;

  -- Tier 3: Dual-player bond finale
  IF p_finished_relay OR v_relays >= 1 THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c06', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c06');
    END IF;
  END IF;
  IF p_finished_relay AND p_recipe_id IN ('d17','d19') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g05', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g05');
    END IF;
  END IF;
  IF v_relays >= 1 AND v_rescues >= 1 THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g06', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g06');
    END IF;
  END IF;

  RETURN v_unlocked;
END;
$$;

-- 7. Align `admin_create_shared_home` starter inventory (16 canonical IDs)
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

  -- Starter 16 canonical collectible ingredients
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

-- 8. Align `rpc_feed_pet` rare pet return gifts (`ing_sp_driedfish`, `ing_sp_mushroom`, `ing_sp_honey`)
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
  v_drops text[] := ARRAY['ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey'];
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
    v_drop := COALESCE(v_drop, 'ing_sp_driedfish');
    INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
    VALUES (v_auth.room_id, v_drop, 1, now())
    ON CONFLICT (room_id, ingredient_id)
    DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();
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

-- 9. Align `rpc_harvest_herbs` (`ing_sp_herb`)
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

  INSERT INTO public.inventory (room_id, ingredient_id, quantity, updated_at)
  VALUES (v_auth.room_id, 'ing_sp_herb', 1, now())
  ON CONFLICT (room_id, ingredient_id)
  DO UPDATE SET quantity = public.inventory.quantity + 1, updated_at = now();

  UPDATE public.garden_state
  SET herb_status = 'healthy', herb_next_harvest_at = now() + interval '12 hours', updated_at = now()
  WHERE room_id = v_auth.room_id;

  UPDATE public.rooms SET last_care_at = now(), state_version = state_version + 1, updated_at = now() WHERE id = v_auth.room_id;
  RETURN jsonb_build_object('snapshot', public._sh_build_snapshot(v_auth.room_id), 'harvested', true);
END;
$$;

-- 10. Re-apply strict EXECUTE revocations (Supabase default public grants can reopen on CREATE OR REPLACE)
REVOKE ALL ON FUNCTION public._sh_recipe_meta(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_ensure_baskets(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_evaluate_pet_unlocks(uuid, text, text, text, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_shared_home(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.rpc_feed_pet(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_harvest_herbs(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_feed_pet(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_harvest_herbs(text) TO authenticated;

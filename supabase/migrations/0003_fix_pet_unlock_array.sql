-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Migration 0003: Fix text[] array_append in _sh_evaluate_pet_unlocks
-- ============================================================================
-- Replaces ambiguous `v_unlocked || 'pet_id'` with explicit `array_append(v_unlocked, 'pet_id')`.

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

  -- Tier 2
  IF p_recipe_id IN ('d05','d06','d09','d10','d13','d14') AND (v_actor_hour BETWEEN 6 AND 19) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c04', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c04');
    END IF;
  END IF;
  IF p_left_meal AND (v_actor_hour >= 22 OR v_actor_hour < 5) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'c05', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'c05');
    END IF;
  END IF;
  IF p_recipe_id IN ('d09','d10','d11','d12','d13') THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g03', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g03');
    END IF;
  END IF;
  IF v_is_fusion AND (v_cl_hour BETWEEN 7 AND 19) THEN
    IF public._sh_unlock_pet_if_locked(p_room_id, 'g04', p_actor, p_action_id) THEN
      v_unlocked := array_append(v_unlocked, 'g04');
    END IF;
  END IF;

  -- Tier 3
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

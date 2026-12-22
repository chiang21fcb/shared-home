-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Automated PostgreSQL RLS & Invariant Verification
-- ============================================================================
-- Runs inside a transaction and ROLLS BACK completely so it leaves zero test data!
-- Execute in Supabase SQL Editor after running migrations 0001 and 0002.

BEGIN;

DO $$
DECLARE
  v_room record;
  v_uid_cn uuid := gen_random_uuid();
  v_uid_cl uuid := gen_random_uuid();
  v_uid_stranger uuid := gen_random_uuid();
  v_res jsonb;
  v_cnt int;
  v_basket_id text;
  v_cn_dev_id uuid;
BEGIN
  -- 1. Provision isolated test room with hashed invites
  SELECT * INTO v_room FROM public.admin_create_shared_home('SQL Test Room');
  ASSERT v_room.room_id IS NOT NULL, 'Room creation failed';
  ASSERT v_room.cn_invite_token LIKE 'cn_%', 'CN token format invalid';
  ASSERT v_room.cl_invite_token LIKE 'cl_%', 'CL token format invalid';

  -- Confirm canonical 16 ingredient IDs (zero legacy ing_cn_ribs / ing_rare_*)
  SELECT count(*) INTO v_cnt
  FROM public.inventory
  WHERE room_id = v_room.room_id
    AND ingredient_id IN ('ing_cn_ribs','ing_rare_herb','ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey');
  ASSERT v_cnt = 0, 'LEGACY INGREDIENT ID FOUND IN INVENTORY!';

  SELECT count(*) INTO v_cnt
  FROM public.inventory
  WHERE room_id = v_room.room_id
    AND ingredient_id IN ('ing_cn_pork','ing_sp_herb','ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey');
  ASSERT v_cnt = 5, 'CANONICAL INGREDIENT IDS MISSING FROM INVENTORY!';

  -- Confirm raw token is NEVER stored in room_invites
  SELECT count(*) INTO v_cnt FROM public.room_invites WHERE token_digest = v_room.cn_invite_token;
  ASSERT v_cnt = 0, 'SECURITY FAIL: raw invite token stored in DB!';

  -- 2. Simulate Stranger (authenticated anonymous user NOT bound to room)
  PERFORM set_config('request.jwt.claim.sub', v_uid_stranger::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.rooms;
  ASSERT v_cnt = 0, 'RLS FAIL: Stranger could read rooms!';

  SELECT count(*) INTO v_cnt FROM public.room_invites;
  ASSERT v_cnt = 0, 'RLS FAIL: Stranger could read room_invites!';

  SELECT count(*) INTO v_cnt FROM public.notes;
  ASSERT v_cnt = 0, 'RLS FAIL: Stranger could read notes!';

  -- Stranger calling protected RPC must fail
  BEGIN
    PERFORM public.get_room_snapshot();
    RAISE EXCEPTION 'SECURITY FAIL: Stranger called get_room_snapshot!';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%DEVICE_NOT_BOUND_OR_REVOKED%', 'Unexpected stranger error: ' || SQLERRM;
  END;

  -- 3. Bind CN & CL anonymous users via respective invite tokens
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.redeem_invite(v_room.cn_invite_token, 'test-cn');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'playerId' = 'cn', 'CN redeem failed';
  v_cn_dev_id := (v_res->>'deviceId')::uuid;

  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.redeem_invite(v_room.cl_invite_token, 'test-cl');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'playerId' = 'cl', 'CL redeem failed';

  -- 4. Test Idempotency & Single-Claim Basket Protection
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  SELECT id INTO v_basket_id FROM public.supply_baskets WHERE room_id = v_room.room_id AND owner_player_key = 'cn' LIMIT 1;
  ASSERT v_basket_id IS NOT NULL, 'Morning basket missing';

  v_res := public.rpc_claim_basket(v_basket_id, 'act_basket_1');
  ASSERT (v_res->>'claimed')::boolean = true, 'First claim failed';

  -- Duplicate action_id MUST NOT double-claim
  v_res := public.rpc_claim_basket(v_basket_id, 'act_basket_1');
  ASSERT (v_res->>'claimed')::boolean = false, 'Idempotency failed on duplicate basket action_id!';

  -- Partner trying to claim already-claimed basket MUST fail
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.rpc_claim_basket(v_basket_id, 'act_basket_2');
  ASSERT (v_res->>'claimed')::boolean = false, 'Double claim by partner was allowed!';

  -- 5. Direct client UPDATE on inventory MUST be blocked by RLS
  BEGIN
    UPDATE public.inventory SET quantity = 999 WHERE room_id = v_room.room_id;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    ASSERT v_cnt = 0, 'RLS FAIL: Direct client UPDATE modified inventory!';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  -- 6. Aligned Recipes (D02, D13, D14, D17-D20) & Herb Harvest + Relay Pot Guard!
  RESET ROLE;
  UPDATE public.inventory SET quantity = 5 WHERE room_id = v_room.room_id;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);

  -- Verify herb harvest increments ing_sp_herb
  v_res := public.rpc_harvest_herbs('act_herb_1');
  ASSERT (v_res->>'harvested')::boolean = true, 'Herb harvest failed';
  ASSERT COALESCE((v_res->'snapshot'->'inventory'->>'ing_sp_herb')::int, 0) = 6, 'ing_sp_herb did not increment to 6!';

  -- Verify all 3 previously mismatched normal recipes (D02, D13, D14) cook cleanly!
  v_res := public.rpc_cook_dish('d02', 'act_cook_d02');
  ASSERT (v_res->>'ok')::boolean = true, 'Cooking D02 (ing_cn_pork) failed: ' || COALESCE(v_res->>'reason', '');
  v_res := public.rpc_cook_dish('d13', 'act_cook_d13');
  ASSERT (v_res->>'ok')::boolean = true, 'Cooking D13 (ing_sp_mushroom) failed: ' || COALESCE(v_res->>'reason', '');
  v_res := public.rpc_cook_dish('d14', 'act_cook_d14');
  ASSERT (v_res->>'ok')::boolean = true, 'Cooking D14 (ing_sp_herb + ing_sp_honey) failed: ' || COALESCE(v_res->>'reason', '');

  -- Verify relay recipe D17 (ing_cn_pork) & initiator self-collect block
  v_res := public.rpc_start_relay('d17', 'act_relay_start_1');
  ASSERT (v_res->>'ok')::boolean = true, 'Relay D17 start failed';

  -- Advance ready_at in test DB so pot is ready
  RESET ROLE;
  UPDATE public.cooking_jobs SET ready_at = now() - interval '1 minute', status = 'warming' WHERE room_id = v_room.room_id;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_collect_relay('act_relay_self');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'reason' = 'cannot_self_collect', 'Initiator self-collect was NOT blocked!';

  -- CL partner CAN collect exactly once!
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.rpc_collect_relay('act_relay_cl_1');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'recipeId' = 'd17', 'Partner relay collect failed';

  v_res := public.rpc_collect_relay('act_relay_cl_2');
  ASSERT (v_res->>'ok')::boolean = false, 'Relay collected twice!';

  -- Also verify 4-ingredient relay D19 (ing_sp_driedfish) starts cleanly!
  v_res := public.rpc_start_relay('d19', 'act_relay_d19_start');
  ASSERT (v_res->>'ok')::boolean = true, 'Relay D19 (4-ingredient w/ ing_sp_driedfish) failed: ' || COALESCE(v_res->>'reason', '');

  -- 7. Revoke CN device -> CN immediately blocked from protected RPCs!
  RESET ROLE;
  ASSERT public.admin_revoke_device(v_cn_dev_id) = true, 'Revoke failed';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  BEGIN
    PERFORM public.get_room_snapshot();
    RAISE EXCEPTION 'SECURITY FAIL: Revoked device accessed room!';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%DEVICE_NOT_BOUND_OR_REVOKED%', 'Unexpected revoked error: ' || SQLERRM;
  END;

  RAISE NOTICE 'ALL RLS, INVITE, IDEMPOTENCY, RELAY & REVOCATION TESTS PASSED!';
END $$;

ROLLBACK;

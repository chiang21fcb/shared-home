-- ============================================================================
-- 晨暮小家 · Casa Mañana — V2.2.1 Cloud DB Verification Suite (BEGIN..ROLLBACK)
-- ============================================================================
-- STATUS: STATIC DRAFT — NOT EXECUTED LOCALLY
-- Local workspace lacks `psql`, `docker`, `supabase` CLI, and `deno`.
-- Run manually ONLY against an isolated STAGING PostgreSQL/Supabase instance
-- after applying migrations `0001..0015`. Entire suite runs inside a single
-- `BEGIN; ... ROLLBACK;` transaction and leaves zero residual test data.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_room_id uuid;
  v_cn_token text;
  v_cl_token text;
  v_other_room_id uuid;
  v_other_cn_token text;
  v_other_cl_token text;
  v_uid_cn uuid := gen_random_uuid();
  v_uid_cl uuid := gen_random_uuid();
  v_uid_stranger uuid := gen_random_uuid();
  v_uid_revoked uuid := gen_random_uuid();
  v_cn_device_id uuid;
  v_res jsonb;
  v_snap jsonb;
  v_pack_cn uuid;
  v_pack_cl uuid;
  v_gift_id uuid;
  v_stock_id uuid;
  v_run_id uuid;
  v_slot_ver integer;
  v_err text;
  v_cnt bigint;
  v_ok boolean;
BEGIN
  -- --------------------------------------------------------------------------
  -- Setup: provision two isolated staging rooms via service-level function
  -- --------------------------------------------------------------------------
  SELECT room_id, cn_invite_token, cl_invite_token
    INTO v_room_id, v_cn_token, v_cl_token
    FROM public.admin_create_shared_home('Staging Test Home A');

  SELECT room_id, cn_invite_token, cl_invite_token
    INTO v_other_room_id, v_other_cn_token, v_other_cl_token
    FROM public.admin_create_shared_home('Staging Test Home B');

  -- Helper: bind cn & cl via redeem_invite as authenticated simulated JWTs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cn::text, 'role', 'authenticated')::text, true);
  v_res := public.redeem_invite(v_cn_token, 'staging-cn');
  IF NOT COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'SETUP_CN_REDEEM_FAILED: %', v_res;
  END IF;
  v_cn_device_id := (v_res->>'deviceId')::uuid;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cl::text, 'role', 'authenticated')::text, true);
  v_res := public.redeem_invite(v_cl_token, 'staging-cl');
  IF NOT COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'SETUP_CL_REDEEM_FAILED: %', v_res;
  END IF;

  -- Bind & immediately revoke a second CN device to test revoked-device denial
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_revoked::text, 'role', 'authenticated')::text, true);
  v_res := public.redeem_invite(v_cn_token, 'staging-cn-revoked');
  IF COALESCE((v_res->>'ok')::boolean, false) THEN
    PERFORM public.revoke_my_device();
  END IF;

  -- --------------------------------------------------------------------------
  -- Matrix 1: Privilege & Function Revocation Checks (`anon`, `authenticated`)
  -- --------------------------------------------------------------------------
  IF has_function_privilege('anon', 'public.rpc_get_room_snapshot_v221()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: anon can execute rpc_get_room_snapshot_v221';
  END IF;
  IF has_function_privilege('anon', 'public._sh_build_snapshot_v221(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: anon can execute _sh_build_snapshot_v221';
  END IF;
  IF has_function_privilege('authenticated', 'public._sh_build_snapshot_v221(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated can execute _sh_build_snapshot_v221';
  END IF;
  IF has_function_privilege('authenticated', 'public._sh_check_receipt(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated can execute _sh_check_receipt';
  END IF;
  IF has_function_privilege('authenticated', 'public.service_finalize_catch_verification(uuid,text,integer,integer,integer,integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated can execute service_finalize_catch_verification';
  END IF;
  IF has_function_privilege('authenticated', 'public.admin_create_shared_home(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated can execute admin_create_shared_home';
  END IF;
  IF has_table_privilege('authenticated', 'public.card_pack_private', 'SELECT')
     OR has_table_privilege('authenticated', 'public.secret_gift_private', 'SELECT')
     OR has_table_privilege('authenticated', 'public.stocking_item_private', 'SELECT')
     OR has_table_privilege('authenticated', 'public.series_cards', 'SELECT')
     OR has_table_privilege('authenticated', 'public.pet_candidates', 'SELECT')
     OR has_table_privilege('authenticated', 'public.action_receipts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.room_invites', 'SELECT') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated has direct SELECT on private/internal table';
  END IF;
  IF has_column_privilege('authenticated', 'public.game_runs', 'replay_inputs', 'SELECT') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated can SELECT game_runs.replay_inputs';
  END IF;
  IF has_table_privilege('authenticated', 'public.room_slots', 'INSERT')
     OR has_table_privilege('authenticated', 'public.room_slots', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.room_slots', 'DELETE') THEN
    RAISE EXCEPTION 'PRIV_LEAK: authenticated has direct write grant on room_slots';
  END IF;

  -- Realtime publication strictly limited to public.rooms
  SELECT count(*) INTO v_cnt
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename <> 'rooms';
  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'REALTIME_LEAK: non-rooms table published in supabase_realtime';
  END IF;

  -- --------------------------------------------------------------------------
  -- Matrix 2: Stranger & Revoked Device Denial
  -- --------------------------------------------------------------------------
  SET LOCAL ROLE authenticated;

  -- Unbound authenticated stranger must fail snapshot & writes
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_stranger::text, 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN
    PERFORM public.rpc_get_room_snapshot_v221();
  EXCEPTION WHEN OTHERS THEN
    v_ok := true;
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'SECURITY_FAIL: unbound stranger accessed rpc_get_room_snapshot_v221';
  END IF;

  -- Revoked device must fail snapshot & writes
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_revoked::text, 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN
    PERFORM public.rpc_get_room_snapshot_v221();
  EXCEPTION WHEN OTHERS THEN
    v_ok := true;
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'SECURITY_FAIL: revoked device accessed rpc_get_room_snapshot_v221';
  END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- Scenario A: V1 Compat Snapshot & Backend Capabilities (cn)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cn::text, 'role', 'authenticated')::text, true);
  v_res := public.rpc_get_backend_capabilities();
  IF (v_res->>'schemaVersion')::int <> 4
     OR (v_res->>'rpcContractVersion') <> '2.2.1'
     OR NOT (v_res->>'supportsV221')::boolean
     OR NOT (v_res->>'requiredTablesPresent')::boolean
     OR NOT (v_res->>'catchVerifierEnabled')::boolean THEN
    RAISE EXCEPTION 'CAPABILITY_CHECK_FAILED: %', v_res;
  END IF;

  v_snap := public.get_room_snapshot();
  IF (v_snap->>'roomId')::uuid <> v_room_id THEN
    RAISE EXCEPTION 'V1_COMPAT_SNAPSHOT_MISMATCH: %', v_snap->>'roomId';
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario B: V2.2.1 Starter G01 Naming Lock & `last_adoption_at`
  -- --------------------------------------------------------------------------
  v_snap := public.rpc_get_room_snapshot_v221();
  IF NOT COALESCE((v_snap->>'pendingStarterNaming')::boolean, false) THEN
    RAISE EXCEPTION 'STARTER_NAMING_NOT_PENDING';
  END IF;
  IF (v_snap->'petPacing'->>'lastAdoptionAt') IS NOT NULL THEN
    RAISE EXCEPTION 'STARTER_LAST_ADOPTION_SHOULD_BE_NULL';
  END IF;
  v_res := public.rpc_claim_starter_naming('act_starter_cn_1');
  IF NOT (v_res->>'ok')::boolean OR (v_res->>'unlockedBy') <> 'cn' THEN
    RAISE EXCEPTION 'STARTER_CLAIM_CN_FAILED: %', v_res;
  END IF;
  -- Second seat cannot overwrite unlockedBy
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cl::text, 'role', 'authenticated')::text, true);
  v_res := public.rpc_claim_starter_naming('act_starter_cl_1');
  IF (v_res->>'claimed')::boolean THEN
    RAISE EXCEPTION 'STARTER_CLAIM_DOUBLE_SUCCEEDED: %', v_res;
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario C: Unopened Card Pack Privacy & Cross-Seat Idempotency Guard
  -- --------------------------------------------------------------------------
  SELECT id INTO v_pack_cn FROM public.card_packs WHERE room_id = v_room_id AND recipient_player_key = 'cn' AND kind = 'welcome';
  SELECT id INTO v_pack_cl FROM public.card_packs WHERE room_id = v_room_id AND recipient_player_key = 'cl' AND kind = 'welcome';

  -- Snapshot must mask cardId while unopened
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_snap->'packs') p
    WHERE (p->>'status') = 'unopened' AND (p->>'cardId') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'CARD_PACK_LEAK: unopened pack exposed cardId in snapshot';
  END IF;

  -- CL cannot reuse CN's action_id (ACTION_ID_ACTOR_MISMATCH)
  v_ok := false;
  BEGIN
    PERFORM public.rpc_claim_starter_naming('act_starter_cn_1');
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    v_ok := (v_err LIKE '%ACTION_ID_ACTOR_MISMATCH%');
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'IDEMPOTENCY_CROSS_SEAT_GUARD_FAILED: %', v_err;
  END IF;

  -- CL cannot open CN's unopened welcome pack
  v_res := public.rpc_open_pack(v_pack_cn, 'act_cl_steal_cn_pack');
  IF COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'PACK_PRIVACY_FAIL: cl opened cn pack';
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario D: Concurrent `slot_version` Conflict Guard
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cn::text, 'role', 'authenticated')::text, true);
  v_res := public.rpc_open_pack(v_pack_cn, 'act_cn_open_welcome');
  IF NOT (v_res->>'ok')::boolean THEN
    RAISE EXCEPTION 'CN_OPEN_WELCOME_FAILED: %', v_res;
  END IF;
  SELECT slot_version INTO v_slot_ver FROM public.room_slots WHERE room_id = v_room_id AND slot_id = 'cabinet_top';
  v_res := public.rpc_place_good('cabinet_top', 'home_moon_lamp', v_slot_ver, 'act_place_lamp_1');
  IF NOT (v_res->>'ok')::boolean THEN
    RAISE EXCEPTION 'PLACE_GOOD_FAILED: %', v_res;
  END IF;
  -- Stale version must fail with conflictSlot
  v_res := public.rpc_store_good('cabinet_top', v_slot_ver, 'act_store_lamp_stale');
  IF COALESCE((v_res->>'ok')::boolean, false) OR (v_res->'conflictSlot') IS NULL THEN
    RAISE EXCEPTION 'SLOT_VERSION_CONFLICT_NOT_CAUGHT: %', v_res;
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario E: Secret Gift Privacy, Owner-Only Drafts & Non-Negative Checks
  -- --------------------------------------------------------------------------
  v_res := public.rpc_start_christmas_season('act_start_xmas');
  IF NOT (v_res->>'ok')::boolean THEN
    RAISE EXCEPTION 'START_XMAS_FAILED: %', v_res;
  END IF;
  v_res := public.rpc_save_secret_gift_draft(
    '{"giftType":"gift_bear","wrapId":"wrap_ruby","note":"secret draft for cl"}'::jsonb,
    'act_cn_draft'
  );
  -- CL snapshot must NOT see CN's draft
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cl::text, 'role', 'authenticated')::text, true);
  v_snap := public.rpc_get_room_snapshot_v221();
  IF (v_snap->'christmas'->'giftDrafts'->'cn') IS NOT NULL
     AND jsonb_typeof(v_snap->'christmas'->'giftDrafts'->'cn') <> 'null' THEN
    RAISE EXCEPTION 'SECRET_DRAFT_LEAK: cl saw cn draft';
  END IF;

  -- CN sends secret gift; neither snapshot exposes giftType/note before opening
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cn::text, 'role', 'authenticated')::text, true);
  v_res := public.rpc_send_secret_gift('gift_bear', 'wrap_ruby', 'top secret hug', true, 'act_cn_send_gift');
  IF NOT (v_res->>'ok')::boolean THEN
    RAISE EXCEPTION 'SEND_GIFT_FAILED: %', v_res;
  END IF;
  SELECT id INTO v_gift_id FROM public.secret_gifts WHERE room_id = v_room_id AND sender_player_key = 'cn';
  v_snap := public.rpc_get_room_snapshot_v221();
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_snap->'christmas'->'gifts') g
    WHERE (g->>'id')::uuid = v_gift_id AND ((g->>'giftType') IS NOT NULL OR (g->>'note') <> '')
  ) THEN
    RAISE EXCEPTION 'SECRET_GIFT_LEAK: unopened gift exposed body in snapshot';
  END IF;
  -- Sender cannot open own gift
  v_res := public.rpc_open_secret_gift(v_gift_id, 'act_cn_peek_own_gift');
  IF COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'SECRET_GIFT_SENDER_OPENED';
  END IF;

  -- Non-negative festive material check
  v_ok := false;
  BEGIN
    UPDATE public.festive_pantry SET material_stock = -1 WHERE room_id = v_room_id;
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'CHECK_FAIL: negative festive material allowed';
  END IF;

  -- Canonical ingredient & retired card triggers (0015)
  v_ok := false;
  BEGIN
    INSERT INTO public.inventory (room_id, ingredient_id, quantity) VALUES (v_room_id, 'ing_cn_ribs', 1);
  EXCEPTION WHEN OTHERS THEN
    v_ok := (SQLERRM LIKE '%INVALID_INGREDIENT_ID%');
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'TRIGGER_FAIL: legacy ing_cn_ribs accepted';
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario F: Stocking Item Privacy
  -- --------------------------------------------------------------------------
  v_res := public.rpc_send_stocking_item('sample', 'cocoa', NULL, NULL, 'hidden cocoa note', 'act_cn_stock');
  IF NOT (v_res->>'ok')::boolean THEN
    RAISE EXCEPTION 'SEND_STOCKING_FAILED: %', v_res;
  END IF;
  SELECT id INTO v_stock_id FROM public.stocking_items WHERE room_id = v_room_id AND sender_player_key = 'cn' LIMIT 1;
  -- Sender cannot claim own stocking item
  v_res := public.rpc_claim_stocking_item(v_stock_id, 'act_cn_steal_stock');
  IF COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'STOCKING_PRIVACY_FAIL: sender claimed recipient stocking';
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario G: Catch Game Scheme B Authority Guard
  -- --------------------------------------------------------------------------
  v_res := public.rpc_start_catch_run(NULL, 'act_catch_start_1');
  IF NOT (v_res->>'ok')::boolean OR (v_res->>'seed')::bigint < 1 OR (v_res->>'seed')::bigint > 4294967295 THEN
    RAISE EXCEPTION 'CATCH_START_BAD_SEED: %', v_res;
  END IF;
  v_run_id := (v_res->>'runId')::uuid;

  -- Attempting to mark permanent_reward_granted = true while unverified must fail CHECK
  v_ok := false;
  BEGIN
    UPDATE public.game_runs SET permanent_reward_granted = true WHERE id = v_run_id;
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'CHECK_FAIL: unverified run received permanent_reward_granted';
  END IF;

  -- Fast submit (<44.5s) must fail server-elapsed check
  v_res := public.rpc_submit_catch_run(v_run_id, 100, 3, 5, 0, '[]'::jsonb, 'act_catch_too_fast');
  IF COALESCE((v_res->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'CATCH_ELAPSED_GUARD_FAILED';
  END IF;

  -- Simulate server elapsed 46s, submit unverified, then finalize via service role RPC
  UPDATE public.game_runs SET started_at = now() - interval '46 seconds' WHERE id = v_run_id;
  v_res := public.rpc_submit_catch_run(v_run_id, 180, 6, 9, 1, '[]'::jsonb, 'act_catch_submit_ok');
  IF NOT (v_res->>'ok')::boolean OR (v_res->>'authorityStatus') <> 'unverified' OR (v_res->>'starAwarded')::boolean THEN
    RAISE EXCEPTION 'CATCH_SUBMIT_NOT_UNVERIFIED: %', v_res;
  END IF;

  v_res := public.service_finalize_catch_verification(v_run_id, 'verified', 180, 6, 9, 1, NULL);
  IF NOT (v_res->>'ok')::boolean OR (v_res->'data'->'record'->>'authorityStatus') <> 'verified' THEN
    RAISE EXCEPTION 'CATCH_VERIFY_FAILED: %', v_res;
  END IF;

  -- Double finalize must reject cleanly
  v_res := public.service_finalize_catch_verification(v_run_id, 'rejected', 0, 0, 0, 0, 'REPLAY_DOUBLE');
  IF COALESCE((v_res->>'ok')::boolean, false) OR NOT COALESCE((v_res->'data'->>'alreadyDone')::boolean, false) THEN
    RAISE EXCEPTION 'CATCH_DOUBLE_FINALIZE_NOT_REJECTED: %', v_res;
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario H: V2.2.1 Pet Pacing Constraints
  -- --------------------------------------------------------------------------
  v_ok := false;
  BEGIN
    INSERT INTO public.pet_shared_daily_bond (room_id, pet_id, shanghai_day_key, bond_earned)
    VALUES (v_room_id, 'g01', '2026-12-26', 9);
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'CHECK_FAIL: pet_shared_daily_bond allowed > 8';
  END IF;

  -- --------------------------------------------------------------------------
  -- Scenario I: Room Isolation Check (Room A cannot see Room B rows)
  -- --------------------------------------------------------------------------
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_cn::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.room_slots WHERE room_id = v_other_room_id;
  IF v_cnt > 0 THEN
    RAISE EXCEPTION 'RLS_ROOM_ISOLATION_FAIL: cn read room B slots';
  END IF;
  RESET ROLE;

  RAISE NOTICE 'V2.2.1 staging SQL checks passed (rolling back transaction).';
END $$;

ROLLBACK;

-- ============================================================================
-- 晨暮小家 · Casa Mañana V2.2 — FUTURE DRAFT 0005: Permissions & Invariant Checks
-- ============================================================================
-- ============================================================================
-- >>>  STATIC DRAFT, NOT EXECUTED! REVIEW ONLY — DO NOT RUN AUTOMATICALLY  <<<
-- ============================================================================
-- Runs entirely inside `BEGIN; ... ROLLBACK;` so a future staging verification
-- leaves zero test rows behind. Assumes:
--   * V1 migrations `0001..0006` have been applied and verified.
--   * Drafts `0001_prereq_v21_tables.sql` .. `0004_v22_rls_and_realtime.sql`
--     have been reviewed and applied to a DISPOSABLE staging database.
-- Zero plaintext hardcoded tokens, zero hardcoded room IDs, zero DB resets.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_room record;
  v_uid_cn uuid := gen_random_uuid();
  v_uid_cl uuid := gen_random_uuid();
  v_uid_stranger uuid := gen_random_uuid();
  v_cn_dev_id uuid;
  v_res jsonb;
  v_snap jsonb;
  v_cnt int;
  v_gift_id uuid;
  v_pack_id uuid;
  v_stocking_id uuid;
  v_dish_id uuid;
  v_run_id uuid;
  v_ch_id uuid;
  v_star_amt int;
  v_secret_note text := 'CONFIDENTIAL_TEST_LETTER_ONLY_FOR_RECIPIENT';
  v_secret_pack_note text := 'CONFIDENTIAL_PACK_NOTE_DO_NOT_LEAK';
  v_secret_sock_note text := 'CONFIDENTIAL_STOCKING_NOTE_DO_NOT_LEAK';
BEGIN
  -- 0. Verify canonical 0006 ingredient IDs & Realtime publication invariant
  SELECT * INTO v_room FROM public.admin_create_shared_home('V2.2 Draft Test Room');
  ASSERT v_room.room_id IS NOT NULL, 'Room provisioning failed';

  SELECT count(*) INTO v_cnt FROM public.inventory
  WHERE room_id = v_room.room_id
    AND ingredient_id IN ('ing_cn_ribs','ing_rare_herb','ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey');
  ASSERT v_cnt = 0, 'PREREQ FAIL: Legacy ingredient IDs found (0006 not applied)';

  SELECT count(*) INTO v_cnt FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename <> 'rooms';
  ASSERT v_cnt = 0, 'REALTIME FAIL: Non-rooms table exposed in supabase_realtime';

  -- Confirm internal _sh_* helpers are revoked from anon & authenticated
  ASSERT has_function_privilege('authenticated', 'public._sh_build_snapshot_v22(uuid, text)', 'EXECUTE') = false,
    'SECURITY FAIL: authenticated can execute _sh_build_snapshot_v22';
  ASSERT has_function_privilege('anon', 'public._sh_build_snapshot_v22(uuid, text)', 'EXECUTE') = false,
    'SECURITY FAIL: anon can execute _sh_build_snapshot_v22';
  ASSERT has_function_privilege('authenticated', 'public._sh_try_award_tree_star_v22(uuid, text, text, text)', 'EXECUTE') = false,
    'SECURITY FAIL: authenticated can execute _sh_try_award_tree_star_v22';
  ASSERT has_function_privilege('authenticated', 'public._sh_check_receipt(uuid, text, text)', 'EXECUTE') = false,
    'SECURITY FAIL: authenticated can execute _sh_check_receipt';

  -- 1. Stranger Denial (unregistered authenticated user)
  PERFORM set_config('request.jwt.claim.sub', v_uid_stranger::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.secret_gifts;
  ASSERT v_cnt = 0, 'RLS FAIL: Stranger read secret_gifts';
  SELECT count(*) INTO v_cnt FROM public.game_runs;
  ASSERT v_cnt = 0, 'RLS FAIL: Stranger read game_runs';

  BEGIN
    PERFORM public.rpc_get_room_snapshot_v22();
    RAISE EXCEPTION 'SECURITY FAIL: Stranger called rpc_get_room_snapshot_v22';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%DEVICE_NOT_BOUND_OR_REVOKED%', 'Unexpected stranger error: ' || SQLERRM;
  END;

  -- 2. Bind CN & CL devices via generated hashed invites
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.redeem_invite(v_room.cn_invite_token, 'draft-cn');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'playerId' = 'cn', 'CN bind failed';
  v_cn_dev_id := (v_res->>'deviceId')::uuid;

  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.redeem_invite(v_room.cl_invite_token, 'draft-cl');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'playerId' = 'cl', 'CL bind failed';

  -- 3. Direct Client Writes & Private Table SELECTs MUST Be Denied
  BEGIN
    UPDATE public.cookie_jar_state SET cookie_count = 12 WHERE room_id = v_room.room_id;
    RAISE EXCEPTION 'RLS FAIL: Client wrote cookie_jar_state directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.star_ledger (room_id, season_id, source_key, kind, seat_player_key, amount)
    VALUES (v_room.room_id, 'christmas_01', 'hack', 'join', 'cl', 3);
    RAISE EXCEPTION 'RLS FAIL: Client inserted star_ledger directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.secret_gift_private;
    RAISE EXCEPTION 'PRIVACY FAIL: Client selected secret_gift_private directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.card_pack_private;
    RAISE EXCEPTION 'PRIVACY FAIL: Client selected card_pack_private directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.stocking_item_private;
    RAISE EXCEPTION 'PRIVACY FAIL: Client selected stocking_item_private directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.series_cards;
    RAISE EXCEPTION 'PRIVACY FAIL: Client selected series_cards directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- 4. Start Season + Unopened Secret Gift Privacy + Post-Season Claimability
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_start_christmas_season('act_v22_start_1');
  ASSERT (v_res->>'ok')::boolean = true AND (v_res->>'starsAwarded')::int = 3, 'Season start failed';

  -- Owner-only draft isolation
  RESET ROLE;
  INSERT INTO public.secret_gift_drafts (room_id, season_id, owner_player_key, gift_type, wrap_id, note)
  VALUES (v_room.room_id, 'christmas_01', 'cn', 'gift_bear', 'wrap_ruby', 'CN_DRAFT_ONLY');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  SELECT count(*) INTO v_cnt FROM public.secret_gift_drafts;
  ASSERT v_cnt = 0, 'PRIVACY FAIL: CL read CN gift draft!';

  -- CN sends secret gift
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_send_secret_gift('gift_bear', 'wrap_ruby', v_secret_note, true, 'act_gift_send_1');
  ASSERT (v_res->>'ok')::boolean = true, 'CN send gift failed';
  v_gift_id := (v_res->>'giftId')::uuid;

  -- Duplicate send by CN blocked
  v_res := public.rpc_send_secret_gift('gift_mug', 'wrap_mint', 'second', true, 'act_gift_send_2');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.giftAlreadySent', 'Duplicate gift allowed!';

  -- Check CL shared snapshot NEVER leaks unopened gift_type or note
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_snap := public.rpc_get_room_snapshot_v22();
  ASSERT v_snap::text NOT LIKE '%' || v_secret_note || '%', 'PRIVACY FAIL: Unopened gift note leaked in snapshot!';
  ASSERT v_snap::text NOT LIKE '%gift_bear%', 'PRIVACY FAIL: Unopened giftType leaked in snapshot!';

  -- Sender CN cannot open CL's gift
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_open_secret_gift(v_gift_id, 'act_gift_cn_steal');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.giftNotYours', 'Sender opened partner gift!';

  -- Advance season past 14-day UTC deadline
  RESET ROLE;
  UPDATE public.event_seasons SET ends_at = now() - interval '1 second' WHERE room_id = v_room.room_id;

  -- Post-season new send MUST fail `error.seasonEnded`
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.rpc_send_secret_gift('gift_starlight', 'wrap_ice', 'too late', true, 'act_gift_late');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.seasonEnded', 'Post-season gift send was allowed!';

  -- Post-season opening of ALREADY-SENT gift MUST STILL succeed for recipient!
  v_res := public.rpc_open_secret_gift(v_gift_id, 'act_gift_cl_open_1');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'giftType' = 'gift_bear' AND v_res->>'note' = v_secret_note,
    'Recipient failed to open gift post-season!';

  -- Duplicate open blocked with different action_id
  v_res := public.rpc_open_secret_gift(v_gift_id, 'act_gift_cl_open_2');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.giftAlreadyOpened', 'Gift opened twice!';

  -- Cross-seat action_id replay MUST raise ACTION_ID_ACTOR_MISMATCH
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  BEGIN
    PERFORM public.rpc_open_secret_gift(v_gift_id, 'act_gift_cl_open_1');
    RAISE EXCEPTION 'SECURITY FAIL: Cross-seat action_id replay allowed!';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%ACTION_ID_ACTOR_MISMATCH%', 'Unexpected cross-seat error: ' || SQLERRM;
  END;

  -- 5. Unopened Card Pack Privacy & Atomic Open
  RESET ROLE;
  INSERT INTO public.series_state (room_id, series_id, welcome_issued_cn, next_pack_serial)
  VALUES (v_room.room_id, 'antipode-1', true, 2);

  INSERT INTO public.card_packs (room_id, series_id, kind, recipient_player_key, original_recipient_player_key, status, location, has_hidden_note, serial)
  VALUES (v_room.room_id, 'antipode-1', 'welcome', 'cn', 'cn', 'unopened', 'mailbox', true, 1)
  RETURNING id INTO v_pack_id;

  INSERT INTO public.card_pack_private (pack_id, room_id, card_id, gift_note)
  VALUES (v_pack_id, v_room.room_id, 'home_andes_globe', v_secret_pack_note);

  INSERT INTO public.series_cards (room_id, series_id, card_id, reserved_pack_id, reserved_for, reserved_kind)
  VALUES (v_room.room_id, 'antipode-1', 'home_andes_globe', v_pack_id, 'cn', 'welcome');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_snap := public.rpc_get_room_snapshot_v22();
  ASSERT v_snap::text NOT LIKE '%' || v_secret_pack_note || '%', 'PRIVACY FAIL: Hidden pack note leaked!';
  v_res := public.rpc_open_pack(v_pack_id, 'act_pack_steal');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.packNotYours', 'Partner opened CN pack!';

  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_open_pack(v_pack_id, 'act_pack_open_1');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'cardId' = 'home_andes_globe', 'CN pack open failed!';

  -- 6. Concurrent Slot Version Conflict (`slot_version` optimistic check)
  v_res := public.rpc_place_good('cabinet_top', 'home_andes_globe', 0, 'act_slot_cn_1');
  ASSERT (v_res->>'ok')::boolean = true AND (v_res->>'slotVersion')::int = 1, 'CN place_good failed';

  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_res := public.rpc_place_good('cabinet_top', 'home_andes_globe', 0, 'act_slot_cl_stale');
  ASSERT (v_res->>'ok')::boolean = false
    AND v_res->>'errorKey' = 'error.slotConflict'
    AND (v_res->'conflictSlot'->>'slotVersion')::int = 1,
    'Stale slot_version conflict was NOT detected!';

  -- 7. Duplicate Star Source & Anti-Double-Count Instance Guard
  RESET ROLE;
  UPDATE public.event_seasons SET ends_at = now() + interval '10 days' WHERE room_id = v_room.room_id;
  v_star_amt := public._sh_try_award_tree_star_v22(v_room.room_id, 'cn', 'fest_cook', 'dish_unique_1');
  ASSERT v_star_amt = 1, 'Expected +1 star for first festive cook';
  v_star_amt := public._sh_try_award_tree_star_v22(v_room.room_id, 'cn', 'cook', 'dish_unique_1');
  ASSERT v_star_amt = 0, 'DOUBLE COUNT FAIL: Same instance credited both fest_cook and cook!';
  v_star_amt := public._sh_try_award_tree_star_v22(v_room.room_id, 'cn', 'join', NULL);
  ASSERT v_star_amt = 0, 'DUPLICATE STAR FAIL: join star awarded twice!';

  -- 8. Stocking Unread Privacy & Single Claim
  INSERT INTO public.stocking_items (room_id, season_id, recipient_player_key, sender_player_key, payload_kind)
  VALUES (v_room.room_id, 'christmas_01', 'cl', 'cn', 'sample')
  RETURNING id INTO v_stocking_id;
  INSERT INTO public.stocking_item_private (item_id, room_id, sample_kind, message)
  VALUES (v_stocking_id, v_room.room_id, 'candy', v_secret_sock_note);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cl::text, true);
  v_snap := public.rpc_get_room_snapshot_v22();
  ASSERT v_snap::text NOT LIKE '%' || v_secret_sock_note || '%', 'PRIVACY FAIL: Unclaimed stocking note leaked!';

  v_res := public.rpc_claim_stocking_item(v_stocking_id, 'act_sock_cl_1');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'message' = v_secret_sock_note, 'Stocking claim failed';
  v_res := public.rpc_claim_stocking_item(v_stocking_id, 'act_sock_cl_2');
  ASSERT (v_res->>'ok')::boolean = false, 'Stocking claimed twice!';

  -- 9. Festive Meal Non-Negative & Unique Stock Constraints
  RESET ROLE;
  BEGIN
    UPDATE public.festive_pantry SET material_stock = -1 WHERE room_id = v_room.room_id;
    RAISE EXCEPTION 'CHECK FAIL: Negative festive_pantry.material_stock allowed!';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO public.cookie_jar_state (room_id, cookie_count) VALUES (v_room.room_id, 13);
    RAISE EXCEPTION 'CHECK FAIL: cookie_count > 12 allowed!';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO public.festive_meals (room_id, season_id, recipe_id, cooked_by, status)
  VALUES (v_room.room_id, 'christmas_01', 'x02', 'cn', 'available')
  RETURNING id INTO v_dish_id;
  ASSERT v_dish_id IS NOT NULL, 'Festive meal insert failed';

  -- 10. Catch Game Server Seed & Unverified Score Reward Guard
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_start_catch_run(NULL, 'act_catch_start_1');
  ASSERT (v_res->>'ok')::boolean = true AND v_res->>'authorityStatus' = 'unverified', 'Catch start failed';
  v_run_id := (v_res->>'runId')::uuid;

  -- Immediate submission (< 44.5s server elapsed) MUST fail
  v_res := public.rpc_submit_catch_run(v_run_id, 120, 5, 10, 0, '[]'::jsonb, 'act_catch_too_fast');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'errorKey' = 'error.catchInvalidRun', 'Too-fast catch submit allowed!';

  -- Backdate started_at in test TX to simulate full 45s run
  RESET ROLE;
  UPDATE public.game_runs SET started_at = now() - interval '46 seconds' WHERE id = v_run_id;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_res := public.rpc_submit_catch_run(v_run_id, 120, 5, 10, 0, '[]'::jsonb, 'act_catch_submit_1');
  ASSERT (v_res->>'ok')::boolean = true
    AND v_res->>'authorityStatus' = 'unverified'
    AND (v_res->>'starAwarded')::boolean = false,
    'Unverified run wrongly awarded star or skipped unverified flag!';

  -- DB CHECK MUST reject permanent_reward_granted = true while authority_status = 'unverified'
  RESET ROLE;
  BEGIN
    UPDATE public.game_runs SET permanent_reward_granted = true WHERE id = v_run_id;
    RAISE EXCEPTION 'CHECK FAIL: Unverified game run granted permanent reward!';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Duplicate challenge for same source_run_id rejected by UNIQUE constraint
  INSERT INTO public.game_challenges (room_id, source_run_id, challenger_seat, target_seat, seed, rules_version, origin_score, origin_max_combo)
  VALUES (v_room.room_id, v_run_id, 'cn', 'cl', 12345, 'v22-catch-1', 120, 5)
  RETURNING id INTO v_ch_id;
  BEGIN
    INSERT INTO public.game_challenges (room_id, source_run_id, challenger_seat, target_seat, seed, rules_version, origin_score, origin_max_combo)
    VALUES (v_room.room_id, v_run_id, 'cn', 'cl', 12345, 'v22-catch-1', 120, 5);
    RAISE EXCEPTION 'UNIQUE FAIL: Duplicate challenge created for same source_run_id!';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- 11. V1 Snapshot Backward Compatibility Check
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  v_snap := public.get_room_snapshot();
  ASSERT (v_snap->>'schemaVersion')::int = 1, 'V1 get_room_snapshot schemaVersion drifted!';
  ASSERT NOT (v_snap ? 'secretGifts'), 'V1 snapshot leaked V2.2 fields!';

  -- 12. Revoked Device Immediately Denied
  RESET ROLE;
  ASSERT public.admin_revoke_device(v_cn_dev_id) = true, 'Device revoke failed';
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_uid_cn::text, true);
  BEGIN
    PERFORM public.rpc_get_room_snapshot_v22();
    RAISE EXCEPTION 'SECURITY FAIL: Revoked device accessed V2.2 snapshot!';
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLERRM LIKE '%DEVICE_NOT_BOUND_OR_REVOKED%', 'Unexpected revoked error: ' || SQLERRM;
  END;

  RAISE NOTICE 'STATIC DRAFT CHECK SCRIPT COMPLETE (NOT EXECUTED IN THIS ENVIRONMENT).';
END $$;

ROLLBACK;

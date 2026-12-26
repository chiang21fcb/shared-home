-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0014: V2.2.1 RLS, Grants & Realtime Guards
-- ============================================================================
-- Formal incremental migration on top of 0001..0013.
-- Enforces:
--   1. Default-deny Row Level Security on all 48 new V2.1/V2.2/V2.2.1 tables.
--   2. Zero direct client INSERT/UPDATE/DELETE/TRUNCATE on every table.
--   3. Zero direct client SELECT on private/internal tables:
--        card_pack_private, secret_gift_private, stocking_item_private,
--        series_cards, stamp_loop_receipts, weekly_exchange_ledger,
--        stocking_send_daily, stocking_pet_egg_claims, festive_daily_pack_claims,
--        pet_pacing_counters, pet_candidates, pet_shared_daily_bond
--      (plus re-asserted revocations on V1 room_invites & action_receipts).
--   4. Column-level SELECT on game_runs omitting replay_inputs.
--   5. Owner-only SELECT on secret_gift_drafts and santa_notes.
--   6. Realtime publication restricted STRICTLY to public.rooms (minimal
--      { version, ts } change signal; never broadcasts private bodies).
--      NOTE: Does NOT run ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY.
--   7. Explicit EXECUTE revocations on all 33 `_sh_*` helpers + 1
--      `service_finalize_catch_verification` RPC, and authenticated-only grants
--      on all 78 client-callable `rpc_*` functions defined in 0013.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Seat-scoped membership helper (owner-only RLS policies)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_room_seat(p_room_id uuid, p_seat text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.member_devices md
    WHERE md.room_id = p_room_id
      AND md.player_key = p_seat
      AND md.auth_user_id = auth.uid()
      AND md.revoked_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_room_seat(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_room_seat(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS & revoke ALL direct client writes on all 48 new tables
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_all_tables text[] := ARRAY[
    -- 0007 (5)
    'stamp_cards','stamp_card_slots','stamp_loop_receipts','weekly_exchange_ledger','wish_slots',
    -- 0008 (8)
    'series_state','card_packs','card_pack_private','series_cards','series_card_reviews',
    'meal_orders','footprints','timeline_stamps',
    -- 0009 (9)
    'good_instances','room_slots','delivery_items','moon_lamp_state','cookie_jar_state',
    'mug_drink_slots','decor_controls_state','corkboard_pins','snow_petal_effects',
    -- 0010 (17)
    'event_seasons','tree_state','star_ledger','secret_gift_drafts','secret_gifts',
    'secret_gift_private','stocking_items','stocking_item_private','stocking_send_daily',
    'stocking_pet_egg_claims','festive_pantry','festive_daily_pack_claims',
    'festive_recipe_unlocks','festive_meals','festive_dinner','album_unlocks','santa_notes',
    -- 0011 (2)
    'game_runs','game_challenges',
    -- 0012 (7)
    'pet_pacing_state','pet_pacing_counters','pet_mutual_help_records','pet_candidates',
    'pet_visitors','pet_shared_daily_bond','pet_milestones'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Strictly private / internal tables: ZERO direct client SELECT
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_private_tables text[] := ARRAY[
    -- Unopened private payload tables
    'card_pack_private',
    'secret_gift_private',
    'stocking_item_private',
    -- Reservation ledger (reserved unopened card_ids)
    'series_cards',
    -- Internal deduplication / pacing / anti-leak tables
    'stamp_loop_receipts',
    'weekly_exchange_ledger',
    'stocking_send_daily',
    'stocking_pet_egg_claims',
    'festive_daily_pack_claims',
    'pet_pacing_counters',
    'pet_candidates',
    'pet_shared_daily_bond',
    -- Re-assert V1 private tables
    'room_invites',
    'action_receipts'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_private_tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
  END LOOP;
END $$;

-- Explicitly ensure no stale SELECT policies remain on private/internal tables
DROP POLICY IF EXISTS card_pack_private_member_select ON public.card_pack_private;
DROP POLICY IF EXISTS secret_gift_private_member_select ON public.secret_gift_private;
DROP POLICY IF EXISTS stocking_item_private_member_select ON public.stocking_item_private;
DROP POLICY IF EXISTS series_cards_member_select ON public.series_cards;
DROP POLICY IF EXISTS stamp_loop_receipts_member_select ON public.stamp_loop_receipts;
DROP POLICY IF EXISTS weekly_exchange_ledger_member_select ON public.weekly_exchange_ledger;
DROP POLICY IF EXISTS stocking_send_daily_member_select ON public.stocking_send_daily;
DROP POLICY IF EXISTS stocking_pet_egg_claims_member_select ON public.stocking_pet_egg_claims;
DROP POLICY IF EXISTS festive_daily_pack_claims_member_select ON public.festive_daily_pack_claims;
DROP POLICY IF EXISTS pet_pacing_counters_member_select ON public.pet_pacing_counters;
DROP POLICY IF EXISTS pet_candidates_member_select ON public.pet_candidates;
DROP POLICY IF EXISTS pet_shared_daily_bond_member_select ON public.pet_shared_daily_bond;

-- ----------------------------------------------------------------------------
-- 4. Owner-only SELECT policies (strictly own seat, active device only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.secret_gift_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.secret_gift_drafts TO authenticated;
DROP POLICY IF EXISTS secret_gift_drafts_owner_select ON public.secret_gift_drafts;
CREATE POLICY secret_gift_drafts_owner_select
  ON public.secret_gift_drafts
  FOR SELECT TO authenticated
  USING (public.is_active_room_seat(room_id, owner_player_key));

REVOKE ALL ON TABLE public.santa_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.santa_notes TO authenticated;
DROP POLICY IF EXISTS santa_notes_owner_select ON public.santa_notes;
CREATE POLICY santa_notes_owner_select
  ON public.santa_notes
  FOR SELECT TO authenticated
  USING (public.is_active_room_seat(room_id, seat_player_key));

-- ----------------------------------------------------------------------------
-- 5. Column-level SELECT on game_runs (replay_inputs strictly withheld)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.game_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, room_id, player_key, challenge_id, seed, rules_version, status,
  authority_status, score, verified_score, max_combo, caught_count,
  missed_count, duration_ms, started_at, finished_at, verified_at,
  verified_by, verification_reason, star_awarded, permanent_reward_granted
) ON TABLE public.game_runs TO authenticated;
REVOKE SELECT (replay_inputs) ON TABLE public.game_runs FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS game_runs_member_select ON public.game_runs;
CREATE POLICY game_runs_member_select
  ON public.game_runs
  FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

-- ----------------------------------------------------------------------------
-- 6. Active-member read-only SELECT policies on safe shared projections (33 tables)
--    NOTE: `card_packs`, `secret_gifts`, and `stocking_items` enforce NULL on
--    all `revealed_*` columns while unopened via CHECK constraints in 0008/0010.
--    Clients read full masked snapshots through `rpc_get_room_snapshot_v221()`.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_shared_tables text[] := ARRAY[
    'stamp_cards','stamp_card_slots','wish_slots',
    'series_state','card_packs','series_card_reviews',
    'meal_orders','footprints','timeline_stamps',
    'good_instances','room_slots','delivery_items','moon_lamp_state','cookie_jar_state',
    'mug_drink_slots','decor_controls_state','corkboard_pins','snow_petal_effects',
    'event_seasons','tree_state','star_ledger','secret_gifts','stocking_items',
    'festive_pantry','festive_recipe_unlocks','festive_meals','festive_dinner','album_unlocks',
    'game_challenges',
    'pet_pacing_state','pet_mutual_help_records','pet_visitors','pet_milestones'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_shared_tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tbl || '_member_select', v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_active_room_member(room_id))',
      v_tbl || '_member_select',
      v_tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Realtime publication audit: ONLY public.rooms allowed
--    Broadcast payload contract: { version: state_version, ts: epoch_ms }.
--    Unopened gifts, card bodies, stocking payloads, and replay_inputs NEVER
--    enter Realtime publications or broadcast messages.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_extra_tables text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
  END IF;

  SELECT array_agg(tablename ORDER BY tablename) INTO v_extra_tables
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime'
    AND schemaname = 'public'
    AND tablename <> 'rooms';

  IF v_extra_tables IS NOT NULL THEN
    RAISE EXCEPTION 'REALTIME_PUBLICATION_LEAK: unexpected public tables in supabase_realtime: %', array_to_string(v_extra_tables, ', ');
  END IF;
END $$;

-- Re-assert room-scoped Realtime channel policies (do NOT alter realtime.messages RLS flag)
DROP POLICY IF EXISTS realtime_room_member_read ON realtime.messages;
CREATE POLICY realtime_room_member_read
  ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.member_devices md
      WHERE md.auth_user_id = auth.uid()
        AND md.revoked_at IS NULL
        AND realtime.topic() = 'room:' || md.room_id::text
    )
  );

DROP POLICY IF EXISTS realtime_room_member_write ON realtime.messages;
CREATE POLICY realtime_room_member_write
  ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.member_devices md
      WHERE md.auth_user_id = auth.uid()
        AND md.revoked_at IS NULL
        AND realtime.topic() = 'room:' || md.room_id::text
    )
  );

-- ----------------------------------------------------------------------------
-- 8. Exhaustive Function Privileges (33 `_sh_*` + 1 `service_*` + 78 `rpc_*`)
-- ----------------------------------------------------------------------------

-- 8a. Internal `_sh_*` helpers created/replaced in 0013 (strictly revoked)
REVOKE ALL ON FUNCTION public._sh_is_valid_ingredient(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_is_valid_festive_stamp(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_local_basket_date_v22(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_late_night_key(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_shanghai_week_key(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_clean_text(text, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_recipe_meta_v221(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_pet_meta_v221(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_receipt(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_save_receipt(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_ensure_series_initialized(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_ensure_initial_wishes(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_issue_stamp_pack_for(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_append_stamp_slot(uuid, text, text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_award_closed_loop_stamp(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_evaluate_wishes_for_event(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_append_footprint_v22(uuid, text, text, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_append_event_v221(uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_compute_tree_stage(integer, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_pet_egg_for_day(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_try_award_tree_star_v22(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_unlock_memory_v22(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_family_memory_v22(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_night_lantern_memory(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_santa_eve_note(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_pack_mailbox_v22(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_add_mutual_help(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_evaluate_pet_candidates_v221(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_pet_milestones_v221(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_pet_pacing_v221(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_world_for_now_v221(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_build_snapshot_v221(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_rescue_v221(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- 8b. Service-role-only verifier finalization RPC (Edge Function verify-catch-run)
REVOKE ALL ON FUNCTION public.service_finalize_catch_verification(uuid, text, integer, integer, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_finalize_catch_verification(uuid, text, integer, integer, integer, integer, text) TO service_role;

-- 8c. Client-callable RPCs in 0013 (78 functions; authenticated ONLY)
REVOKE ALL ON FUNCTION public.rpc_get_backend_capabilities() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_backend_capabilities() TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_get_room_snapshot_v221() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_room_snapshot_v221() TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_record_enter_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_enter_home() TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_mark_events_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_mark_events_read(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_basket(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_basket(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_cook_dish(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cook_dish(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_place_attracting_dish(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_place_attracting_dish(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_start_relay(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_start_relay(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_collect_relay(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_collect_relay(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_leave_meal(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_leave_meal(text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_meal(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_meal(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_post_note(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_post_note(text, text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_reply_rescue_stamp(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reply_rescue_stamp(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_mark_note_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_mark_note_read(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_pat_pet(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_pat_pet(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_feed_pet(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_feed_pet(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_rename_pet(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_rename_pet(text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_clean_dust(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_clean_dust(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_water_herbs(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_water_herbs(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_harvest_herbs(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_harvest_herbs(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_trigger_both_online(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_trigger_both_online(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_share_footprints(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_share_footprints(boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_map_plaques(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_map_plaques(boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_update_tutorial(jsonb, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_tutorial(jsonb, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_grant_tutorial_kit(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_grant_tutorial_kit(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_deferred_naming(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_deferred_naming(text, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_place_order(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_place_order(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_withdraw_order(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_withdraw_order(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_exchange_leftovers(text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_exchange_leftovers(text[], text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_timeline_stamp(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_timeline_stamp(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_open_pack(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_open_pack(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_gift_pack(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_gift_pack(uuid, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_card_review(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_card_review(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_place_good(text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_place_good(text, text, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_store_good(text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_store_good(text, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_moon_lamp_state(boolean, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_moon_lamp_state(boolean, text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_send_mug_drink(text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_mug_drink(text, text, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_mug_drink(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_mug_drink(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_shake_snow_globe(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_shake_snow_globe(boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_hug_golden_plush(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_hug_golden_plush(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_bake_cookies(text[], boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_bake_cookies(text[], boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_take_cookie(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_take_cookie(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_toggle_fairy_lights(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_toggle_fairy_lights(boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_update_vinyl_controls(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_vinyl_controls(jsonb, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_toggle_corkboard_pin(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_toggle_corkboard_pin(text, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_start_christmas_season(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_start_christmas_season(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_join_christmas_season(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_join_christmas_season(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_set_christmas_visual_enabled(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_christmas_visual_enabled(boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_hang_tree_stars(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_hang_tree_stars(integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_light_christmas_tree(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_light_christmas_tree(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_replay_tree_light(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_replay_tree_light(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_save_secret_gift_draft(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_secret_gift_draft(jsonb, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_send_secret_gift(text, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_secret_gift(text, text, text, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_open_secret_gift(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_open_secret_gift(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_reply_and_place_secret_gift(uuid, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reply_and_place_secret_gift(uuid, text, text, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_send_stocking_item(text, text, text, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_stocking_item(text, text, text, uuid, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_stocking_item(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_stocking_item(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_pet_stocking_egg(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_pet_stocking_egg(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_festive_starter_pack(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_festive_starter_pack(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_festive_daily_pack(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_festive_daily_pack(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_exchange_surplus_for_festive_material(text[], boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_exchange_surplus_for_festive_material(text[], boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_cook_festive_dish(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cook_festive_dish(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_consume_festive_dish(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_consume_festive_dish(uuid, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_prepare_festive_dinner_part(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_prepare_festive_dinner_part(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_enjoy_festive_dinner(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_enjoy_festive_dinner(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_stamp_memory(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_stamp_memory(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_send_weather_effect(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_weather_effect(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_consume_weather_effect(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_consume_weather_effect(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_replay_weather_effect(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_replay_weather_effect(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_start_catch_run(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_start_catch_run(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_submit_catch_run(uuid, integer, integer, integer, integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_submit_catch_run(uuid, integer, integer, integer, integer, jsonb, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_create_catch_challenge(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_catch_challenge(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_stamp_catch_challenge(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_stamp_catch_challenge(uuid, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_claim_starter_naming(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_starter_naming(text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_sync_pet_pacing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_pet_pacing() TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_interact_visitor(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_interact_visitor(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_welcome_visitor_pet(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_welcome_visitor_pet(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_acknowledge_pet_milestones(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_acknowledge_pet_milestones(text) TO authenticated;

-- Note: V1 auth/compat RPCs (`get_my_seat`, `preview_invite`, `redeem_invite`,
-- `revoke_my_device`, `get_room_snapshot`) and admin RPCs (`admin_rotate_invite`,
-- `admin_revoke_device`) remain governed by `0002` + `0005`.
-- `admin_create_shared_home(text)` is upgraded to V2.2.1 in `0015`.

-- ============================================================================
-- 晨暮小家 · Casa Mañana V2.2 — FUTURE DRAFT 0004: Default-Deny RLS & Realtime
-- ============================================================================
-- STATUS: STATIC REVIEW DRAFT ONLY — NOT EXECUTED, NEVER AUTO-RUN.
-- LOCATION: supabase/drafts/v22/ (intentionally outside supabase/migrations/).
--
-- SECURITY MODEL:
--   1. Every V2.1 prereq table (`0001_prereq_v21_tables.sql`) and V2.2 table
--      (`0002_v22_tables.sql`) has RLS enabled (default-deny).
--   2. ZERO direct client INSERT / UPDATE / DELETE / TRUNCATE on every table.
--      All mutations execute solely via audited SECURITY DEFINER RPCs.
--   3. Private-content tables (`card_pack_private`, `secret_gift_private`,
--      `stocking_item_private`) and reservation-sensitive `series_cards` have
--      ZERO direct SELECT policies and explicit REVOKE ALL from PUBLIC, anon,
--      and authenticated.
--   4. Owner-only tables (`secret_gift_drafts`, `santa_notes`) restrict SELECT
--      strictly to the matching active seat (`player_key`).
--   5. Supabase Realtime publication contains ONLY `public.rooms` (version ping
--      trigger only). Private & game tables are NEVER published via Realtime.
--      NOTE: RLS is ALREADY enabled on `realtime.messages` by Supabase; never
--      run `ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Seat-Scoped RLS Helper (mirrors V1 `public.is_active_room_member`)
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
-- 2. Enable RLS & Revoke ALL Direct Writes on Every V2.1 / V2.2 Table
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_tables text[] := ARRAY[
    -- V2.1 prereq tables
    'meal_orders', 'wish_slots', 'stamp_cards', 'stamp_card_slots',
    'stamp_loop_receipts', 'weekly_exchange_ledger', 'series_state',
    'card_packs', 'card_pack_private', 'series_cards', 'series_card_reviews',
    'footprints', 'timeline_stamps',
    -- V2.2 tables
    'good_instances', 'room_slots', 'delivery_items', 'moon_lamp_state',
    'cookie_jar_state', 'mug_drink_slots', 'decor_controls_state',
    'corkboard_pins', 'snow_petal_effects', 'event_seasons', 'tree_state',
    'star_ledger', 'secret_gift_drafts', 'secret_gifts', 'secret_gift_private',
    'stocking_items', 'stocking_item_private', 'stocking_send_daily',
    'stocking_pet_egg_claims', 'festive_pantry', 'festive_daily_pack_claims',
    'festive_recipe_unlocks', 'festive_meals', 'festive_dinner',
    'album_unlocks', 'santa_notes', 'game_runs', 'game_challenges'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM PUBLIC, anon, authenticated',
      v_tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. STRICT ISOLATION: Zero Direct SELECT on Private & Internal Tables
--    (Read solely inside server-side SECURITY DEFINER RPCs after seat checks!)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.card_pack_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.secret_gift_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.stocking_item_private FROM PUBLIC, anon, authenticated;
-- `series_cards` exposes reserved_pack_id/reserved_for if queried directly,
-- which could leak which unopened pack contains which card! Read only via
-- `_sh_build_snapshot_v22()` (which masks unopened reservation details).
REVOKE ALL ON TABLE public.series_cards FROM PUBLIC, anon, authenticated;
-- Internal anti-replay / quota ledgers (no direct client reads needed)
REVOKE ALL ON TABLE public.stamp_loop_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.weekly_exchange_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.stocking_send_daily FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.stocking_pet_egg_claims FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.festive_daily_pack_claims FROM PUBLIC, anon, authenticated;

-- Also restrict raw replay input payloads on `game_runs` (read via RPCs only)
REVOKE SELECT (replay_inputs) ON TABLE public.game_runs FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Owner-Only SELECT Policies (Sender Drafts & Per-Seat Santa Notes)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS secret_gift_drafts_owner_select ON public.secret_gift_drafts;
CREATE POLICY secret_gift_drafts_owner_select
  ON public.secret_gift_drafts
  FOR SELECT TO authenticated
  USING (public.is_active_room_seat(room_id, owner_player_key));

DROP POLICY IF EXISTS santa_notes_owner_select ON public.santa_notes;
CREATE POLICY santa_notes_owner_select
  ON public.santa_notes
  FOR SELECT TO authenticated
  USING (public.is_active_room_seat(room_id, seat_player_key));

-- ----------------------------------------------------------------------------
-- 5. Read-Only Active-Member SELECT Policies on Safe Shared Projection Tables
--    NOTE: `card_packs`, `secret_gifts`, and `stocking_items` enforce CHECK or
--    RPC invariants guaranteeing all `revealed_*` columns remain NULL while
--    unopened/unclaimed!
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_member_read_tables text[] := ARRAY[
    'meal_orders', 'wish_slots', 'stamp_cards', 'stamp_card_slots',
    'series_state', 'card_packs', 'series_card_reviews', 'footprints',
    'timeline_stamps', 'good_instances', 'room_slots', 'delivery_items',
    'moon_lamp_state', 'cookie_jar_state', 'mug_drink_slots',
    'decor_controls_state', 'corkboard_pins', 'snow_petal_effects',
    'event_seasons', 'tree_state', 'star_ledger', 'secret_gifts',
    'stocking_items', 'festive_pantry', 'festive_recipe_unlocks',
    'festive_meals', 'festive_dinner', 'album_unlocks',
    'game_runs', 'game_challenges'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_member_read_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tbl || '_member_select', v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_active_room_member(room_id))',
      v_tbl || '_member_select',
      v_tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Extra Defense: Re-Check V1 `room_invites` & `action_receipts` Stay Closed
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.room_invites FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.action_receipts FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. Realtime Publication & Broadcast Safety Rules
-- ----------------------------------------------------------------------------
-- Confirm `public.rooms` is the ONLY table exposed via postgres_changes.
-- Private tables (`card_pack_private`, `secret_gift_private`,
-- `stocking_item_private`, `secret_gift_drafts`, `series_cards`) and gameplay
-- content tables (`secret_gifts`, `card_packs`, `stocking_items`, `game_runs`,
-- `game_challenges`) MUST NEVER be added to `supabase_realtime`!
DO $$
DECLARE
  v_forbidden text;
BEGIN
  FOR v_forbidden IN
    SELECT tablename
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename <> 'rooms'
  LOOP
    RAISE EXCEPTION 'REALTIME_POLICY_VIOLATION: Unexpected table public.% in supabase_realtime publication', v_forbidden;
  END LOOP;
END $$;

-- Existing V1 `realtime.messages` policies (`realtime_room_member_read` /
-- `realtime_room_member_write`) restrict private channel `room:<room_id>` to
-- non-revoked members only.
--
-- MANDATORY BROADCAST PAYLOAD CONTRACT (enforced by application & review):
--   Channel: `room:<room_id>` (private: true)
--   Event:   `state_changed`
--   Payload: `{ "version": <state_version:number>, "ts": <epoch_ms:number> }`
--   FORBIDDEN in Realtime broadcasts:
--     * Unopened secret gift types, notes, or drafts
--     * Unopened card pack cardIds or +1 hidden notes
--     * Unclaimed stocking contents or notes
--     * Raw game replay inputs or unverified scores
--     * Any invite token, auth UID, or device credential
--
-- Clients treat broadcasts ONLY as invalidation hints and re-fetch via
-- authenticated `get_room_snapshot()` (V1) or `rpc_get_room_snapshot_v22()`.

-- ============================================================================
-- ROLLBACK NOTES (Manual review only — DO NOT auto-execute)
-- ----------------------------------------------------------------------------
-- * Disabling V2.2 policies without revoking RPCs is NOT allowed.
-- * To pause V2.2 access during an incident while preserving V1, revoke EXECUTE
--   on V2.2 RPCs and leave all RLS policies intact (default-deny).
-- ============================================================================

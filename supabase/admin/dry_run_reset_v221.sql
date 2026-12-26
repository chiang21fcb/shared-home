-- ============================================================================
-- Manual Admin Script 3/5: Dry-Run Single-Room V2.2.1 Reset (ROLLBACK)
-- ============================================================================
-- Runs inside `BEGIN; ... ROLLBACK;` so ZERO changes persist!
-- Set session variable first:
--   SET app.target_room_id = '<your-room-uuid>';

BEGIN;

DO $$
DECLARE
  v_room_id uuid := NULLIF(current_setting('app.target_room_id', true), '')::uuid;
  v_before_gen integer;
  v_after_gen integer;
  v_members integer;
  v_invites integer;
  v_devices integer;
BEGIN
  IF v_room_id IS NULL THEN
    RAISE EXCEPTION 'SET app.target_room_id before running dry_run_reset_v221.sql';
  END IF;

  SELECT room_generation INTO v_before_gen FROM public.rooms WHERE id = v_room_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND: %', v_room_id;
  END IF;

  SELECT count(*)::integer INTO v_members FROM public.room_members WHERE room_id = v_room_id;
  SELECT count(*)::integer INTO v_invites FROM public.room_invites WHERE room_id = v_room_id AND revoked_at IS NULL;
  SELECT count(*)::integer INTO v_devices FROM public.member_devices WHERE room_id = v_room_id AND revoked_at IS NULL;

  RAISE NOTICE 'DRY RUN room=% gen=% members=% active_invites=% active_devices=%',
    v_room_id, v_before_gen, v_members, v_invites, v_devices;

  PERFORM public.admin_reset_room_for_v221(v_room_id, 'RESET_SINGLE_ROOM_V221');

  SELECT room_generation INTO v_after_gen FROM public.rooms WHERE id = v_room_id;
  ASSERT v_after_gen = v_before_gen + 1, 'room_generation did not increment';
  ASSERT (SELECT count(*) FROM public.room_members WHERE room_id = v_room_id) = v_members, 'room_members changed!';
  ASSERT (SELECT count(*) FROM public.room_invites WHERE room_id = v_room_id AND revoked_at IS NULL) = v_invites, 'room_invites changed!';
  ASSERT (SELECT count(*) FROM public.member_devices WHERE room_id = v_room_id AND revoked_at IS NULL) = v_devices, 'member_devices changed!';

  RAISE NOTICE 'DRY RUN OK (will ROLLBACK): gen % -> %; seats/invites/devices preserved.', v_before_gen, v_after_gen;
END $$;

ROLLBACK;

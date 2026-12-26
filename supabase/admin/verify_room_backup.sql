-- ============================================================================
-- Manual Admin Script 2/5: Export & Verify Room Backup Checksum
-- ============================================================================
-- READ-ONLY. Set session variable `app.target_room_id` before running:
--   SET LOCAL app.target_room_id = '<your-room-uuid>';
-- Save the exported JSON snapshot offline OUTSIDE the Git repository!

SELECT
  r.id AS room_id,
  r.schema_version,
  r.room_generation,
  r.state_version,
  encode(
    extensions.digest(
      convert_to(public._sh_build_snapshot_v221(r.id, 'cn')::text, 'UTF8'),
      'sha256'
    ),
    'hex'
  ) AS cn_snapshot_sha256,
  octet_length(public._sh_build_snapshot_v221(r.id, 'cn')::text) AS cn_snapshot_bytes,
  public._sh_build_snapshot_v221(r.id, 'cn') AS backup_snapshot_json
FROM public.rooms r
WHERE r.id = NULLIF(current_setting('app.target_room_id', true), '')::uuid;

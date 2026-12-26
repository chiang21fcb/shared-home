# 晨暮小家 · Casa Mañana — Safe Manual Admin Scripts (`supabase/admin/`)

> [!CAUTION]
> **MANUAL-ONLY DIRECTORY — NEVER INSIDE `supabase/migrations/`, NEVER AUTO-EXECUTED.**
>
> These scripts are intended strictly for an operator running reviewed queries in
> the Supabase SQL Editor (or a disposable staging project) after confirming backups.
> - **NO** full-database `DROP TABLE`, `TRUNCATE`, or cross-room deletes exist here.
> - `reset_room_for_v221.sql` requires an explicit `p_room_id` AND confirmation string,
>   **preserves** `rooms.id`, `room_members`, `room_invites`, and `member_devices`,
>   and increments `rooms.room_generation` monotonically.
> - Never paste plaintext invite tokens or `sb_secret_` / `service_role` keys into
>   Git, logs, or screenshots.

## Mandatory 5-Step Safe Room Reset Checklist

1. **Inspect before upgrade/reset**: Run [`inspect_room_before_upgrade.sql`](inspect_room_before_upgrade.sql) with your target room UUID. Save the output.
2. **Export & verify backup**: Run [`verify_room_backup.sql`](verify_room_backup.sql) and verify row counts + JSON backup snapshot checksum before touching any row. Store the JSON backup offline outside the repo.
3. **Dry-run reset (ROLLBACK)**: Run [`dry_run_reset_v221.sql`](dry_run_reset_v221.sql) (`BEGIN; ... ROLLBACK;`) to confirm exact affected row counts and verify preserved seats/invites/devices.
4. **Execute explicit single-room reset**: Review and manually run [`reset_room_for_v221.sql`](reset_room_for_v221.sql) on the single target `room_id` with `p_confirm = 'RESET_SINGLE_ROOM_V221'`.
5. **Verify post-reset invariants**: Run [`verify_room_after_reset.sql`](verify_room_after_reset.sql) confirming `room_generation` incremented, `schema_version = 4`, G01 `bond = 15`, `last_adoption_at IS NULL`, 2 welcome packs + private rows intact, zero leaked private data, and seats/invites/devices preserved.

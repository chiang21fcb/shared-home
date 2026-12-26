# 晨暮小家 · Casa Mañana V2.2 — Future Supabase SQL & Adapter Drafts

> [!CAUTION]
> **STATIC DRAFT ONLY — NEVER AUTO-EXECUTED, NEVER CONNECTED TO SUPABASE.**
>
> - This directory (`supabase/drafts/v22/`) is intentionally **separate** from `supabase/migrations/`.
> - Supabase CLI and SQL runners MUST NOT auto-discover or auto-apply anything in this folder.
> - **DO NOT** run any file here against a production or live database without:
>   1. Confirming which existing migrations (`0001`–`0006`) have actually been applied in the target project.
>   2. Completing a dedicated security, RLS, and data-retention review.
>   3. Backing up the target database (or testing first on a disposable staging branch/project).
>   4. Implementing server-side deterministic replay verification before ever granting permanent rewards from Catch Game (`game_runs`) scores.
> - No plaintext invite tokens, no hardcoded room IDs, no destructive `DROP TABLE` / `TRUNCATE` / full-DB resets exist anywhere in these drafts.

## Directory Layout & Strict Staged Review Order

| Order | File | Purpose | Status |
|---|---|---|---|
| 0 | `supabase/migrations/0001..0006` | **Unmodified existing V1 migrations.** Verify `0006_align_ingredient_ids.sql` is applied before drafting a live rollout; do NOT assume cloud already has `0006`. | Preserved / untouched |
| 1 | `0001_prereq_v21_tables.sql` | Adds missing V2.1 prerequisite schema on top of V1 (`rooms`, `room_members`, `member_devices`, `room_events`, `action_receipts` real PKs & seat model): stamp card, fridge orders, wishes, card series/reviews, card packs + **separate `card_pack_private`**, footprints, timeline reply stamps, `room_pets.unlocked_by`, `room_members` tutorial/privacy/map-plaque/deferred-naming columns, `cooking_jobs.order_id`, `garden_state.last_care_footprint_id`. Does **not** create retired `worn_accessories`. | Static draft — NOT executed |
| 2 | `0002_v22_tables.sql` | Adds V2.2 1F home goods & Christmas season tables: `good_instances`, `room_slots` (with `slot_version`), `delivery_items`, `moon_lamp_state`, `cookie_jar_state`, `snow_petal_effects`, `event_seasons`, `star_ledger` (unique source keys), `tree_state`, `secret_gifts` + **separate `secret_gift_private`**, `stocking_items` + **separate `stocking_item_private`**, `festive_pantry`, `festive_meals`, `festive_dinner`, `album_unlocks`, `game_runs`, `game_challenges`, plus `card_id` replacement notes (`acc_* -> home_*`). Includes rollback notes. | Static draft — NOT executed |
| 3 | `0003_v22_rpcs_and_snapshot.sql` | Server-authoritative RPC drafts & `_sh_*` internal helpers: derives `room_id` & `seat` solely from `auth.uid()` + active non-revoked `member_devices`, server wall-clock `now()` rules all rewards/deadlines, idempotency via `action_receipts` returning stored receipt payload, `FOR UPDATE` room row locks, `slot_version` optimistic conflict check, server-issued game seeds with `authority_status = 'unverified'` blocking permanent rewards until replay verifier exists, recipient-only RPCs for unopened secret gifts / hidden pack cards / stocking contents, `SECURITY DEFINER SET search_path = public, extensions, pg_temp`, strict `REVOKE ALL FROM PUBLIC, anon, authenticated` on all `_sh_*` helpers. Preserves V1 `get_room_snapshot()` compatibility separately from future `rpc_get_room_snapshot_v22()`. | Static draft — NOT executed |
| 4 | `0004_v22_rls_and_realtime.sql` | Default-deny RLS on every table, zero direct client `INSERT`/`UPDATE`/`DELETE`, strict isolation of private-content tables (`card_pack_private`, `secret_gift_private`, `stocking_item_private`), `rooms` only in `supabase_realtime` publication, Realtime broadcast rules forbidding unopened gift/card/stocking bodies or unverified scores. | Static draft — NOT executed |
| 5 | `0005_v22_draft_checks.sql` | Transactional `BEGIN ... ROLLBACK` draft verification script covering: `0006` prereq assertion, stranger denial, direct write denial, unopened gift & pack & stocking privacy, concurrent `slot_version` conflict, duplicate star source, duplicate gift/stocking/meal/challenge claims, non-negative stock & pantry CHECKs, server-time 14-day deadline, revoked device, `unverified` score reward guard, and V1 snapshot backward compatibility. | Static draft — NOT executed |
| 6 | `adapterDraft.ts` | Unattached TypeScript adapter draft documenting future V2.2 RPC signatures using an injected `DraftRpcTransport` interface. **Never** imports `supabaseClient`, never performs network requests, and is **not** wired into `resolveGameRepository()` or `SupabaseGameRepository`. | Static draft — unattached |

## Related Documentation

- Full command-by-command contract, V1/V2.1 gap audit, error codes, idempotency keys, event types, Realtime payload rules, and verification separation: [`docs/V2.2_BACKEND_CONTRACT.md`](../../../docs/V2.2_BACKEND_CONTRACT.md).
- **V2.2.1 addendum (doc-only, no V2.2.1 SQL files yet)**: Warm slow-care pet pacing constraints (`rpc_sync_pet_pacing`, `rpc_interact_visitor`, `rpc_welcome_visitor_pet`, `rpc_acknowledge_pet_milestones`, server-time `48/96/168/240h` cooldowns, shared `+8` Shanghai-06:00 daily bond cap, single-visitor state machine, locked naming owner, and concurrency guards) are documented in [`docs/V2.2_BACKEND_CONTRACT.md`](../../../docs/V2.2_BACKEND_CONTRACT.md) §8.
- Existing preserved V1 cloud repository: `src/services/supabase/supabaseGameRepository.ts` (`supportsV2`, `supportsV22`, and `supportsV221` remain false; `seedV2Content: false`).
- Existing preserved V1 SQL migrations: `supabase/migrations/0001_schema_and_rls.sql` through `0006_align_ingredient_ids.sql`.

## Key Security Invariants

1. **Seat derivation**: Never accept `p_actor`, `p_room_id`, `p_score`, `p_balance`, or `p_now_ms` from clients for authoritative decisions. Derive `(room_id, member_id, player_key, device_id)` via `public._sh_resolve_actor()`.
2. **Distinct seats**: `bothOnline` and simultaneous tree lighting compare `player_key` (`'cn'` vs `'cl'`), never `device_id` or `auth_user_id`.
3. **Private-content separation**: Unopened secret gifts (`secret_gift_private`), unopened card pack contents/notes (`card_pack_private`), and unopened stocking contents/notes (`stocking_item_private`) live in separate tables with **zero** broad `SELECT` policies and **zero** inclusion in `_sh_build_snapshot_v22()`, `room_events`, `footprints`, `notes`, or Realtime broadcasts.
4. **Game score authority**: Until a server-side deterministic replay verifier is implemented and audited, `game_runs.authority_status` is strictly `'unverified'`, and `rpc_submit_catch_run` must never grant permanent rewards or currency from client-submitted scores (daily Christmas star eligibility uses server-tracked session participation only when policy explicitly permits, defaulting to `requires_verified_run = true` / disabled in strict mode).
5. **No secret leakage**: Keep `sb_secret_...`, `service_role`, DB passwords, and raw invite tokens out of code, drafts, logs, and client builds.
6. **Backward compatibility & rollback**: All schema changes are additive (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, new tables with `CREATE TABLE IF NOT EXISTS`, new RPC names for V2.2). V1 `get_room_snapshot()` stays compatible with V1 clients (`schema_version = 1` payload shape). See rollback notes at the bottom of `0001_prereq_v21_tables.sql` and `0002_v22_tables.sql`.

# `verify-catch-run` Edge Function (LOCAL DRAFT — NOT DEPLOYED)

Server-authoritative deterministic replay verifier for Casa Mañana Scheme B minigame 《圣诞接礼物 / Atrapa los regalos》 (`rulesVersion: 'v22-catch-1'`).

> **Status:** Authored & unit-tested locally under Node 22 / Vitest. **NOT deployed to Supabase and NOT executed in Deno yet** (Deno / Supabase CLI are not installed on this machine).

## Files

- `catchGameCore.ts` — Standalone byte-identical copy of `src/game/v22/catchGameCore.ts` (zero DOM, zero Vite, zero `@/` aliases, zero external packages). Parity is enforced by `tests/unit/v221CatchServerVerifier.test.ts`.
- `handler.ts` — Pure testable HTTP handler with injected `{ verifyAuth, loadRun, finalizeRun, nowMs }` dependencies.
- `index.ts` — Thin `Deno.serve` entrypoint using environment variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, optional `ALLOWED_ORIGIN`). Zero hardcoded keys or URLs.
- `deno.json` — Strict Deno config with zero external network imports.

## Security invariants

1. **Auth, seat & device derived strictly from JWT**: caller identity, `room_id`, and `seat` come from `verifyAuth(req)` + `loadRun(runId)` (optional `x-device-id` verified against `member_devices.revoked_at IS NULL`); any `seat`, `actor`, `roomId`, `seed`, or `rulesVersion` spoofed in the request body is ignored.
2. **Server-issued seed & elapsed clock**: only runs created via `rpc_start_catch_run` with `status === 'in_progress'` or `(status === 'submitted' && authority_status === 'unverified')` are accepted; `serverElapsedMs = nowMs() - Date.parse(run.started_at)` must be `>= 44_500ms`. Already-finalized runs return HTTP `409 RUN_ALREADY_FINALIZED`.
3. **Replay size & bounds**: request body capped at `96 KiB`; `replayInputs` capped at `64 KiB` and `6000` events; timestamps must be monotonic integers in `[0, 45000]`; `targetX` and `initialSockX` must stay strictly inside legal sock bounds.
4. **Exact deterministic verification**: replays at `120Hz` fixed timestep against `run.seed` and `run.rules_version`. Only exact match on `score`, `maxCombo`, `caughtCount`, and `missedCount` yields `authorityStatus: 'verified'`. Any mismatch or invalid replay yields `authorityStatus: 'rejected'`.
5. **Fail-closed privilege split**: calls `service_finalize_catch_verification(p_run_id uuid, p_status text, p_verified_score int, p_verified_max_combo int, p_verified_caught int, p_verified_missed int, p_reason text)` (executable **only** by `service_role`; revoked from `PUBLIC, anon, authenticated`). Rejected runs always pass `0`s and reason code, never granting stars or permanent rewards.

## Request / Response Contract

`POST /functions/v1/verify-catch-run`
Headers: `Authorization: Bearer <supabase-user-jwt>`, `Content-Type: application/json`, optional `x-device-id: <device-id>`

Request body:
```json
{
  "runId": "uuid-from-rpc_start_catch_run",
  "initialSockX": 180,
  "claimed": {
    "score": 420,
    "maxCombo": 12,
    "caughtCount": 28,
    "missedCount": 3
  },
  "replayInputs": {
    "v": 1,
    "rulesVersion": "v22-catch-1",
    "initialSockX": 180,
    "events": [[0, "t", 140.5], [450, "d", 1]]
  }
}
```
(Raw `CatchInputEvent[]` is also accepted.)

Response body (`200 OK` for `verified`, `422 Unprocessable Entity` for `rejected`):
```json
{
  "ok": true,
  "runId": "...",
  "authorityStatus": "verified",
  "starAwarded": true,
  "familyUnlocked": false,
  "verifiedRun": {
    "seed": 123456,
    "rulesVersion": "v22-catch-1",
    "score": 420,
    "baseScore": 400,
    "bonusScore": 20,
    "maxCombo": 12,
    "caughtCount": 28,
    "missedCount": 3,
    "totalSpawned": 49,
    "durationMs": 45000,
    "eventCount": 2,
    "byteLength": 76
  }
}
```

## Future deploy steps (when cloud environment is ready)

```bash
cp supabase/config.toml.example supabase/config.toml
# Fill real project_id, verify SQL migrations 0001..0015 & service_finalize_catch_verification are applied,
# then deploy with Supabase CLI:
supabase functions deploy verify-catch-run
```

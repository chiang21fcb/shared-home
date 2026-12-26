/**
 * Supabase Edge Function entrypoint for `verify-catch-run` (NOT deployed locally).
 * Requires runtime secrets injected by Supabase Edge environment:
 *   - SUPABASE_URL
 *   - SUPABASE_ANON_KEY
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - ALLOWED_ORIGIN (optional, recommended in production)
 */

import {
  handleVerifyCatchRun,
  parseFinalizeCatchRpcResponse,
  type AuthenticatedCatchUser,
  type FinalizeVerifiedCatchRunArgs,
  type StoredCatchRunRow,
} from './handler.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? '*';

async function verifyAuth(req: Request): Promise<AuthenticatedCatchUser | null> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ') || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return null;
  }

  // 1. Validate caller JWT with Supabase Auth.
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: authHeader,
      apikey: anonKey,
    },
  });
  if (!userRes.ok) return null;
  const user = (await userRes.json()) as { id?: string };
  if (!user?.id) return null;

  // 2. Look up active device + room binding strictly from `member_devices` (`auth_user_id`, `id`, `revoked_at`).
  //    `room_members` has no `user_id` column in 0001_schema_and_rls.sql.
  const deviceRes = await fetch(
    `${supabaseUrl}/rest/v1/member_devices?auth_user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null&select=id,room_id,player_key,revoked_at&limit=1`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
    }
  );
  if (!deviceRes.ok) return null;
  const devices = (await deviceRes.json()) as Array<{
    id?: string;
    room_id?: string;
    player_key?: string;
    revoked_at?: string | null;
  }>;
  const device = devices[0];
  if (!device?.id || !device.room_id || (device.player_key !== 'cn' && device.player_key !== 'cl')) {
    return null;
  }

  // 3. Always require non-revoked device; if client provides x-device-id, enforce exact device id match.
  const headerDeviceId = req.headers.get('x-device-id')?.trim();
  const deviceActive =
    device.revoked_at === null && (!headerDeviceId || headerDeviceId === device.id);

  return {
    userId: user.id,
    roomId: device.room_id,
    seat: device.player_key,
    deviceActive,
  };
}

async function loadRun(runId: string): Promise<StoredCatchRunRow | null> {
  if (!supabaseUrl || !serviceRoleKey) return null;
  const res = await fetch(
    `${supabaseUrl}/rest/v1/game_runs?id=eq.${encodeURIComponent(runId)}&select=id,room_id,player_key,seed,rules_version,status,authority_status,started_at,challenge_id&limit=1`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
    }
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{
    id: string;
    room_id: string;
    player_key: 'cn' | 'cl';
    seed: number;
    rules_version: string;
    status: 'in_progress' | 'submitted' | 'abandoned';
    authority_status?: 'unverified' | 'verified' | 'rejected';
    started_at: string;
    challenge_id?: string | null;
  }>;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    playerSeat: row.player_key,
    seed: Number(row.seed),
    rulesVersion: row.rules_version,
    status: row.status,
    authorityStatus: row.authority_status ?? 'unverified',
    startedAtMs: Date.parse(row.started_at),
    challengeId: row.challenge_id ?? null,
  };
}

async function finalizeRun(args: FinalizeVerifiedCatchRunArgs) {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/service_finalize_catch_verification`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const errText = await res.text();
    return {
      ok: false,
      alreadyFinalized: res.status === 409,
      error: errText || `RPC_HTTP_${res.status}`,
    };
  }
  const raw = (await res.json()) as unknown;
  return parseFinalizeCatchRpcResponse(raw);
}

Deno.serve((req: Request) =>
  handleVerifyCatchRun(req, {
    verifyAuth,
    loadRun,
    finalizeRun,
    corsOrigin: allowedOrigin,
  })
);

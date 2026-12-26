import {
  CATCH_MAX_SCORE_SANITY,
  verifyCatchRunReplay,
  type CatchClaimedResult,
  type CatchReplayErrorCode,
} from './catchGameCore.ts';

export const VERIFY_CATCH_MAX_BODY_BYTES = 96 * 1024;

export interface AuthenticatedCatchUser {
  userId: string;
  roomId: string;
  seat: 'cn' | 'cl';
  deviceActive?: boolean;
}

export interface StoredCatchRunRow {
  id: string;
  roomId: string;
  playerSeat: 'cn' | 'cl';
  seed: number;
  rulesVersion: string;
  status: 'in_progress' | 'submitted' | 'abandoned';
  authorityStatus?: 'unverified' | 'verified' | 'rejected';
  startedAtMs: number;
  challengeId?: string | null;
}

/**
 * Matches backend formal RPC `service_finalize_catch_verification` (service_role ONLY):
 *   service_finalize_catch_verification(
 *     p_run_id uuid, p_status text,
 *     p_verified_score int, p_verified_max_combo int,
 *     p_verified_caught int, p_verified_missed int,
 *     p_reason text
 *   )
 */
export interface FinalizeVerifiedCatchRunArgs {
  p_run_id: string;
  p_status: 'verified' | 'rejected';
  p_verified_score: number;
  p_verified_max_combo: number;
  p_verified_caught: number;
  p_verified_missed: number;
  p_reason: CatchReplayErrorCode | string | null;
}

/**
 * Parses the jsonb return envelope from `service_finalize_catch_verification`:
 * `{ ok, errorKey?, data?: { record, starAwarded, familyUnlocked, response, alreadyDone }, snapshot }`
 */
export function parseFinalizeCatchRpcResponse(data: unknown): {
  ok: boolean;
  alreadyFinalized?: boolean;
  starAwarded?: boolean;
  familyUnlocked?: boolean;
  error?: string;
} {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'INVALID_RPC_RESPONSE' };
  }
  const obj = data as {
    ok?: boolean;
    errorKey?: string;
    data?: {
      alreadyDone?: boolean;
      starAwarded?: boolean;
      familyUnlocked?: boolean;
    };
  };
  const alreadyFinalized =
    obj.errorKey === 'error.catchChallengeAlreadyDone' || obj.data?.alreadyDone === true;
  return {
    ok: obj.ok === true,
    alreadyFinalized,
    starAwarded: obj.data?.starAwarded === true,
    familyUnlocked: obj.data?.familyUnlocked === true,
    error: obj.errorKey,
  };
}

export interface VerifyCatchHandlerDeps {
  verifyAuth: (req: Request) => Promise<AuthenticatedCatchUser | null>;
  loadRun: (runId: string) => Promise<StoredCatchRunRow | null>;
  finalizeRun: (args: FinalizeVerifiedCatchRunArgs) => Promise<{
    ok: boolean;
    alreadyFinalized?: boolean;
    starAwarded?: boolean;
    familyUnlocked?: boolean;
    error?: string;
  }>;
  nowMs?: () => number;
  corsOrigin?: string;
}

function jsonResponse(body: unknown, status: number, corsOrigin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-id',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  });
}

function isNonNegInt(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value <= max;
}

function isNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

/**
 * Pure, framework-agnostic Edge Function handler for server-authoritative catch-run verification.
 * Never trusts client-supplied `seed`, `rulesVersion`, `seat`, `actor`, `roomId`, or `elapsedMs`.
 */
export async function handleVerifyCatchRun(
  req: Request,
  deps: VerifyCatchHandlerDeps
): Promise<Response> {
  const corsOrigin = deps.corsOrigin ?? '*';
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-id',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      },
    });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, corsOrigin);
  }

  const auth = await deps.verifyAuth(req);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401, corsOrigin);
  }
  if (auth.deviceActive === false) {
    return jsonResponse({ ok: false, error: 'DEVICE_REVOKED' }, 403, corsOrigin);
  }

  const rawText = await req.text();
  if (new TextEncoder().encode(rawText).byteLength > VERIFY_CATCH_MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'BODY_TOO_LARGE' }, 413, corsOrigin);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400, corsOrigin);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400, corsOrigin);
  }

  if (!isNonEmptyString(body.runId, 128)) {
    return jsonResponse({ ok: false, error: 'MISSING_RUN_ID' }, 400, corsOrigin);
  }

  const claimedRaw = body.claimed;
  if (!claimedRaw || typeof claimedRaw !== 'object' || Array.isArray(claimedRaw)) {
    return jsonResponse({ ok: false, error: 'INVALID_CLAIMED_RESULT' }, 400, corsOrigin);
  }
  const claimedObj = claimedRaw as Record<string, unknown>;
  if (
    !isNonNegInt(claimedObj.score, CATCH_MAX_SCORE_SANITY) ||
    !isNonNegInt(claimedObj.maxCombo, 1000) ||
    !isNonNegInt(claimedObj.caughtCount, 1000) ||
    !isNonNegInt(claimedObj.missedCount, 1000)
  ) {
    return jsonResponse({ ok: false, error: 'INVALID_CLAIMED_RESULT' }, 400, corsOrigin);
  }
  const claimed: CatchClaimedResult = {
    score: claimedObj.score,
    maxCombo: claimedObj.maxCombo,
    caughtCount: claimedObj.caughtCount,
    missedCount: claimedObj.missedCount,
  };

  if (body.replayInputs === undefined) {
    return jsonResponse({ ok: false, error: 'MISSING_REPLAY_INPUTS' }, 400, corsOrigin);
  }

  // Authoritative lookup strictly by runId; room & seat ownership verified against JWT auth.
  const run = await deps.loadRun(body.runId);
  if (!run) {
    return jsonResponse({ ok: false, error: 'RUN_NOT_FOUND' }, 404, corsOrigin);
  }
  if (run.roomId !== auth.roomId || run.playerSeat !== auth.seat) {
    return jsonResponse({ ok: false, error: 'FORBIDDEN_RUN_OWNER' }, 403, corsOrigin);
  }

  const canVerify =
    run.status === 'in_progress' ||
    (run.status === 'submitted' && (run.authorityStatus ?? 'unverified') === 'unverified');
  if (!canVerify) {
    return jsonResponse({ ok: false, error: 'RUN_ALREADY_FINALIZED' }, 409, corsOrigin);
  }

  const nowMs = (deps.nowMs ?? Date.now)();
  const serverElapsedMs = nowMs - run.startedAtMs;

  const initialSockX =
    typeof body.initialSockX === 'number' && Number.isFinite(body.initialSockX)
      ? body.initialSockX
      : undefined;

  // Replay strictly against DB-stored seed and rulesVersion (ignoring any client spoofed values).
  const verdict = verifyCatchRunReplay({
    seed: run.seed,
    rulesVersion: run.rulesVersion,
    replayInputs: body.replayInputs,
    claimed,
    serverElapsedMs,
    initialSockX,
  });

  if (verdict.authorityStatus === 'verified' && verdict.verifiedRun) {
    const finalized = await deps.finalizeRun({
      p_run_id: run.id,
      p_status: 'verified',
      p_verified_score: verdict.verifiedRun.score,
      p_verified_max_combo: verdict.verifiedRun.maxCombo,
      p_verified_caught: verdict.verifiedRun.caughtCount,
      p_verified_missed: verdict.verifiedRun.missedCount,
      p_reason: null,
    });
    if (!finalized.ok) {
      return jsonResponse(
        { ok: false, error: finalized.error ?? 'FINALIZE_FAILED' },
        finalized.alreadyFinalized ? 409 : 500,
        corsOrigin
      );
    }
    return jsonResponse(
      {
        ok: true,
        runId: run.id,
        authorityStatus: 'verified',
        starAwarded: finalized.starAwarded ?? false,
        familyUnlocked: finalized.familyUnlocked ?? false,
        verifiedRun: verdict.verifiedRun,
      },
      200,
      corsOrigin
    );
  }

  // Persist rejection audit flag (never grants stars or permanent rewards).
  await deps.finalizeRun({
    p_run_id: run.id,
    p_status: 'rejected',
    p_verified_score: 0,
    p_verified_max_combo: 0,
    p_verified_caught: 0,
    p_verified_missed: 0,
    p_reason: verdict.errorCode ?? 'SCORE_MISMATCH',
  });

  return jsonResponse(
    {
      ok: false,
      runId: run.id,
      authorityStatus: 'rejected',
      errorCode: verdict.errorCode ?? 'SCORE_MISMATCH',
      errorDetail: verdict.errorDetail ?? 'Replay verification failed.',
    },
    422,
    corsOrigin
  );
}

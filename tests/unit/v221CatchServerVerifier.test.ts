import { describe, expect, it, vi } from 'vitest';
import coreRaw from '../../src/game/v22/catchGameCore.ts?raw';
import edgeCoreRaw from '../../supabase/functions/verify-catch-run/catchGameCore.ts?raw';
import {
  CATCH_DROP_HITBOXES_NORM,
  CATCH_SOCK_MOUTH_RECT_NORM,
  getV22AssetMeta,
} from '@/data/v22/assets';
import {
  CATCH_REPLAY_MAX_BYTES,
  CATCH_RULES_VERSION,
  CATCH_SPRITE_GEOMETRY_V1,
  buildCatchRunSummary,
  createCatchGameState,
  decodeCompactReplay,
  encodeCompactReplay,
  pauseCatchGame,
  resumeCatchGame,
  setMoveDirection,
  setTargetX,
  simulateCatchGameHeadless,
  stepCatchGame,
  validateCatchReplayInputs,
  verifyCatchRunReplay,
  type CatchInputEvent,
} from '@/game/v22/catchGameCore';
import { toCatchRunInput } from '@/game/v22/catchGameEngine';
import {
  handleVerifyCatchRun,
  parseFinalizeCatchRpcResponse,
  type AuthenticatedCatchUser,
  type FinalizeVerifiedCatchRunArgs,
  type StoredCatchRunRow,
} from '../../supabase/functions/verify-catch-run/handler';

describe('V2.2.1 Catch Server-Authoritative Replay Verifier', () => {
  it('keeps pure core free of DOM/Vite/alias imports and byte-identical to Edge Function copy', () => {
    expect(coreRaw).toBe(edgeCoreRaw);

    const codeOnly = coreRaw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    expect(codeOnly).not.toMatch(/\bfrom\s+['"]@\//);
    expect(codeOnly).not.toMatch(/\bimport\.meta\b/);
    expect(codeOnly).not.toMatch(/\bwindow\./);
    expect(codeOnly).not.toMatch(/\bdocument\./);
    expect(codeOnly).not.toMatch(/\bDOMRectReadOnly\b/);
    expect(codeOnly).not.toMatch(/\bnode:/);
  });

  it('keeps frozen geometry rects locked 1:1 with assetsManifest metadata', () => {
    const sockMeta = getV22AssetMeta('catch_sock');
    expect(CATCH_SPRITE_GEOMETRY_V1.sockBboxNorm).toEqual(sockMeta.bboxNorm);
    expect(CATCH_SPRITE_GEOMETRY_V1.sockMouthRectNorm).toEqual(CATCH_SOCK_MOUTH_RECT_NORM);
    expect(CATCH_SPRITE_GEOMETRY_V1.dropHitboxesNorm).toEqual(CATCH_DROP_HITBOXES_NORM);
  });

  it('verifies legitimate live-style runs including countdown-held inputs and mid-game pause/resume', () => {
    const seed = 20261226;
    const state = createCatchGameState({
      mode: 'free',
      seed,
      runId: 'run_live_edge',
      startImmediately: true,
      skipCountdown: false,
    });

    // Move during countdown AND hold ArrowLeft across countdown -> playing transition!
    setTargetX(state, 96);
    for (let i = 0; i < 40; i++) stepCatchGame(state, 1 / 60);
    setMoveDirection(state, -1);
    for (let i = 0; i < 140; i++) stepCatchGame(state, 1 / 60);
    expect(state.phase).toBe('playing');

    // Play 8s, move right, pause mid-motion, resume, finish to 45s.
    setMoveDirection(state, 1);
    for (let i = 0; i < 480; i++) stepCatchGame(state, 1 / 60);
    expect(pauseCatchGame(state)).toBe(true);
    expect(resumeCatchGame(state)).toBe(true);

    // Move toward various spots during remainder
    setTargetX(state, 220);
    for (let i = 0; i < 900; i++) stepCatchGame(state, 1 / 60);
    setTargetX(state, 120);
    while (state.phase !== 'finished') {
      stepCatchGame(state, 1 / 60);
    }

    const summary = buildCatchRunSummary(state)!;
    expect(summary.durationMs).toBe(45000);
    const compact = encodeCompactReplay(summary.inputLog, summary.rulesVersion, summary.initialSockX);
    const decoded = decodeCompactReplay(compact);
    expect(decoded.events).toEqual(summary.inputLog);
    expect(decoded.initialSockX).toBeCloseTo(summary.initialSockX, 2);

    const verdict = verifyCatchRunReplay({
      seed,
      rulesVersion: CATCH_RULES_VERSION,
      replayInputs: compact,
      claimed: {
        score: summary.score,
        maxCombo: summary.maxCombo,
        caughtCount: summary.catches,
        missedCount: summary.misses,
      },
      serverElapsedMs: 46_200,
    });

    expect(verdict.authorityStatus).toBe('verified');
    expect(verdict.ok).toBe(true);
    expect(verdict.verifiedRun?.score).toBe(summary.score);
    expect(verdict.verifiedRun?.maxCombo).toBe(summary.maxCombo);

    const adapted = toCatchRunInput(summary, 'cn');
    expect(adapted.compactReplay).toEqual(compact);
    expect(adapted.inputLog).toEqual(summary.inputLog);
  });

  it('rejects tampered score/combo/counts, invalid seed/version, bad replay bounds, oversized payload, and speedhacks', () => {
    const seed = 987654;
    const inputs: CatchInputEvent[] = [
      { atMs: 0, kind: 'target', targetX: 120 },
      { atMs: 3000, kind: 'dir', dir: 1 },
      { atMs: 4500, kind: 'dir', dir: 0 },
      { atMs: 12000, kind: 'target', targetX: 240 },
    ];
    const { summary } = simulateCatchGameHeadless(seed, inputs, { hz: 60, skipCountdown: true });
    const goodClaim = {
      score: summary.score,
      maxCombo: summary.maxCombo,
      caughtCount: summary.catches,
      missedCount: summary.misses,
    };

    // Tampered score
    expect(
      verifyCatchRunReplay({
        seed,
        rulesVersion: CATCH_RULES_VERSION,
        replayInputs: inputs,
        claimed: { ...goodClaim, score: goodClaim.score + 5 },
        serverElapsedMs: 46_000,
      }).errorCode
    ).toBe('SCORE_MISMATCH');

    // Tampered maxCombo
    expect(
      verifyCatchRunReplay({
        seed,
        rulesVersion: CATCH_RULES_VERSION,
        replayInputs: inputs,
        claimed: { ...goodClaim, maxCombo: goodClaim.maxCombo + 1 },
        serverElapsedMs: 46_000,
      }).errorCode
    ).toBe('COMBO_MISMATCH');

    // Tampered caughtCount
    expect(
      verifyCatchRunReplay({
        seed,
        rulesVersion: CATCH_RULES_VERSION,
        replayInputs: inputs,
        claimed: { ...goodClaim, caughtCount: goodClaim.caughtCount + 1 },
        serverElapsedMs: 46_000,
      }).errorCode
    ).toBe('CATCH_COUNT_MISMATCH');

    // Wrong seed
    expect(
      verifyCatchRunReplay({
        seed: seed + 1,
        rulesVersion: CATCH_RULES_VERSION,
        replayInputs: inputs,
        claimed: goodClaim,
        serverElapsedMs: 46_000,
      }).authorityStatus
    ).toBe('rejected');

    // Unsupported rulesVersion
    expect(
      verifyCatchRunReplay({
        seed,
        rulesVersion: 'v99-hack',
        replayInputs: inputs,
        claimed: goodClaim,
        serverElapsedMs: 46_000,
      }).errorCode
    ).toBe('UNSUPPORTED_RULES_VERSION');

    // Speedhack (server elapsed < 44.5s)
    expect(
      verifyCatchRunReplay({
        seed,
        rulesVersion: CATCH_RULES_VERSION,
        replayInputs: inputs,
        claimed: goodClaim,
        serverElapsedMs: 12_000,
      }).errorCode
    ).toBe('MIN_DURATION_NOT_MET');

    // Validation rejections
    expect(
      validateCatchReplayInputs([
        { atMs: 1000, kind: 'dir', dir: 1 },
        { atMs: 500, kind: 'dir', dir: 0 },
      ]).errorCode
    ).toBe('NON_MONOTONIC_TIME');

    expect(
      validateCatchReplayInputs([{ atMs: 46_000, kind: 'dir', dir: 0 }]).errorCode
    ).toBe('OUT_OF_RANGE_TIME');

    expect(
      validateCatchReplayInputs([{ atMs: 0, kind: 'target', targetX: 999 }]).errorCode
    ).toBe('OUT_OF_RANGE_TARGET');

    expect(
      validateCatchReplayInputs([{ atMs: 0, kind: 'dir', dir: 2 as 1 }]).errorCode
    ).toBe('INVALID_DIR');

    const huge = Array.from({ length: 2500 }, (_, i) => ({
      atMs: i * 10,
      kind: 'target' as const,
      targetX: 150 + (i % 5),
    }));
    expect(JSON.stringify(huge).length).toBeGreaterThan(CATCH_REPLAY_MAX_BYTES);
    expect(validateCatchReplayInputs(huge).errorCode).toBe('REPLAY_TOO_LARGE');
  });

  it('keeps Edge Function handler fail-closed on auth, device revocation, ownership, spoofing, and replay verdicts', async () => {
    const seed = 1357911;
    const inputs: CatchInputEvent[] = [
      { atMs: 0, kind: 'target', targetX: 165 },
      { atMs: 10000, kind: 'target', targetX: 195 },
    ];
    const { summary } = simulateCatchGameHeadless(seed, inputs, { hz: 60, skipCountdown: true });
    const compact = encodeCompactReplay(summary.inputLog, CATCH_RULES_VERSION, summary.initialSockX);

    const startMs = Date.UTC(2026, 11, 26, 12, 0, 0);
    const makeRun = (overrides: Partial<StoredCatchRunRow> = {}): StoredCatchRunRow => ({
      id: 'run_uuid_1',
      roomId: 'room_1',
      playerSeat: 'cn',
      seed,
      rulesVersion: CATCH_RULES_VERSION,
      status: 'in_progress',
      authorityStatus: 'unverified',
      startedAtMs: startMs,
      ...overrides,
    });
    const cnAuth: AuthenticatedCatchUser = {
      userId: 'user_cn',
      roomId: 'room_1',
      seat: 'cn',
      deviceActive: true,
    };

    const makeReq = (body: unknown, method = 'POST') =>
      new Request('https://example.invalid/functions/v1/verify-catch-run', {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake' },
        body: method === 'POST' ? JSON.stringify(body) : undefined,
      });

    // 1. Unauthenticated -> 401
    const r401 = await handleVerifyCatchRun(makeReq({}), {
      verifyAuth: async () => null,
      loadRun: async () => makeRun(),
      finalizeRun: vi.fn(),
    });
    expect(r401.status).toBe(401);

    // 2. Revoked device -> 403
    const rDev = await handleVerifyCatchRun(makeReq({}), {
      verifyAuth: async () => ({ ...cnAuth, deviceActive: false }),
      loadRun: async () => makeRun(),
      finalizeRun: vi.fn(),
    });
    expect(rDev.status).toBe(403);

    // 3. Cross-seat / wrong owner -> 403
    const r403 = await handleVerifyCatchRun(
      makeReq({
        runId: 'run_uuid_1',
        claimed: { score: summary.score, maxCombo: summary.maxCombo, caughtCount: summary.catches, missedCount: summary.misses },
        replayInputs: compact,
      }),
      {
        verifyAuth: async () => ({ ...cnAuth, seat: 'cl' }),
        loadRun: async () => makeRun(),
        finalizeRun: vi.fn(),
        nowMs: () => startMs + 46_000,
      }
    );
    expect(r403.status).toBe(403);

    // 4. Valid run (ignores spoofed seed/seat in request body!) -> 200 verified
    const finalizeOk = vi.fn<
      (args: FinalizeVerifiedCatchRunArgs) => Promise<{ ok: boolean; starAwarded: boolean; familyUnlocked: boolean }>
    >(async () => ({ ok: true, starAwarded: true, familyUnlocked: false }));
    const r200 = await handleVerifyCatchRun(
      makeReq({
        runId: 'run_uuid_1',
        seed: 999999999, // spoofed, must be ignored!
        seat: 'cl', // spoofed, must be ignored!
        claimed: {
          score: summary.score,
          maxCombo: summary.maxCombo,
          caughtCount: summary.catches,
          missedCount: summary.misses,
        },
        replayInputs: compact,
      }),
      {
        verifyAuth: async () => cnAuth,
        loadRun: async () => makeRun(),
        finalizeRun: finalizeOk,
        nowMs: () => startMs + 46_000,
      }
    );
    expect(r200.status).toBe(200);
    const r200Body = (await r200.json()) as { authorityStatus: string; starAwarded: boolean };
    expect(r200Body.authorityStatus).toBe('verified');
    expect(r200Body.starAwarded).toBe(true);
    expect(finalizeOk).toHaveBeenCalledWith({
      p_run_id: 'run_uuid_1',
      p_status: 'verified',
      p_verified_score: summary.score,
      p_verified_max_combo: summary.maxCombo,
      p_verified_caught: summary.catches,
      p_verified_missed: summary.misses,
      p_reason: null,
    });

    // 5. Forged score -> 422 rejected, persists rejection w/ zeros
    const finalizeReject = vi.fn(async () => ({ ok: true }));
    const r422 = await handleVerifyCatchRun(
      makeReq({
        runId: 'run_uuid_1',
        claimed: {
          score: summary.score + 50,
          maxCombo: summary.maxCombo,
          caughtCount: summary.catches,
          missedCount: summary.misses,
        },
        replayInputs: compact,
      }),
      {
        verifyAuth: async () => cnAuth,
        loadRun: async () => makeRun(),
        finalizeRun: finalizeReject,
        nowMs: () => startMs + 46_000,
      }
    );
    expect(r422.status).toBe(422);
    expect(finalizeReject).toHaveBeenCalledWith({
      p_run_id: 'run_uuid_1',
      p_status: 'rejected',
      p_verified_score: 0,
      p_verified_max_combo: 0,
      p_verified_caught: 0,
      p_verified_missed: 0,
      p_reason: 'SCORE_MISMATCH',
    });

    // 6. Already finalized -> 409
    const r409 = await handleVerifyCatchRun(
      makeReq({
        runId: 'run_uuid_1',
        claimed: {
          score: summary.score,
          maxCombo: summary.maxCombo,
          caughtCount: summary.catches,
          missedCount: summary.misses,
        },
        replayInputs: compact,
      }),
      {
        verifyAuth: async () => cnAuth,
        loadRun: async () => makeRun({ status: 'submitted', authorityStatus: 'verified' }),
        finalizeRun: vi.fn(),
        nowMs: () => startMs + 46_000,
      }
    );
    expect(r409.status).toBe(409);

    // 7. Parses exact 0013 service_finalize_catch_verification envelope
    expect(
      parseFinalizeCatchRpcResponse({
        ok: true,
        data: { starAwarded: true, familyUnlocked: true, alreadyDone: false },
        snapshot: {},
      })
    ).toEqual({
      ok: true,
      alreadyFinalized: false,
      starAwarded: true,
      familyUnlocked: true,
      error: undefined,
    });
    expect(
      parseFinalizeCatchRpcResponse({
        ok: false,
        errorKey: 'error.catchChallengeAlreadyDone',
        data: { alreadyDone: true, authorityStatus: 'verified' },
      })
    ).toEqual({
      ok: false,
      alreadyFinalized: true,
      starAwarded: false,
      familyUnlocked: false,
      error: 'error.catchChallengeAlreadyDone',
    });
  });
});

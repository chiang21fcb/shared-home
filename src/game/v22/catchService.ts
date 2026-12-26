import { getPartnerId } from '@/data/config';
import { V22_CONFIG } from '@/data/v22/config';
import { checkFamilyPortraitMemory, tryAwardTreeStar } from '@/game/v22/christmasEngine';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import type {
  CatchActionResult,
  CatchChallenge,
  CatchChallengeResponse,
  CatchGameState,
  CatchRunInput,
  CatchRunRecord,
  FestiveStampId,
  PlayerId,
  RoomSnapshot,
} from '@/types/game';

const VALID_FESTIVE_STAMPS = new Set<FestiveStampId>([
  'fest_stamp_pine',
  'fest_stamp_cheers',
  'fest_stamp_spark',
  'fest_stamp_sock',
]);

export function createInitialCatchGameState(): CatchGameState {
  return {
    rulesVersion: V22_CONFIG.catchGame.rulesVersion,
    history: [],
    personalBest: { cn: 0, cl: 0 },
    challenges: [],
  };
}

function isValidCompletedRun(run: CatchRunInput): boolean {
  if (!run.runId || !run.rulesVersion) return false;
  if (!Number.isFinite(run.seed)) return false;
  if (!Number.isFinite(run.score) || run.score < 0 || run.score > V22_CONFIG.catchGame.maxScoreSanity) {
    return false;
  }
  if (!Number.isFinite(run.maxCombo) || run.maxCombo < 0) return false;
  if (!Number.isFinite(run.durationMs) || run.durationMs < V22_CONFIG.catchGame.minValidDurationMs) {
    return false;
  }
  return true;
}

/**
 * Records a completed Scheme B free-play run.
 * - Free runs NEVER spam footprints!
 * - Daily first valid completed run grants +1 tree star while season is active.
 * - Checks `memory_family` (tree lit + >=1 valid run).
 * - Deduplicated by runId and actionId.
 */
export function recordCatchRun(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  run: CatchRunInput,
  actionId: string,
  nowMs: number
): CatchActionResult<{ record: CatchRunRecord; starAwarded: boolean; familyUnlocked: boolean }> {
  if (run.playerSeat !== actor) {
    return { ok: false, snapshot, errorKey: 'error.catchWrongSeat' };
  }
  if (!isValidCompletedRun(run)) {
    return { ok: false, snapshot, errorKey: 'error.catchInvalidRun' };
  }
  const existing = snapshot.catchGame.history.find((entry) => entry.runId === run.runId);
  if (existing || hasProcessedAction(snapshot, actionId)) {
    return {
      ok: true,
      snapshot,
      data: {
        record: existing ?? {
          runId: run.runId,
          seed: run.seed,
          rulesVersion: run.rulesVersion,
          score: Math.floor(run.score),
          maxCombo: Math.floor(run.maxCombo),
          caughtCount: Math.max(0, Math.floor(run.caughtCount ?? 0)),
          missedCount: Math.max(0, Math.floor(run.missedCount ?? 0)),
          durationMs: run.durationMs,
          finishedAt: run.finishedAt,
          playerSeat: actor,
          challengeId: run.challengeId ?? null,
          starAwarded: false,
        },
        starAwarded: false,
        familyUnlocked: false,
      },
    };
  }

  const star = tryAwardTreeStar(snapshot, actor, 'catch_run', nowMs, { instanceId: run.runId });
  const record: CatchRunRecord = {
    runId: run.runId,
    seed: run.seed,
    rulesVersion: run.rulesVersion,
    score: Math.floor(run.score),
    maxCombo: Math.floor(run.maxCombo),
    caughtCount: Math.max(0, Math.floor(run.caughtCount ?? 0)),
    missedCount: Math.max(0, Math.floor(run.missedCount ?? 0)),
    durationMs: run.durationMs,
    finishedAt: run.finishedAt,
    playerSeat: actor,
    challengeId: run.challengeId ?? null,
    starAwarded: star.awarded > 0,
  };

  snapshot.catchGame.history.push(record);
  if (snapshot.catchGame.history.length > V22_CONFIG.catchGame.maxHistoryEntries) {
    snapshot.catchGame.history = snapshot.catchGame.history.slice(
      -V22_CONFIG.catchGame.maxHistoryEntries
    );
  }
  if (record.score > (snapshot.catchGame.personalBest[actor] ?? 0)) {
    snapshot.catchGame.personalBest[actor] = record.score;
  }

  const familyUnlocked = checkFamilyPortraitMemory(snapshot, actor, nowMs);
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return {
    ok: true,
    snapshot,
    data: { record, starAwarded: record.starAwarded, familyUnlocked },
  };
}

/**
 * Explicitly creates a same-seed challenge for the partner ("留给 TA 挑战").
 * Sending the same runId twice is idempotent and never spams duplicate footprints.
 */
export function createCatchChallenge(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  runId: string,
  actionId: string,
  nowMs: number
): CatchActionResult<CatchChallenge> {
  const existing = snapshot.catchGame.challenges.find((c) => c.sourceRunId === runId);
  if (existing) {
    if (hasProcessedAction(snapshot, actionId)) {
      return { ok: true, snapshot, data: { ...existing } };
    }
    return { ok: false, snapshot, errorKey: 'error.catchChallengeExists', data: { ...existing } };
  }
  const run = snapshot.catchGame.history.find((entry) => entry.runId === runId);
  if (!run) {
    return { ok: false, snapshot, errorKey: 'error.catchInvalidRun' };
  }
  if (run.playerSeat !== actor) {
    return { ok: false, snapshot, errorKey: 'error.catchWrongSeat' };
  }

  const targetSeat = getPartnerId(actor);
  const challenge: CatchChallenge = {
    id: `chl_${run.seed}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    sourceRunId: run.runId,
    challengerSeat: actor,
    targetSeat,
    seed: run.seed,
    rulesVersion: run.rulesVersion,
    originScore: run.score,
    originMaxCombo: run.maxCombo,
    createdAt: nowMs,
    response: null,
  };
  snapshot.catchGame.challenges.push(challenge);
  if (snapshot.catchGame.challenges.length > V22_CONFIG.catchGame.maxChallenges) {
    snapshot.catchGame.challenges = snapshot.catchGame.challenges.slice(
      -V22_CONFIG.catchGame.maxChallenges
    );
  }

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'catch_challenge_sent', actionId, nowMs, {
    challengeId: challenge.id,
    targetSeat,
    seed: challenge.seed,
    originScore: challenge.originScore,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...challenge } };
}

/**
 * Records the single formal response to a partner's same-seed challenge.
 * Enforces matching targetSeat, seed, and rulesVersion; handles ties warmly; retrying returns
 * the original response without duplicating footprints.
 */
export function respondCatchChallenge(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  challengeId: string,
  run: CatchRunInput,
  actionId: string,
  nowMs: number
): CatchActionResult<{ challenge: CatchChallenge; response: CatchChallengeResponse; alreadyDone: boolean }> {
  const challenge = snapshot.catchGame.challenges.find((c) => c.id === challengeId);
  if (!challenge) {
    return { ok: false, snapshot, errorKey: 'error.catchChallengeNotFound' };
  }
  if (challenge.targetSeat !== actor || run.playerSeat !== actor) {
    return { ok: false, snapshot, errorKey: 'error.catchWrongSeat' };
  }
  if (challenge.response !== null) {
    if (hasProcessedAction(snapshot, actionId) || challenge.response.runId === run.runId) {
      return {
        ok: true,
        snapshot,
        data: { challenge: { ...challenge }, response: { ...challenge.response }, alreadyDone: true },
      };
    }
    return {
      ok: false,
      snapshot,
      errorKey: 'error.catchChallengeAlreadyDone',
      data: { challenge: { ...challenge }, response: { ...challenge.response }, alreadyDone: true },
    };
  }
  if (challenge.seed !== run.seed || challenge.rulesVersion !== run.rulesVersion) {
    return { ok: false, snapshot, errorKey: 'error.catchChallengeSeedMismatch' };
  }
  if (!isValidCompletedRun(run)) {
    return { ok: false, snapshot, errorKey: 'error.catchInvalidRun' };
  }

  // Record the run for personalBest + daily star + family portrait eligibility.
  recordCatchRun(snapshot, actor, { ...run, challengeId }, `${actionId}_run`, nowMs);

  const score = Math.floor(run.score);
  const diff = score - challenge.originScore;
  const outcome: CatchChallengeResponse['outcome'] =
    diff > 0 ? 'win' : diff < 0 ? 'loss' : 'tie';

  const response: CatchChallengeResponse = {
    runId: run.runId,
    score,
    maxCombo: Math.floor(run.maxCombo),
    diff,
    outcome,
    completedAt: nowMs,
    completedBy: actor,
    replyStampId: null,
  };
  challenge.response = response;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'catch_challenge_completed', actionId, nowMs, {
    challengeId: challenge.id,
    originScore: challenge.originScore,
    responseScore: score,
    diff,
    outcome,
  });
  snapshot.updatedAt = nowMs;
  return {
    ok: true,
    snapshot,
    data: { challenge: { ...challenge }, response: { ...response }, alreadyDone: false },
  };
}

export function stampCatchChallenge(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  challengeId: string,
  stampId: FestiveStampId,
  nowMs: number
): CatchActionResult {
  const challenge = snapshot.catchGame.challenges.find((c) => c.id === challengeId);
  if (!challenge || !challenge.response) {
    return { ok: false, snapshot, errorKey: 'error.catchChallengeNotFound' };
  }
  if (challenge.challengerSeat !== actor && challenge.targetSeat !== actor) {
    return { ok: false, snapshot, errorKey: 'error.catchWrongSeat' };
  }
  if (!VALID_FESTIVE_STAMPS.has(stampId)) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }
  challenge.response.replyStampId = stampId;
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot };
}

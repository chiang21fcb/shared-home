/**
 * Browser/app entrypoint for Casa Mañana Scheme B minigame 《圣诞接礼物 / Atrapa los regalos》.
 * Re-exports the 100% pure, DOM-free core shared with `supabase/functions/verify-catch-run/`
 * and adds thin app-layer adapters (`toCatchRunInput` + `V22AssetId` typing).
 */

import type { V22AssetId } from '@/data/v22/assets';
import {
  CATCH_ASSET_IDS as CORE_CATCH_ASSET_IDS,
  encodeCompactReplay,
  type CatchGameRunSummary,
  type CatchInputEvent,
  type CatchViewportRect,
  type CompactCatchReplayPayload,
} from './catchGameCore';

export * from './catchGameCore';

/** Narrowed typed alias matching the 8 official V2.2 catch assets in `src/data/v22/assets.ts`. */
export const CATCH_ASSET_IDS: readonly V22AssetId[] = CORE_CATCH_ASSET_IDS;

/** Backward-compatible helper signature accepting DOMRectReadOnly or plain viewport rect. */
export type CatchClientRect = CatchViewportRect;

/**
 * Adapts a completed engine summary into the persistence payload shape expected by
 * `catchService.ts` / `useGameStore.recordCatchRun` / `respondCatchChallenge`.
 * Includes optional compact replay data for future cloud verification without breaking local callers.
 */
export function toCatchRunInput(
  summary: CatchGameRunSummary,
  playerSeat: 'cn' | 'cl'
): {
  runId: string;
  seed: number;
  rulesVersion: string;
  score: number;
  maxCombo: number;
  caughtCount: number;
  missedCount: number;
  durationMs: number;
  finishedAt: number;
  playerSeat: 'cn' | 'cl';
  challengeId: string | null;
  initialSockX: number;
  inputLog: CatchInputEvent[];
  compactReplay: CompactCatchReplayPayload;
} {
  return {
    runId: summary.runId,
    seed: summary.seed,
    rulesVersion: summary.rulesVersion,
    score: summary.score,
    maxCombo: summary.maxCombo,
    caughtCount: summary.catches,
    missedCount: summary.misses,
    durationMs: summary.durationMs,
    finishedAt: summary.finishedAtMs,
    playerSeat,
    challengeId: summary.challengeId ?? null,
    initialSockX: summary.initialSockX,
    inputLog: summary.inputLog.map((e) => ({ ...e })),
    compactReplay: encodeCompactReplay(summary.inputLog, summary.rulesVersion, summary.initialSockX),
  };
}

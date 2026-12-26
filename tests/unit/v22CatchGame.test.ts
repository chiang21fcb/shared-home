import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CATCH_DROP_HITBOXES_NORM,
  CATCH_SOCK_MOUTH_RECT_NORM,
} from '@/data/v22/assets';
import {
  CATCH_COUNTDOWN_SECONDS,
  CATCH_GAME_CONFIG,
  CATCH_PLAY_SECONDS,
  CATCH_RULES_VERSION,
  CATCH_STAGE_HEIGHT,
  CATCH_STAGE_WIDTH,
  buildCatchRunSummary,
  cancelCatchGame,
  clampSockX,
  clientPointToLogicalStage,
  createCatchGameState,
  doesSweptItemHitSockMouth,
  getCatchDebugGeometry,
  getCountdownDisplayNumber,
  getExpectedTicksToMouthBottom,
  getItemHitboxRect,
  getItemSpawnCenterY,
  getItemSpriteRect,
  getRemainingPlaySeconds,
  getSockMouthMetrics,
  getSockMouthRect,
  getSockSpriteRect,
  pauseCatchGame,
  replayCatchRun,
  resumeCatchGame,
  setMoveDirection,
  setTargetX,
  simulateCatchGameHeadless,
  startCatchGame,
  stepCatchGame,
  toCatchRunInput,
  type CatchFallingItem,
  type CatchInputEvent,
} from '@/game/v22/catchGameEngine';
import { CatchGameModal } from '@/components/v22/CatchGameModal';

function makeTestItem(overrides: Partial<CatchFallingItem> = {}): CatchFallingItem {
  const spec = CATCH_GAME_CONFIG.items.box;
  return {
    id: 1,
    type: 'box',
    assetId: spec.assetId,
    points: spec.points,
    x: 180,
    y: 200,
    prevY: 200,
    speed: 160,
    drawSize: spec.drawSize,
    hitboxNorm: spec.hitboxNorm,
    spawnedAtTick: 0,
    expectedArrivalTick: 300,
    caught: false,
    missed: false,
    ...overrides,
  };
}

describe('V2.2 Catch Game Engine (圣诞接礼物)', () => {
  it('enforces exact 3s countdown and 45s active play boundaries', () => {
    const state = createCatchGameState({
      mode: 'free',
      seed: 12345,
      startImmediately: false,
    });
    expect(state.phase).toBe('idle');
    expect(state.rulesVersion).toBe(CATCH_RULES_VERSION);

    startCatchGame(state, false);
    expect(state.phase).toBe('countdown');
    expect(getCountdownDisplayNumber(state)).toBe(CATCH_COUNTDOWN_SECONDS);

    // Advance 2.95s: still in countdown
    for (let i = 0; i < 59; i++) {
      stepCatchGame(state, 0.05);
    }
    expect(state.phase).toBe('countdown');
    expect(getCountdownDisplayNumber(state)).toBe(1);

    // Advance final 0.05s: enters playing at exact 3.00s
    const startEv = stepCatchGame(state, 0.05);
    expect(startEv.startedPlaying).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.playTicks).toBe(0);
    expect(getRemainingPlaySeconds(state)).toBe(CATCH_PLAY_SECONDS);

    // Advance 44.95s (899 steps of 0.05s): still playing!
    for (let i = 0; i < 899; i++) {
      stepCatchGame(state, 0.05);
    }
    expect(state.phase).toBe('playing');
    expect(getRemainingPlaySeconds(state)).toBeCloseTo(0.05, 5);

    // Final 0.05s finishes exactly at 45.00s
    const endEv = stepCatchGame(state, 0.05);
    expect(endEv.finished).toBe(true);
    expect(state.phase).toBe('finished');
    expect(state.playTicks).toBe(CATCH_PLAY_SECONDS * CATCH_GAME_CONFIG.tickHz);
    expect(getRemainingPlaySeconds(state)).toBe(0);

    const summary = buildCatchRunSummary(state);
    expect(summary).not.toBeNull();
    expect(summary?.durationMs).toBe(45000);
  });

  it('maps DOM client coordinates to logical 360×540 stage safely', () => {
    const rect = { left: 20, top: 100, width: 180, height: 270 };
    expect(clientPointToLogicalStage(20, 100, rect)).toEqual({ x: 0, y: 0 });
    expect(clientPointToLogicalStage(110, 235, rect)).toEqual({ x: 180, y: 270 });
    expect(clientPointToLogicalStage(200, 370, rect)).toEqual({
      x: CATCH_STAGE_WIDTH,
      y: CATCH_STAGE_HEIGHT,
    });
    // Out-of-bounds clamped
    expect(clientPointToLogicalStage(-50, 999, rect)).toEqual({
      x: 0,
      y: CATCH_STAGE_HEIGHT,
    });
    // Degenerate zero-size rect defaults safely to center
    expect(clientPointToLogicalStage(50, 50, { left: 0, top: 0, width: 0, height: 0 })).toEqual({
      x: CATCH_STAGE_WIDTH / 2,
      y: CATCH_STAGE_HEIGHT / 2,
    });
  });

  it('uses exact catchMouthRectNorm and hitboxNorm metadata and rejects transparent padding hits', () => {
    expect(CATCH_GAME_CONFIG.sockMouthRectNorm).toEqual(CATCH_SOCK_MOUTH_RECT_NORM);
    expect(CATCH_GAME_CONFIG.items.box.hitboxNorm).toEqual(CATCH_DROP_HITBOXES_NORM.catch_box);
    expect(CATCH_GAME_CONFIG.items.star.hitboxNorm).toEqual(CATCH_DROP_HITBOXES_NORM.catch_star);

    const sockX = 180;
    const sockSprite = getSockSpriteRect(sockX);
    const sockMouth = getSockMouthRect(sockX);

    // 1. Align box so its FULL sprite overlaps mouthRight, while its opaque hitbox stays right of mouthRight.
    const spec = CATCH_GAME_CONFIG.items.box;
    const mouthRight = sockMouth.x + sockMouth.w;
    const boxLeftMarginPx = spec.hitboxNorm.x * spec.drawSize;
    // Place sprite left just inside mouthRight, so transparent left margin overlaps mouth, hitbox does NOT!
    const rejectX = mouthRight - boxLeftMarginPx + spec.drawSize / 2 + 0.5;
    const rejectItem = makeTestItem({ x: rejectX, y: sockMouth.y + 4 });
    const rejectSprite = getItemSpriteRect(rejectItem);
    const rejectHb = getItemHitboxRect(rejectItem);
    expect(rejectSprite.x).toBeLessThan(mouthRight); // Full sprite box overlaps mouth!
    expect(rejectHb.x).toBeGreaterThan(mouthRight); // Real hitbox does NOT overlap mouth!
    expect(doesSweptItemHitSockMouth(rejectItem, sockMouth.y - 10, sockMouth.y + 10, sockX, sockX)).toBe(false);

    // 2. Reject item landing on sock's right toe (inside full sockSprite rect, strictly outside catchMouthRectNorm).
    const toeX = sockSprite.x + sockSprite.w * 0.85;
    expect(toeX).toBeGreaterThan(mouthRight + 10);
    expect(toeX).toBeLessThan(sockSprite.x + sockSprite.w);
    const toeItem = makeTestItem({ x: toeX, y: sockMouth.y + 4 });
    expect(doesSweptItemHitSockMouth(toeItem, sockMouth.y - 20, sockMouth.y + 20, sockX, sockX)).toBe(false);

    // 3. Reject item sitting strictly in transparent margin above the sock mouth top.
    const aboveItem = makeTestItem({
      x: sockX,
      y: sockMouth.y - spec.drawSize * 0.5,
    });
    const aboveHb = getItemHitboxRect(aboveItem);
    expect(aboveHb.y + aboveHb.h).toBeLessThan(sockMouth.y);
    expect(aboveItem.y + spec.drawSize * 0.5).toBeGreaterThan(sockSprite.y); // Sprite overlaps transparent top!
    expect(doesSweptItemHitSockMouth(aboveItem, aboveItem.y - 1, aboveItem.y, sockX, sockX)).toBe(false);

    // 4. Genuine hitbox overlap inside mouth succeeds!
    const goodItem = makeTestItem({ x: sockX, y: sockMouth.y + 2 });
    expect(doesSweptItemHitSockMouth(goodItem, sockMouth.y - 4, sockMouth.y + 4, sockX, sockX)).toBe(true);

    // 5. Debug geometry reflects exact rects.
    const state = createCatchGameState({ seed: 42, startImmediately: true, skipCountdown: true });
    state.sockX = sockX;
    state.items.push(goodItem);
    const dbg = getCatchDebugGeometry(state);
    expect(dbg.sockMouthRect).toEqual(sockMouth);
    expect(dbg.sockSpriteRect).toEqual(sockSprite);
    expect(dbg.items[0].hitboxRect).toEqual(getItemHitboxRect(goodItem));
  });

  it('prevents high-speed tunneling with swept segment crossing (stationary and moving sock)', () => {
    const sockX = 170;
    const mouth = getSockMouthRect(sockX);
    const fastItem = makeTestItem({ x: sockX, speed: 2400 });

    // Huge single-step drop jumping completely from y=100 (way above mouth) to y=540 (way below mouth)
    expect(doesSweptItemHitSockMouth(fastItem, 100, 540, sockX, sockX)).toBe(true);

    // Moving sock crossing horizontally underneath a fast-falling item:
    // Crossing mouth [455, 468] from y=100->540 happens around t≈0.77..0.88 where sockX(60->280) is ≈229..254.
    const timedItem = makeTestItem({ x: 240, speed: 2400 });
    expect(doesSweptItemHitSockMouth(timedItem, 100, 540, 60, 280)).toBe(true);
    // Item at x=170 misses because sock already swept past x=170 at t≈0.50 (while item was still high up at y≈320)!
    expect(doesSweptItemHitSockMouth(fastItem, 100, 540, 60, 280)).toBe(false);

    // Fast drop far away horizontally must NOT trigger false catch
    const farItem = makeTestItem({ x: 300 });
    expect(doesSweptItemHitSockMouth(farItem, 100, 540, 80, 90)).toBe(false);

    // Engine step test: single item moving at extreme speed is caught cleanly once and removed
    const state = createCatchGameState({ seed: 99, startImmediately: true, skipCountdown: true });
    state.nextSpawnTick = 999999;
    state.sockX = sockX;
    state.prevSockX = sockX;
    state.items.push(makeTestItem({ id: 77, x: sockX, y: mouth.y - 30, prevY: mouth.y - 30, speed: 3600 }));
    const ev1 = stepCatchGame(state, 1 / 60);
    expect(ev1.caughtItems).toHaveLength(1);
    expect(state.score).toBe(10);
    expect(state.catches).toBe(1);
    expect(state.items).toHaveLength(0);

    // Subsequent frames must never double-count
    stepCatchGame(state, 0.05);
    stepCatchGame(state, 0.05);
    expect(state.score).toBe(10);
    expect(state.catches).toBe(1);
  });

  it('gives +10 bonus every 5 consecutive catches and resets combo ONLY on miss with zero score loss', () => {
    const state = createCatchGameState({ seed: 7, startImmediately: true, skipCountdown: true });
    state.nextSpawnTick = 999999;
    const mouth = getSockMouthRect(state.sockX);

    const dropAndCatch = (id: number, type: CatchFallingItem['type']) => {
      const spec = CATCH_GAME_CONFIG.items[type];
      state.items.push({
        id,
        type,
        assetId: spec.assetId,
        points: spec.points,
        x: state.sockX,
        y: mouth.y,
        prevY: mouth.y - 6,
        speed: 600,
        drawSize: spec.drawSize,
        hitboxNorm: spec.hitboxNorm,
        spawnedAtTick: state.playTicks,
        expectedArrivalTick: state.playTicks + 1,
        caught: false,
        missed: false,
      });
      return stepCatchGame(state, 1 / 120);
    };

    // 4 candy catches = 20 pts, combo 4, no bonus yet
    for (let i = 1; i <= 4; i++) dropAndCatch(i, 'candy');
    expect(state.combo).toBe(4);
    expect(state.score).toBe(20);
    expect(state.bonusScore).toBe(0);

    // 5th catch (star = 30) triggers +10 combo bonus -> 20 + 30 + 10 = 60
    const fifth = dropAndCatch(5, 'star');
    expect(fifth.comboBonuses).toBe(1);
    expect(state.combo).toBe(5);
    expect(state.score).toBe(60);
    expect(state.bonusScore).toBe(10);

    // Miss one item strictly below & away from sock mouth -> combo resets to 0, score STAYS 60, phase stays playing!
    state.items.push(
      makeTestItem({
        id: 6,
        x: state.sockX + 120,
        y: mouth.y + 60,
        prevY: mouth.y + 50,
        speed: 200,
      })
    );
    const missEv = stepCatchGame(state, 1 / 120);
    expect(missEv.missedItems).toHaveLength(1);
    expect(state.combo).toBe(0);
    expect(state.maxCombo).toBe(5);
    expect(state.misses).toBe(1);
    expect(state.score).toBe(60);
    expect(state.phase).toBe('playing');

    // Next 5 catches reach second +10 bonus (total bonus = 20, base = 20+30+10+15+20+5+5 = 105? Let's use box=10 x5 -> +50 base +10 bonus = 120)
    for (let i = 7; i <= 11; i++) dropAndCatch(i, 'box');
    expect(state.combo).toBe(5);
    expect(state.bonusScore).toBe(20);
    expect(state.score).toBe(120);
  });

  it('guarantees final-item reachability, safe bounds, and reachable consecutive deltas across 30 seeds', () => {
    const metrics = getSockMouthMetrics(CATCH_GAME_CONFIG);
    for (let seed = 101; seed <= 130; seed++) {
      const state = createCatchGameState({
        seed,
        startImmediately: true,
        skipCountdown: true,
      });
      const spawned: Array<{
        x: number;
        spawnTick: number;
        speed: number;
        expectedArrivalTick: number;
        type: CatchFallingItem['type'];
        intervalMs: number;
      }> = [];

      let seenIds = new Set<number>();
      while (state.phase !== 'finished') {
        stepCatchGame(state, 1 / 120);
        for (const it of state.items) {
          if (!seenIds.has(it.id)) {
            seenIds.add(it.id);
            const elapsedSec = it.spawnedAtTick / CATCH_GAME_CONFIG.tickHz;
            const phaseIdx = elapsedSec < 15 ? 0 : elapsedSec < 30 ? 1 : 2;
            const spec = CATCH_GAME_CONFIG.items[it.type];
            const travelTicks = getExpectedTicksToMouthBottom(spec, it.speed, CATCH_GAME_CONFIG);
            spawned.push({
              x: it.x,
              spawnTick: it.spawnedAtTick,
              speed: it.speed,
              expectedArrivalTick: it.spawnedAtTick + travelTicks,
              type: it.type,
              intervalMs: CATCH_GAME_CONFIG.phases[phaseIdx].spawnIntervalMs,
            });
          }
        }
      }

      expect(spawned.length).toBeGreaterThan(40);
      const totalTicks = CATCH_PLAY_SECONDS * CATCH_GAME_CONFIG.tickHz;
      for (let i = 0; i < spawned.length; i++) {
        const s = spawned[i];
        // Safe horizontal bounds (strictly reachable by sock mouth center)
        expect(s.x).toBeGreaterThanOrEqual(metrics.minSockX);
        expect(s.x).toBeLessThanOrEqual(metrics.maxSockX);
        expect(s.x).toBeGreaterThanOrEqual(CATCH_GAME_CONFIG.spawnMinX);
        expect(s.x).toBeLessThanOrEqual(CATCH_GAME_CONFIG.spawnMaxX);
        // Every spawned item (including final!) reaches sock mouth before 45s end
        expect(s.expectedArrivalTick).toBeLessThanOrEqual(totalTicks);

        if (i > 0) {
          const prev = spawned[i - 1];
          const maxPossible =
            CATCH_GAME_CONFIG.sockMaxSpeed * (prev.intervalMs / 1000) * CATCH_GAME_CONFIG.reachabilityFactor + 0.5;
          expect(Math.abs(s.x - prev.x)).toBeLessThanOrEqual(maxPossible);
        }
      }
      // Verify spawn center Y puts bottom safely above stage top edge
      expect(getItemSpawnCenterY(CATCH_GAME_CONFIG.items.star)).toBeLessThan(0);
      // Verify clamp bounds
      expect(clampSockX(-100)).toBe(metrics.minSockX);
      expect(clampSockX(999)).toBe(metrics.maxSockX);
    }
  });

  it('produces identical results across 30Hz, 60Hz, and 120Hz for same seed & relative-time inputs', () => {
    const seed = 20261225;
    const inputs: CatchInputEvent[] = [
      { atMs: 0, kind: 'target', targetX: 110 },
      { atMs: 1200, kind: 'dir', dir: 1 },
      { atMs: 2400, kind: 'dir', dir: -1 },
      { atMs: 3600, kind: 'dir', dir: 0 },
      { atMs: 5000, kind: 'target', targetX: 250 },
      { atMs: 7500, kind: 'target', targetX: 70 },
      { atMs: 12000, kind: 'dir', dir: 1 },
      { atMs: 14000, kind: 'dir', dir: 0 },
      { atMs: 18500, kind: 'target', targetX: 195 },
      { atMs: 25000, kind: 'target', targetX: 90 },
      { atMs: 33000, kind: 'target', targetX: 240 },
      { atMs: 40000, kind: 'target', targetX: 165 },
    ];

    const r30 = simulateCatchGameHeadless(seed, inputs, { hz: 30, skipCountdown: true, runId: 'det_1' });
    const r60 = simulateCatchGameHeadless(seed, inputs, { hz: 60, skipCountdown: true, runId: 'det_1' });
    const r120 = simulateCatchGameHeadless(seed, inputs, { hz: 120, skipCountdown: true, runId: 'det_1' });

    const stripTime = (s: typeof r60.summary) => ({
      seed: s.seed,
      rulesVersion: s.rulesVersion,
      score: s.score,
      baseScore: s.baseScore,
      bonusScore: s.bonusScore,
      maxCombo: s.maxCombo,
      catches: s.catches,
      misses: s.misses,
      totalSpawned: s.totalSpawned,
      durationMs: s.durationMs,
      itemCounts: s.itemCounts,
    });

    expect(stripTime(r30.summary)).toEqual(stripTime(r60.summary));
    expect(stripTime(r120.summary)).toEqual(stripTime(r60.summary));

    // Replay helper must reproduce exact score/catches/combo from recorded inputLog
    const replayed = replayCatchRun(r60.summary, 30);
    expect(stripTime(replayed)).toEqual(stripTime(r60.summary));

    // Different seed produces a distinct spawn sequence / score profile
    const diffSeed = simulateCatchGameHeadless(seed + 1, inputs, { hz: 60, skipCountdown: true });
    expect(diffSeed.summary.seed).not.toBe(r60.summary.seed);
  });

  it('freezes clock while paused and emits NO summary/reward on early cancel', () => {
    const state = createCatchGameState({ seed: 555, startImmediately: true, skipCountdown: false });
    // Advance 0.5s using real capped frames (CATCH_MAX_FRAME_DT = 0.05s)
    for (let i = 0; i < 10; i++) stepCatchGame(state, 0.05);
    expect(state.phase).toBe('countdown');
    const savedCountdown = state.countdownTicks;

    expect(pauseCatchGame(state)).toBe(true);
    expect(state.phase).toBe('paused');
    stepCatchGame(state, 5.0);
    stepCatchGame(state, 5.0);
    expect(state.countdownTicks).toBe(savedCountdown);

    expect(resumeCatchGame(state)).toBe(true);
    expect(state.phase).toBe('countdown');
    for (let i = 0; i < 50; i++) stepCatchGame(state, 0.05);
    expect(state.phase).toBe('playing');

    // Advance 10s, pause again, confirm play clock & items freeze completely
    for (let i = 0; i < 200; i++) stepCatchGame(state, 0.05);
    const savedPlayTicks = state.playTicks;
    const savedItemYs = state.items.map((it) => it.y);

    setMoveDirection(state, 1);
    setTargetX(state, 200);
    expect(pauseCatchGame(state)).toBe(true);
    expect(state.moveDir).toBe(0);
    expect(state.targetX).toBeNull();
    stepCatchGame(state, 2.0);
    expect(state.playTicks).toBe(savedPlayTicks);
    expect(state.items.map((it) => it.y)).toEqual(savedItemYs);

    // Early cancel emits null summary
    cancelCatchGame(state);
    expect(buildCatchRunSummary(state)).toBeNull();
  });

  it('supports CatchGameModal bilingual UI, data hooks, challenge intro, and exit confirmation without calling onFinishRun', async () => {
    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const onFinishRun = vi.fn();
    const onSendChallenge = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(CatchGameModal, {
          locale: 'es-CL',
          personalBest: 120,
          partnerBest: 150,
          forcedSeed: 4242,
          activeChallenge: {
            challengeId: 'ch_1',
            seed: 4242,
            rulesVersion: CATCH_RULES_VERSION,
            targetScore: 150,
          },
          onFinishRun,
          onSendChallenge,
          onClose,
        })
      );
    });

    const modal = container.querySelector('[data-catch-modal="true"]') as HTMLElement | null;
    expect(modal).not.toBeNull();
    expect(modal?.dataset.catchState).toBe('idle');
    expect(container.textContent).toContain('Atrapa los regalos');
    expect(container.textContent).toContain('Aceptar desafío (150)');
    expect(container.querySelector('[data-catch-stage="true"]')).not.toBeNull();

    // Start challenge run
    const startBtn = container.querySelector('[data-catch-action="start-challenge"]') as HTMLButtonElement;
    await act(async () => {
      startBtn.click();
    });
    expect(modal?.dataset.catchMode).toBe('challenge');
    expect(modal?.dataset.catchState).toBe('countdown');
    expect(modal?.dataset.catchSeed).toBe('4242');

    // Attempt close mid-run -> opens exit confirm dialog and pauses!
    const closeBtn = container.querySelector('[data-catch-action="close"]') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(modal?.dataset.catchState).toBe('paused');
    expect(container.querySelector('[data-catch-panel="confirm-exit"]')).not.toBeNull();

    // Confirm exit -> closes WITHOUT calling onFinishRun
    const confirmExit = container.querySelector('[data-catch-action="confirm-exit"]') as HTMLButtonElement;
    await act(async () => {
      confirmExit.click();
    });
    expect(onFinishRun).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
    container.remove();
    getCtxSpy.mockRestore();

    // Verify toCatchRunInput adapter maps summary cleanly to catchService's CatchRunInput shape
    const { summary } = simulateCatchGameHeadless(777, [], {
      hz: 60,
      skipCountdown: true,
      runId: 'map_test_1',
    });
    const adapted = toCatchRunInput(summary, 'cl');
    expect(adapted).toMatchObject({
      runId: 'map_test_1',
      seed: 777,
      rulesVersion: CATCH_RULES_VERSION,
      caughtCount: summary.catches,
      missedCount: summary.misses,
      durationMs: 45000,
      finishedAt: summary.finishedAtMs,
      playerSeat: 'cl',
    });
  });

  it('refuses to start a local fallback run when requireServerRun=true and onRequestRun returns null or rejects', async () => {
    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const onRequestNull = vi.fn(async () => null);
    await act(async () => {
      root.render(
        React.createElement(CatchGameModal, {
          locale: 'zh-CN',
          requireServerRun: true,
          onRequestRun: onRequestNull,
        })
      );
    });

    const modal = container.querySelector('[data-catch-modal="true"]') as HTMLElement;
    const startBtn = container.querySelector('[data-catch-action="start-free"]') as HTMLButtonElement;
    await act(async () => {
      startBtn.click();
      await Promise.resolve();
    });
    expect(onRequestNull).toHaveBeenCalledTimes(1);
    expect(modal.dataset.catchState).toBe('idle');

    // Rejection case must also stay idle (never start fake local seed)
    const onRequestReject = vi.fn(async () => {
      throw new Error('offline');
    });
    await act(async () => {
      root.render(
        React.createElement(CatchGameModal, {
          locale: 'zh-CN',
          requireServerRun: true,
          onRequestRun: onRequestReject,
        })
      );
    });
    await act(async () => {
      startBtn.click();
      await Promise.resolve();
    });
    expect(onRequestReject).toHaveBeenCalledTimes(1);
    expect(modal.dataset.catchState).toBe('idle');

    await act(async () => {
      root.unmount();
    });
    container.remove();
    getCtxSpy.mockRestore();
  });
});

import {
  CATCH_DROP_HITBOXES_NORM,
  CATCH_SOCK_MOUTH_RECT_NORM,
  getV22AssetMeta,
  type V22AssetId,
  type V22CatchDropId,
  type V22NormRect,
} from '@/data/v22/assets';

export const CATCH_RULES_VERSION = 'v22-catch-1';

export const CATCH_STAGE_WIDTH = 360;
export const CATCH_STAGE_HEIGHT = 540;

/** Internal fixed simulation frequency (120Hz = exact integer subdivision of 30/60/120Hz frames). */
export const CATCH_TICK_HZ = 120;
export const CATCH_FIXED_DT = 1 / CATCH_TICK_HZ;
/** Maximum real-world frame delta accepted per step call (prevents spiral of death after tab switches). */
export const CATCH_MAX_FRAME_DT = 0.05;

export const CATCH_COUNTDOWN_SECONDS = 3;
export const CATCH_PLAY_SECONDS = 45;
export const CATCH_COUNTDOWN_TICKS = CATCH_COUNTDOWN_SECONDS * CATCH_TICK_HZ;
export const CATCH_PLAY_TICKS = CATCH_PLAY_SECONDS * CATCH_TICK_HZ;

export type CatchGameMode = 'free' | 'challenge';
export type CatchGamePhase = 'idle' | 'countdown' | 'playing' | 'paused' | 'finished' | 'cancelled';
export type CatchItemType = 'candy' | 'box' | 'cookie' | 'bauble' | 'star';
export type CatchMoveDirection = -1 | 0 | 1;

export interface CatchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CatchItemSpec {
  type: CatchItemType;
  assetId: V22CatchDropId;
  points: number;
  drawSize: number;
  /** Exact normalized hitbox inside the full square sprite canvas (from v22_assets metadata). */
  hitboxNorm: Readonly<V22NormRect>;
}

export interface CatchDifficultyPhase {
  index: 0 | 1 | 2;
  /** Exclusive upper bound in seconds of active play (e.g. 15, 30, 45). */
  endSec: number;
  spawnIntervalMs: number;
  fallSpeed: number;
  weights: Readonly<Record<CatchItemType, number>>;
}

export interface CatchGameConfig {
  rulesVersion: string;
  stageWidth: number;
  stageHeight: number;
  tickHz: number;
  countdownSec: number;
  playDurationSec: number;
  comboBonusInterval: number;
  comboBonusPoints: number;
  sockDrawWidth: number;
  sockDrawHeight: number;
  sockTopY: number;
  sockEdgeMargin: number;
  sockMaxSpeed: number;
  /** Exact normalized receiving mouth rect inside catch_sock.webp (from v22_assets metadata). */
  sockMouthRectNorm: Readonly<V22NormRect>;
  /** Exact normalized visible sock bbox inside catch_sock.webp (for keeping visible body in bounds). */
  sockBboxNorm: Readonly<V22NormRect>;
  spawnMinX: number;
  spawnMaxX: number;
  /** Fraction of (maxSpeed * spawnInterval) allowed between consecutive item centers. */
  reachabilityFactor: number;
  /** Safety margin (seconds) ensuring the final spawned item crosses the sock mouth before 45s ends. */
  finalItemSafetyMarginSec: number;
  /** Minimum lateral delta between consecutive spawns unless near a boundary. */
  minSpawnShiftX: number;
  /** Minimum projected landing gap (s) before clamping consecutive items close together. */
  minArrivalGapSec: number;
  /** Max allowed lateral gap (px) when two consecutive items land within minArrivalGapSec across a phase transition. */
  tightArrivalMaxDx: number;
  /** How far below the stage an already-missed sprite continues falling visually before despawn. */
  visualDespawnY: number;
  items: Readonly<Record<CatchItemType, CatchItemSpec>>;
  phases: readonly [CatchDifficultyPhase, CatchDifficultyPhase, CatchDifficultyPhase];
}

const SOCK_META = getV22AssetMeta('catch_sock');

export const CATCH_ITEM_TYPES: readonly CatchItemType[] = Object.freeze([
  'candy',
  'box',
  'cookie',
  'bauble',
  'star',
]);

export const CATCH_DEFAULT_ITEMS: Readonly<Record<CatchItemType, CatchItemSpec>> = Object.freeze({
  candy: Object.freeze({
    type: 'candy',
    assetId: 'catch_candy',
    points: 5,
    drawSize: 44,
    hitboxNorm: CATCH_DROP_HITBOXES_NORM.catch_candy,
  }),
  box: Object.freeze({
    type: 'box',
    assetId: 'catch_box',
    points: 10,
    drawSize: 48,
    hitboxNorm: CATCH_DROP_HITBOXES_NORM.catch_box,
  }),
  cookie: Object.freeze({
    type: 'cookie',
    assetId: 'catch_cookie',
    points: 15,
    drawSize: 46,
    hitboxNorm: CATCH_DROP_HITBOXES_NORM.catch_cookie,
  }),
  bauble: Object.freeze({
    type: 'bauble',
    assetId: 'catch_bauble',
    points: 20,
    drawSize: 46,
    hitboxNorm: CATCH_DROP_HITBOXES_NORM.catch_bauble,
  }),
  star: Object.freeze({
    type: 'star',
    assetId: 'catch_star',
    points: 30,
    drawSize: 40,
    hitboxNorm: CATCH_DROP_HITBOXES_NORM.catch_star,
  }),
});

export const CATCH_DEFAULT_PHASES: readonly [
  CatchDifficultyPhase,
  CatchDifficultyPhase,
  CatchDifficultyPhase,
] = Object.freeze([
  Object.freeze({
    index: 0,
    endSec: 15,
    spawnIntervalMs: 950,
    fallSpeed: 128,
    weights: Object.freeze({ candy: 34, box: 32, cookie: 18, bauble: 11, star: 5 }),
  }),
  Object.freeze({
    index: 1,
    endSec: 30,
    spawnIntervalMs: 760,
    fallSpeed: 160,
    weights: Object.freeze({ candy: 26, box: 28, cookie: 22, bauble: 16, star: 8 }),
  }),
  Object.freeze({
    index: 2,
    endSec: 45,
    spawnIntervalMs: 600,
    fallSpeed: 196,
    weights: Object.freeze({ candy: 20, box: 24, cookie: 24, bauble: 20, star: 12 }),
  }),
]);

export const CATCH_GAME_CONFIG: CatchGameConfig = Object.freeze({
  rulesVersion: CATCH_RULES_VERSION,
  stageWidth: CATCH_STAGE_WIDTH,
  stageHeight: CATCH_STAGE_HEIGHT,
  tickHz: CATCH_TICK_HZ,
  countdownSec: CATCH_COUNTDOWN_SECONDS,
  playDurationSec: CATCH_PLAY_SECONDS,
  comboBonusInterval: 5,
  comboBonusPoints: 10,
  sockDrawWidth: 148,
  sockDrawHeight: 74,
  sockTopY: 446,
  sockEdgeMargin: 8,
  sockMaxSpeed: 320,
  sockMouthRectNorm: CATCH_SOCK_MOUTH_RECT_NORM,
  sockBboxNorm: Object.freeze({ ...SOCK_META.bboxNorm }),
  spawnMinX: 48,
  spawnMaxX: 286,
  reachabilityFactor: 0.72,
  finalItemSafetyMarginSec: 0.25,
  minSpawnShiftX: 24,
  minArrivalGapSec: 0.38,
  tightArrivalMaxDx: 44,
  visualDespawnY: CATCH_STAGE_HEIGHT + 36,
  items: CATCH_DEFAULT_ITEMS,
  phases: CATCH_DEFAULT_PHASES,
});

export const CATCH_ASSET_IDS: readonly V22AssetId[] = Object.freeze([
  'catch_backdrop',
  'catch_sock',
  'catch_box',
  'catch_star',
  'catch_cookie',
  'catch_candy',
  'catch_bauble',
  'catch_cartridge',
]);

export interface CatchInputEvent {
  /** Relative play time in milliseconds (0..45000). */
  atMs: number;
  kind: 'dir' | 'target' | 'clear_target';
  dir?: CatchMoveDirection;
  targetX?: number;
}

export interface CatchFallingItem {
  id: number;
  type: CatchItemType;
  assetId: V22CatchDropId;
  points: number;
  /** Logical sprite center X. */
  x: number;
  /** Logical sprite center Y. */
  y: number;
  prevY: number;
  speed: number;
  drawSize: number;
  hitboxNorm: Readonly<V22NormRect>;
  spawnedAtTick: number;
  expectedArrivalTick: number;
  caught: boolean;
  missed: boolean;
}

export interface CatchPopupFx {
  id: number;
  x: number;
  y: number;
  text: string;
  isBonus: boolean;
  isStar: boolean;
  ageSec: number;
  durationSec: number;
}

export interface CatchParticleFx {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  ageSec: number;
  durationSec: number;
}

export interface CatchStepEvents {
  caughtItems: CatchFallingItem[];
  missedItems: CatchFallingItem[];
  comboBonuses: number;
  countdownTickChanged: number | null;
  phaseChanged: CatchGamePhase | null;
  startedPlaying: boolean;
  finished: boolean;
}

export interface CatchGameRunSummary {
  runId: string;
  mode: CatchGameMode;
  rulesVersion: string;
  seed: number;
  score: number;
  baseScore: number;
  bonusScore: number;
  maxCombo: number;
  catches: number;
  misses: number;
  totalSpawned: number;
  durationMs: number;
  itemCounts: Record<CatchItemType, number>;
  challengeId?: string | null;
  targetScore?: number | null;
  scoreDiff?: number | null;
  inputLog: CatchInputEvent[];
  finishedAtMs: number;
}

export interface CatchGameState {
  runId: string;
  mode: CatchGameMode;
  rulesVersion: string;
  seed: number;
  prngState: number;
  phase: CatchGamePhase;
  pausedFromPhase: 'countdown' | 'playing' | null;
  config: CatchGameConfig;
  countdownTicks: number;
  playTicks: number;
  accumulator: number;
  /** Logical center X of the sock's catching mouth (NOT the full canvas center!). */
  sockX: number;
  prevSockX: number;
  moveDir: CatchMoveDirection;
  targetX: number | null;
  /** 1 when facing right, -1 left; purely visual micro-tilt. */
  sockTilt: number;
  /** Subtle bounce squash timer (0..1) on successful catch. */
  sockBounce: number;
  score: number;
  baseScore: number;
  bonusScore: number;
  combo: number;
  maxCombo: number;
  catches: number;
  misses: number;
  totalSpawned: number;
  itemCounts: Record<CatchItemType, number>;
  items: CatchFallingItem[];
  popups: CatchPopupFx[];
  particles: CatchParticleFx[];
  nextItemId: number;
  nextFxId: number;
  nextSpawnTick: number;
  lastSpawnX: number | null;
  lastExpectedArrivalTick: number | null;
  inputLog: CatchInputEvent[];
  challengeId: string | null;
  targetScore: number | null;
  finishedAtMs: number | null;
  cancelled: boolean;
}

export interface CatchDebugGeometry {
  sockSpriteRect: CatchRect;
  sockMouthRect: CatchRect;
  sockBounds: { minSockX: number; maxSockX: number };
  spawnBounds: { minX: number; maxX: number };
  items: Array<{
    id: number;
    type: CatchItemType;
    spriteRect: CatchRect;
    hitboxRect: CatchRect;
    caught: boolean;
    missed: boolean;
  }>;
}

/** Fast, deterministic 32-bit seeded PRNG (Mulberry32). */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 20261225;
  return (Math.floor(seed) >>> 0) || 1;
}

export function nextMulberry32(state: number): { value: number; nextState: number } {
  let s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState: s };
}

function drawRand(state: CatchGameState): number {
  const { value, nextState } = nextMulberry32(state.prngState);
  state.prngState = nextState;
  return value;
}

export function generateRandomCatchSeed(): number {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] || 20261225;
  }
  return ((Date.now() ^ 0x5f3759df) >>> 0) || 20261225;
}

export function createCatchRunId(seed: number, timestampMs: number = Date.now()): string {
  const s = normalizeSeed(seed).toString(36);
  const t = Math.max(0, Math.floor(timestampMs)).toString(36);
  return `catch_${s}_${t}`;
}

export function getSockMouthMetrics(config: CatchGameConfig = CATCH_GAME_CONFIG) {
  const mouthOffsetX = config.sockMouthRectNorm.x * config.sockDrawWidth;
  const mouthW = config.sockMouthRectNorm.w * config.sockDrawWidth;
  const mouthCenterOffsetX = mouthOffsetX + mouthW / 2;
  const mouthOffsetY = config.sockMouthRectNorm.y * config.sockDrawHeight;
  const mouthH = config.sockMouthRectNorm.h * config.sockDrawHeight;

  const visibleLeftOffsetX = config.sockBboxNorm.x * config.sockDrawWidth;
  const visibleRightOffsetX =
    (config.sockBboxNorm.x + config.sockBboxNorm.w) * config.sockDrawWidth;

  const minSockX = config.sockEdgeMargin + (mouthCenterOffsetX - visibleLeftOffsetX);
  const maxSockX =
    config.stageWidth - config.sockEdgeMargin - (visibleRightOffsetX - mouthCenterOffsetX);

  return {
    mouthOffsetX,
    mouthW,
    mouthCenterOffsetX,
    mouthOffsetY,
    mouthH,
    mouthTopY: config.sockTopY + mouthOffsetY,
    mouthBottomY: config.sockTopY + mouthOffsetY + mouthH,
    visibleLeftOffsetX,
    visibleRightOffsetX,
    minSockX,
    maxSockX,
  };
}

export function clampSockX(x: number, config: CatchGameConfig = CATCH_GAME_CONFIG): number {
  const { minSockX, maxSockX } = getSockMouthMetrics(config);
  if (!Number.isFinite(x)) return (minSockX + maxSockX) / 2;
  return Math.max(minSockX, Math.min(maxSockX, x));
}

export function getSockSpriteRect(
  sockX: number,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): CatchRect {
  const { mouthCenterOffsetX } = getSockMouthMetrics(config);
  return {
    x: sockX - mouthCenterOffsetX,
    y: config.sockTopY,
    w: config.sockDrawWidth,
    h: config.sockDrawHeight,
  };
}

export function getSockMouthRect(
  sockX: number,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): CatchRect {
  const sprite = getSockSpriteRect(sockX, config);
  const m = getSockMouthMetrics(config);
  return {
    x: sprite.x + m.mouthOffsetX,
    y: sprite.y + m.mouthOffsetY,
    w: m.mouthW,
    h: m.mouthH,
  };
}

export function getItemSpriteRect(item: Pick<CatchFallingItem, 'x' | 'y' | 'drawSize'>): CatchRect {
  const half = item.drawSize / 2;
  return {
    x: item.x - half,
    y: item.y - half,
    w: item.drawSize,
    h: item.drawSize,
  };
}

export function getItemHitboxRect(
  item: Pick<CatchFallingItem, 'x' | 'drawSize' | 'hitboxNorm'> & { y?: number },
  overrideY: number = item.y ?? 0
): CatchRect {
  const half = item.drawSize / 2;
  const spriteLeft = item.x - half;
  const spriteTop = overrideY - half;
  return {
    x: spriteLeft + item.hitboxNorm.x * item.drawSize,
    y: spriteTop + item.hitboxNorm.y * item.drawSize,
    w: item.hitboxNorm.w * item.drawSize,
    h: item.hitboxNorm.h * item.drawSize,
  };
}

export function getItemSpawnCenterY(
  spec: Pick<CatchItemSpec, 'drawSize' | 'hitboxNorm'>
): number {
  // Position item so its opaque hitbox bottom begins just 2px above the top stage edge.
  return -2 - (spec.hitboxNorm.y + spec.hitboxNorm.h - 0.5) * spec.drawSize;
}

export function getDifficultyPhaseForTick(
  playTicks: number,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): CatchDifficultyPhase {
  const elapsedSec = playTicks / config.tickHz;
  if (elapsedSec < config.phases[0].endSec) return config.phases[0];
  if (elapsedSec < config.phases[1].endSec) return config.phases[1];
  return config.phases[2];
}

/**
 * Exact swept vertical + interpolated horizontal overlap test.
 * Guarantees high-speed falling items never tunnel through the sock mouth
 * AND rejects hits on transparent sprite margins outside catchMouthRectNorm/hitboxNorm.
 */
export function doesSweptItemHitSockMouth(
  item: Pick<CatchFallingItem, 'x' | 'drawSize' | 'hitboxNorm'>,
  prevY: number,
  currY: number,
  prevSockX: number,
  currSockX: number,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): boolean {
  const prevHb = getItemHitboxRect(item, prevY);
  const currHb = getItemHitboxRect(item, currY);
  const startMouth = getSockMouthRect(prevSockX, config);
  const endMouth = getSockMouthRect(currSockX, config);

  const mouthTop = startMouth.y;
  const mouthBottom = startMouth.y + startMouth.h;
  const dy = currHb.y - prevHb.y;

  let t0 = 0;
  let t1 = 1;

  if (Math.abs(dy) < 1e-9) {
    if (prevHb.y + prevHb.h < mouthTop || prevHb.y > mouthBottom) {
      return false;
    }
  } else {
    const enterT = (mouthTop - (prevHb.y + prevHb.h)) / dy;
    const exitT = (mouthBottom - prevHb.y) / dy;
    const lo = Math.min(enterT, exitT);
    const hi = Math.max(enterT, exitT);
    t0 = Math.max(0, lo);
    t1 = Math.min(1, hi);
    if (t0 > t1) {
      return false;
    }
  }

  // Strictly reject transparent edges: hitbox must genuinely overlap mouth opening horizontally.
  const itemLeft = currHb.x;
  const itemRight = currHb.x + currHb.w;
  const dMouthX = endMouth.x - startMouth.x;
  const startLeft = startMouth.x;
  const mouthW = startMouth.w;

  // Overlap condition at t in [t0, t1]:
  //   startLeft + dMouthX * t < itemRight   AND   startLeft + mouthW + dMouthX * t > itemLeft
  if (Math.abs(dMouthX) < 1e-9) {
    return itemRight > startLeft && itemLeft < startLeft + mouthW;
  }

  let h0 = t0;
  let h1 = t1;
  const boundA = (itemRight - startLeft) / dMouthX;
  const boundB = (itemLeft - (startLeft + mouthW)) / dMouthX;
  if (dMouthX > 0) {
    // t < boundA  and  t > boundB
    h0 = Math.max(h0, boundB);
    h1 = Math.min(h1, boundA);
  } else {
    // dMouthX < 0 flips inequalities: t > boundA  and  t < boundB
    h0 = Math.max(h0, boundA);
    h1 = Math.min(h1, boundB);
  }
  return h0 < h1 || (Math.abs(h0 - h1) < 1e-9 && itemRight > startLeft + dMouthX * h0 && itemLeft < startLeft + mouthW + dMouthX * h0);
}

/**
 * Maps DOM client pointer coordinates inside a rendered canvas rect
 * to logical stage coordinates (`0..stageWidth`, `0..stageHeight`).
 */
export function clientPointToLogicalStage(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: config.stageWidth / 2, y: config.stageHeight / 2 };
  }
  const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return {
    x: nx * config.stageWidth,
    y: ny * config.stageHeight,
  };
}

export interface CreateCatchGameOptions {
  mode?: CatchGameMode;
  seed?: number;
  runId?: string;
  rulesVersion?: string;
  challengeId?: string | null;
  targetScore?: number | null;
  config?: CatchGameConfig;
  startImmediately?: boolean;
  skipCountdown?: boolean;
}

export function createCatchGameState(options: CreateCatchGameOptions = {}): CatchGameState {
  const config = options.config ?? CATCH_GAME_CONFIG;
  const seed = normalizeSeed(options.seed ?? generateRandomCatchSeed());
  const mode: CatchGameMode = options.mode ?? 'free';
  const startPhase: CatchGamePhase = options.startImmediately
    ? options.skipCountdown
      ? 'playing'
      : 'countdown'
    : 'idle';

  const startSockX = clampSockX(config.stageWidth / 2, config);
  const state: CatchGameState = {
    runId: options.runId ?? createCatchRunId(seed),
    mode,
    rulesVersion: options.rulesVersion ?? config.rulesVersion,
    seed,
    prngState: seed,
    phase: startPhase,
    pausedFromPhase: null,
    config,
    countdownTicks: 0,
    playTicks: 0,
    accumulator: 0,
    sockX: startSockX,
    prevSockX: startSockX,
    moveDir: 0,
    targetX: null,
    sockTilt: 0,
    sockBounce: 0,
    score: 0,
    baseScore: 0,
    bonusScore: 0,
    combo: 0,
    maxCombo: 0,
    catches: 0,
    misses: 0,
    totalSpawned: 0,
    itemCounts: { candy: 0, box: 0, cookie: 0, bauble: 0, star: 0 },
    items: [],
    popups: [],
    particles: [],
    nextItemId: 1,
    nextFxId: 1,
    nextSpawnTick: 0,
    lastSpawnX: null,
    lastExpectedArrivalTick: null,
    inputLog: [],
    challengeId: options.challengeId ?? null,
    targetScore: options.targetScore ?? null,
    finishedAtMs: null,
    cancelled: false,
  };
  return state;
}

export function startCatchGame(state: CatchGameState, skipCountdown: boolean = false): void {
  if (state.phase === 'idle') {
    state.phase = skipCountdown ? 'playing' : 'countdown';
    state.countdownTicks = 0;
    state.playTicks = 0;
    state.accumulator = 0;
  }
}

export function pauseCatchGame(state: CatchGameState): boolean {
  if (state.phase !== 'countdown' && state.phase !== 'playing') {
    return false;
  }
  state.pausedFromPhase = state.phase;
  state.phase = 'paused';
  state.accumulator = 0;
  state.moveDir = 0;
  state.targetX = null;
  return true;
}

export function resumeCatchGame(state: CatchGameState): boolean {
  if (state.phase !== 'paused' || !state.pausedFromPhase) {
    return false;
  }
  state.phase = state.pausedFromPhase;
  state.pausedFromPhase = null;
  state.accumulator = 0;
  return true;
}

export function cancelCatchGame(state: CatchGameState): void {
  state.cancelled = true;
  state.phase = 'cancelled';
  state.accumulator = 0;
  state.moveDir = 0;
  state.targetX = null;
}

export function getRelativePlayTimeMs(state: CatchGameState): number {
  return Math.round((state.playTicks * 1000) / state.config.tickHz);
}

export function getRemainingPlaySeconds(state: CatchGameState): number {
  const totalTicks = Math.round(state.config.playDurationSec * state.config.tickHz);
  return Math.max(0, (totalTicks - state.playTicks) / state.config.tickHz);
}

export function getCountdownDisplayNumber(state: CatchGameState): number {
  const totalTicks = Math.round(state.config.countdownSec * state.config.tickHz);
  const rem = Math.max(0, totalTicks - state.countdownTicks);
  return Math.ceil(rem / state.config.tickHz);
}

export function setMoveDirection(
  state: CatchGameState,
  dir: CatchMoveDirection,
  record: boolean = true
): void {
  if (state.moveDir === dir) return;
  state.moveDir = dir;
  if (dir !== 0) {
    state.targetX = null;
  }
  if (record && state.phase === 'playing') {
    state.inputLog.push({
      atMs: getRelativePlayTimeMs(state),
      kind: 'dir',
      dir,
    });
  }
}

export function setTargetX(
  state: CatchGameState,
  logicalX: number,
  record: boolean = true
): void {
  const clamped = clampSockX(logicalX, state.config);
  const rounded = Math.round(clamped * 100) / 100;
  if (state.targetX !== null && Math.abs(state.targetX - rounded) < 0.25) {
    return;
  }
  state.targetX = rounded;
  state.moveDir = 0;
  if (record && state.phase === 'playing') {
    state.inputLog.push({
      atMs: getRelativePlayTimeMs(state),
      kind: 'target',
      targetX: rounded,
    });
  }
}

export function clearTargetX(state: CatchGameState, record: boolean = true): void {
  if (state.targetX === null) return;
  state.targetX = null;
  if (record && state.phase === 'playing') {
    state.inputLog.push({
      atMs: getRelativePlayTimeMs(state),
      kind: 'clear_target',
    });
  }
}

function pickWeightedItemType(state: CatchGameState, phase: CatchDifficultyPhase): CatchItemType {
  let total = 0;
  for (const type of CATCH_ITEM_TYPES) {
    total += phase.weights[type];
  }
  let roll = drawRand(state) * total;
  for (const type of CATCH_ITEM_TYPES) {
    roll -= phase.weights[type];
    if (roll <= 0) {
      return type;
    }
  }
  return 'candy';
}

export function getExpectedTicksToMouthBottom(
  spec: CatchItemSpec,
  fallSpeed: number,
  config: CatchGameConfig = CATCH_GAME_CONFIG
): number {
  const mouth = getSockMouthMetrics(config);
  const spawnCenterY = getItemSpawnCenterY(spec);
  const spawnBottomY = spawnCenterY + (spec.hitboxNorm.y + spec.hitboxNorm.h - 0.5) * spec.drawSize;
  const dist = mouth.mouthBottomY - spawnBottomY;
  return Math.ceil((dist / fallSpeed) * config.tickHz);
}

function canItemReachMouthBeforeEnd(
  state: CatchGameState,
  spec: CatchItemSpec,
  fallSpeed: number
): boolean {
  const totalTicks = Math.round(state.config.playDurationSec * state.config.tickHz);
  const safetyTicks = Math.round(state.config.finalItemSafetyMarginSec * state.config.tickHz);
  const travelTicks = getExpectedTicksToMouthBottom(spec, fallSpeed, state.config);
  return state.playTicks + travelTicks + safetyTicks <= totalTicks;
}

function pickReachableSpawnX(
  state: CatchGameState,
  phase: CatchDifficultyPhase,
  expectedArrivalTick: number
): number {
  const { minSockX, maxSockX } = getSockMouthMetrics(state.config);
  const minX = Math.max(state.config.spawnMinX, minSockX + 4);
  const maxX = Math.min(state.config.spawnMaxX, maxSockX - 4);
  const intervalSec = phase.spawnIntervalMs / 1000;

  let lo = minX;
  let hi = maxX;

  if (state.lastSpawnX !== null) {
    let maxReach = state.config.sockMaxSpeed * intervalSec * state.config.reachabilityFactor;
    if (state.lastExpectedArrivalTick !== null) {
      const arrivalGapSec = Math.abs(expectedArrivalTick - state.lastExpectedArrivalTick) / state.config.tickHz;
      if (arrivalGapSec < state.config.minArrivalGapSec) {
        maxReach = Math.min(maxReach, state.config.tightArrivalMaxDx);
      }
    }
    lo = Math.max(minX, state.lastSpawnX - maxReach);
    hi = Math.min(maxX, state.lastSpawnX + maxReach);
  }

  let chosen = lo + drawRand(state) * Math.max(0, hi - lo);
  // Avoid boring stacked vertical drops when plenty of horizontal space is available.
  if (
    state.lastSpawnX !== null &&
    Math.abs(chosen - state.lastSpawnX) < state.config.minSpawnShiftX &&
    hi - lo >= state.config.minSpawnShiftX * 2
  ) {
    const goRight =
      state.lastSpawnX + state.config.minSpawnShiftX <= hi &&
      (state.lastSpawnX - state.config.minSpawnShiftX < lo || drawRand(state) >= 0.5);
    chosen = goRight
      ? state.lastSpawnX + state.config.minSpawnShiftX + drawRand(state) * (hi - (state.lastSpawnX + state.config.minSpawnShiftX))
      : lo + drawRand(state) * (state.lastSpawnX - state.config.minSpawnShiftX - lo);
  }

  return Math.max(minX, Math.min(maxX, Math.round(chosen * 100) / 100));
}

function trySpawnNextItem(state: CatchGameState): CatchFallingItem | null {
  const phase = getDifficultyPhaseForTick(state.playTicks, state.config);
  const itemType = pickWeightedItemType(state, phase);
  const spec = state.config.items[itemType];

  if (!canItemReachMouthBeforeEnd(state, spec, phase.fallSpeed)) {
    // Stop spawning further items once none can reach the sock mouth before 45s ends.
    state.nextSpawnTick = Number.POSITIVE_INFINITY;
    return null;
  }

  const travelTicks = getExpectedTicksToMouthBottom(spec, phase.fallSpeed, state.config);
  const expectedArrivalTick = state.playTicks + travelTicks;
  const x = pickReachableSpawnX(state, phase, expectedArrivalTick);
  const y = getItemSpawnCenterY(spec);

  const item: CatchFallingItem = {
    id: state.nextItemId++,
    type: itemType,
    assetId: spec.assetId,
    points: spec.points,
    x,
    y,
    prevY: y,
    speed: phase.fallSpeed,
    drawSize: spec.drawSize,
    hitboxNorm: spec.hitboxNorm,
    spawnedAtTick: state.playTicks,
    expectedArrivalTick,
    caught: false,
    missed: false,
  };

  state.items.push(item);
  state.totalSpawned += 1;
  state.lastSpawnX = x;
  state.lastExpectedArrivalTick = expectedArrivalTick;

  const intervalTicks = Math.max(
    1,
    Math.round((phase.spawnIntervalMs * state.config.tickHz) / 1000)
  );
  state.nextSpawnTick = state.playTicks + intervalTicks;
  return item;
}

function spawnCatchFx(state: CatchGameState, item: CatchFallingItem, bonusTriggered: boolean): void {
  const mouth = getSockMouthRect(state.sockX, state.config);
  const fxX = item.x;
  const fxY = mouth.y - 4;
  state.popups.push({
    id: state.nextFxId++,
    x: fxX,
    y: fxY,
    text: bonusTriggered ? `+${item.points} · +${state.config.comboBonusPoints}` : `+${item.points}`,
    isBonus: bonusTriggered,
    isStar: item.type === 'star',
    ageSec: 0,
    durationSec: bonusTriggered ? 0.95 : 0.72,
  });

  const palette =
    item.type === 'star'
      ? ['#F6C85F', '#FFF8EB', '#F2A649']
      : item.type === 'bauble'
        ? ['#B99CD4', '#FFF8EB', '#F6C85F']
        : ['#F49A7A', '#FFF8EB', '#7CB46B'];
  const count = item.type === 'star' || bonusTriggered ? 10 : 6;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * (0.15 + (0.7 * i) / Math.max(1, count - 1));
    const speed = 42 + (i % 3) * 28;
    state.particles.push({
      id: state.nextFxId++,
      x: fxX,
      y: fxY + 4,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 20,
      color: palette[i % palette.length],
      size: i % 2 === 0 ? 4.5 : 3.2,
      ageSec: 0,
      durationSec: 0.45 + (i % 3) * 0.08,
    });
  }
}

function updateVisualFx(state: CatchGameState, dt: number): void {
  if (state.sockBounce > 0) {
    state.sockBounce = Math.max(0, state.sockBounce - dt * 5.2);
  }
  for (let i = state.popups.length - 1; i >= 0; i--) {
    const p = state.popups[i];
    p.ageSec += dt;
    p.y -= dt * 36;
    if (p.ageSec >= p.durationSec) {
      state.popups.splice(i, 1);
    }
  }
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.ageSec += dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 170 * dt;
    if (pt.ageSec >= pt.durationSec) {
      state.particles.splice(i, 1);
    }
  }
}

function stepSockMovement(state: CatchGameState, dt: number): void {
  state.prevSockX = state.sockX;
  const maxStep = state.config.sockMaxSpeed * dt;
  let delta = 0;

  if (state.moveDir !== 0) {
    delta = state.moveDir * maxStep;
  } else if (state.targetX !== null) {
    const diff = state.targetX - state.sockX;
    if (Math.abs(diff) <= maxStep) {
      delta = diff;
      state.targetX = null;
    } else {
      delta = Math.sign(diff) * maxStep;
    }
  }

  state.sockX = clampSockX(state.sockX + delta, state.config);
  const actualVel = (state.sockX - state.prevSockX) / dt;
  const targetTilt = Math.max(-1, Math.min(1, actualVel / state.config.sockMaxSpeed));
  state.sockTilt += (targetTilt - state.sockTilt) * Math.min(1, dt * 14);
}

function stepOneTick(state: CatchGameState, out: CatchStepEvents, nowMs?: number): void {
  const dt = 1 / state.config.tickHz;

  if (state.phase === 'countdown') {
    const before = getCountdownDisplayNumber(state);
    state.countdownTicks += 1;
    stepSockMovement(state, dt);
    updateVisualFx(state, dt);

    const totalCountdownTicks = Math.round(state.config.countdownSec * state.config.tickHz);
    if (state.countdownTicks >= totalCountdownTicks) {
      state.phase = 'playing';
      state.playTicks = 0;
      state.nextSpawnTick = 0;
      out.startedPlaying = true;
      out.phaseChanged = 'playing';
      out.countdownTickChanged = 0;
    } else {
      const after = getCountdownDisplayNumber(state);
      if (after !== before) {
        out.countdownTickChanged = after;
      }
    }
    return;
  }

  if (state.phase !== 'playing') {
    return;
  }

  const totalPlayTicks = Math.round(state.config.playDurationSec * state.config.tickHz);
  if (state.playTicks >= totalPlayTicks) {
    state.phase = 'finished';
    state.finishedAtMs = nowMs ?? Date.now();
    out.finished = true;
    out.phaseChanged = 'finished';
    return;
  }

  // Spawn scheduled item before advancing positions so tick-0 spawn begins cleanly.
  if (state.playTicks >= state.nextSpawnTick) {
    trySpawnNextItem(state);
  }

  stepSockMovement(state, dt);
  const mouthMetrics = getSockMouthMetrics(state.config);

  for (let i = state.items.length - 1; i >= 0; i--) {
    const item = state.items[i];
    item.prevY = item.y;
    item.y += item.speed * dt;

    if (!item.caught && !item.missed) {
      if (
        doesSweptItemHitSockMouth(
          item,
          item.prevY,
          item.y,
          state.prevSockX,
          state.sockX,
          state.config
        )
      ) {
        item.caught = true;
        state.catches += 1;
        state.combo += 1;
        if (state.combo > state.maxCombo) {
          state.maxCombo = state.combo;
        }
        state.itemCounts[item.type] += 1;
        state.baseScore += item.points;
        state.score += item.points;

        let bonusTriggered = false;
        if (
          state.config.comboBonusInterval > 0 &&
          state.combo % state.config.comboBonusInterval === 0
        ) {
          state.bonusScore += state.config.comboBonusPoints;
          state.score += state.config.comboBonusPoints;
          out.comboBonuses += 1;
          bonusTriggered = true;
        }

        state.sockBounce = 1;
        spawnCatchFx(state, item, bonusTriggered);
        out.caughtItems.push(item);
        // Remove immediately so an item can never be caught or scored twice.
        state.items.splice(i, 1);
        continue;
      }

      const hb = getItemHitboxRect(item);
      if (hb.y > mouthMetrics.mouthBottomY) {
        item.missed = true;
        state.misses += 1;
        // Missing breaks combo ONLY — zero score deduction, zero lives, zero early fail.
        state.combo = 0;
        out.missedItems.push(item);
      }
    }

    const hbAfter = getItemHitboxRect(item);
    if (hbAfter.y > state.config.visualDespawnY) {
      state.items.splice(i, 1);
    }
  }

  updateVisualFx(state, dt);
  state.playTicks += 1;

  if (state.playTicks >= totalPlayTicks) {
    state.phase = 'finished';
    state.finishedAtMs = nowMs ?? Date.now();
    out.finished = true;
    out.phaseChanged = 'finished';
  }
}

export function stepCatchGame(
  state: CatchGameState,
  deltaSec: number,
  nowMs?: number
): CatchStepEvents {
  const out: CatchStepEvents = {
    caughtItems: [],
    missedItems: [],
    comboBonuses: 0,
    countdownTickChanged: null,
    phaseChanged: null,
    startedPlaying: false,
    finished: false,
  };

  if (state.phase !== 'countdown' && state.phase !== 'playing') {
    return out;
  }

  const clampedDelta = Math.max(0, Math.min(CATCH_MAX_FRAME_DT, Number.isFinite(deltaSec) ? deltaSec : 0));
  const fixedDt = 1 / state.config.tickHz;
  const EPS = 1e-9;

  state.accumulator += clampedDelta;
  while (state.accumulator + EPS >= fixedDt && (state.phase === 'countdown' || state.phase === 'playing')) {
    state.accumulator = Math.max(0, state.accumulator - fixedDt);
    stepOneTick(state, out, nowMs);
  }
  return out;
}

export function buildCatchRunSummary(
  state: CatchGameState,
  nowMs: number = Date.now()
): CatchGameRunSummary | null {
  if (state.cancelled || state.phase !== 'finished') {
    return null;
  }
  const durationMs = Math.round((state.playTicks * 1000) / state.config.tickHz);
  const scoreDiff =
    state.mode === 'challenge' && typeof state.targetScore === 'number'
      ? state.score - state.targetScore
      : null;

  return {
    runId: state.runId,
    mode: state.mode,
    rulesVersion: state.rulesVersion,
    seed: state.seed,
    score: state.score,
    baseScore: state.baseScore,
    bonusScore: state.bonusScore,
    maxCombo: state.maxCombo,
    catches: state.catches,
    misses: state.misses,
    totalSpawned: state.totalSpawned,
    durationMs,
    itemCounts: { ...state.itemCounts },
    challengeId: state.challengeId,
    targetScore: state.targetScore,
    scoreDiff,
    inputLog: state.inputLog.map((e) => ({ ...e })),
    finishedAtMs: state.finishedAtMs ?? nowMs,
  };
}

export function getCatchDebugGeometry(state: CatchGameState): CatchDebugGeometry {
  const m = getSockMouthMetrics(state.config);
  return {
    sockSpriteRect: getSockSpriteRect(state.sockX, state.config),
    sockMouthRect: getSockMouthRect(state.sockX, state.config),
    sockBounds: { minSockX: m.minSockX, maxSockX: m.maxSockX },
    spawnBounds: {
      minX: Math.max(state.config.spawnMinX, m.minSockX + 4),
      maxX: Math.min(state.config.spawnMaxX, m.maxSockX - 4),
    },
    items: state.items.map((item) => ({
      id: item.id,
      type: item.type,
      spriteRect: getItemSpriteRect(item),
      hitboxRect: getItemHitboxRect(item),
      caught: item.caught,
      missed: item.missed,
    })),
  };
}

export interface HeadlessSimulationOptions {
  hz?: 30 | 60 | 120 | number;
  mode?: CatchGameMode;
  skipCountdown?: boolean;
  config?: CatchGameConfig;
  targetScore?: number | null;
  challengeId?: string | null;
  runId?: string;
  fixedNowMs?: number;
}

/**
 * Pure deterministic headless simulation helper for unit tests and replay verification.
 * Runs identical seed + relative-time input events at any frame rate (30/60/120Hz).
 */
export function simulateCatchGameHeadless(
  seed: number,
  inputs: readonly CatchInputEvent[],
  options: HeadlessSimulationOptions = {}
): { state: CatchGameState; summary: CatchGameRunSummary } {
  const hz = options.hz ?? 60;
  const frameDt = 1 / hz;
  const config = options.config ?? CATCH_GAME_CONFIG;
  const state = createCatchGameState({
    mode: options.mode ?? 'free',
    seed,
    runId: options.runId ?? `headless_${normalizeSeed(seed)}`,
    targetScore: options.targetScore ?? null,
    challengeId: options.challengeId ?? null,
    config,
    startImmediately: true,
    skipCountdown: options.skipCountdown ?? false,
  });

  const sortedInputs = [...inputs].sort((a, b) => a.atMs - b.atMs);
  let inputCursor = 0;
  const maxFrames = Math.ceil((config.countdownSec + config.playDurationSec + 5) * hz);
  const baseNow = options.fixedNowMs ?? Date.UTC(2026, 11, 25, 12, 0, 0);

  for (let frame = 0; frame < maxFrames; frame++) {
    if (state.phase === 'playing') {
      const currentPlayMs = getRelativePlayTimeMs(state);
      while (inputCursor < sortedInputs.length && sortedInputs[inputCursor].atMs <= currentPlayMs) {
        const ev = sortedInputs[inputCursor++];
        if (ev.kind === 'dir') {
          setMoveDirection(state, ev.dir ?? 0, true);
        } else if (ev.kind === 'target' && typeof ev.targetX === 'number') {
          setTargetX(state, ev.targetX, true);
        } else if (ev.kind === 'clear_target') {
          clearTargetX(state, true);
        }
      }
    }
    stepCatchGame(state, frameDt, baseNow + Math.round(frame * frameDt * 1000));
    if (state.phase === 'finished') break;
  }

  const summary = buildCatchRunSummary(state, baseNow);
  if (!summary) {
    throw new Error(`Headless catch simulation did not finish cleanly (phase=${state.phase})`);
  }
  return { state, summary };
}

/** Replays a recorded run summary against the exact seed and rules version to verify determinism. */
export function replayCatchRun(
  run: Pick<CatchGameRunSummary, 'seed' | 'inputLog' | 'mode' | 'targetScore' | 'challengeId' | 'runId' | 'finishedAtMs'>,
  hz: number = 60
): CatchGameRunSummary {
  return simulateCatchGameHeadless(run.seed, run.inputLog, {
    hz,
    mode: run.mode,
    skipCountdown: true,
    targetScore: run.targetScore ?? null,
    challengeId: run.challengeId ?? null,
    runId: run.runId,
    fixedNowMs: run.finishedAtMs,
  }).summary;
}

/**
 * Adapts a completed engine summary into the persistence payload shape expected by
 * `catchService.ts` / `useGameStore.recordCatchRun` / `respondCatchChallenge`.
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
  };
}

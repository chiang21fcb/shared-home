import { getPartnerId } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { V22_CONFIG } from '@/data/v22/config';
import {
  CHRISTMAS_SEASON_ID,
  GIFT_WRAPS,
  PET_EGG_MESSAGES,
  SANTA_EVE_MESSAGES,
  SECRET_GIFTS,
  STOCKING_SAMPLE_LIST,
} from '@/data/v22/christmas';
import { FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { MEMORIES } from '@/data/v22/album';
import { getOrdersAffectedByIngredients } from '@/game/v2/orders';
import { sliceGraphemes } from '@/game/v2/format';
import { getBasketLocalDate, getLocalTimeSnapshot } from '@/services/time/gameClock';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import type {
  ChristmasActionResult,
  ChristmasEventState,
  FestiveDishInstance,
  FestiveRecipeId,
  FestiveStampId,
  GiftWrapId,
  IngredientId,
  MemoryId,
  PlayerId,
  RoomSnapshot,
  SecretGiftDraft,
  SecretGiftPublicView,
  SecretGiftRecord,
  SecretGiftType,
  StockingItem,
  StockingSampleKind,
  TreeStarSourceKind,
  WeatherEffectRecord,
} from '@/types/game';

const VALID_FESTIVE_STAMPS = new Set<FestiveStampId>([
  'fest_stamp_pine',
  'fest_stamp_cheers',
  'fest_stamp_spark',
  'fest_stamp_sock',
]);

const VALID_SAMPLES = new Set<StockingSampleKind>(STOCKING_SAMPLE_LIST.map((s) => s.id));

function simpleDeterministicHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createInitialChristmasState(): ChristmasEventState {
  return {
    seasonId: CHRISTMAS_SEASON_ID,
    startedAt: null,
    startedBy: null,
    endsAt: null,
    cartridgeUnlocked: false,
    visualEnabled: { cn: true, cl: true },
    tree: {
      earnedStars: 0,
      hungStars: 0,
      stage: 1,
      litAt: null,
      litBy: null,
      litTogether: false,
      lightingMode: 'none',
      waitingBy: null,
      waitingSince: null,
      leftForSeat: null,
      lastReplayAt: null,
      ledger: [],
      creditedInstanceIds: [],
    },
    gifts: [],
    giftDrafts: { cn: null, cl: null },
    stockings: {
      items: [],
      lastSentDayBySeat: { cn: null, cl: null },
      claimedEggKeys: [],
    },
    festiveMaterialStock: 0,
    starterPackClaimed: { cn: false, cl: false },
    dailyPackClaimedDay: { cn: null, cl: null },
    unlockedRecipes: {},
    dishes: [],
    dinner: null,
    album: {},
    weatherEffects: [],
    santaNotes: {},
    dualStarShimmerAt: null,
    dualStarShimmerCount: 0,
  };
}

export function isSeasonStarted(snapshot: RoomSnapshot): boolean {
  return snapshot.christmas.startedAt !== null && snapshot.christmas.endsAt !== null;
}

/** Open-ended 14 x 24h UTC interval: active strictly when startedAt <= nowMs < endsAt. */
export function isSeasonActive(snapshot: RoomSnapshot, nowMs: number): boolean {
  const { startedAt, endsAt } = snapshot.christmas;
  if (startedAt === null || endsAt === null) return false;
  return nowMs >= startedAt && nowMs < endsAt;
}

export function isSeasonEnded(snapshot: RoomSnapshot, nowMs: number): boolean {
  const { startedAt, endsAt } = snapshot.christmas;
  if (startedAt === null || endsAt === null) return false;
  return nowMs >= endsAt;
}

/** 0..4 => 1, 5..9 => 2, 10..14 => 3, 15..19 => 4, 20 holds stage 4 until explicitly lit => 5. */
export function computeTreeStage(hungStars: number, litAt: number | null): 1 | 2 | 3 | 4 | 5 {
  if (litAt !== null) return 5;
  if (hungStars >= 15) return 4;
  if (hungStars >= 10) return 3;
  if (hungStars >= 5) return 2;
  return 1;
}

export function unlockMemory(
  snapshot: RoomSnapshot,
  memoryId: MemoryId,
  triggerSeat: PlayerId,
  nowMs: number
): boolean {
  if (snapshot.christmas.album[memoryId]) return false;
  const def = MEMORIES[memoryId];
  if (!def) return false;
  snapshot.christmas.album[memoryId] = {
    id: memoryId,
    seasonId: snapshot.christmas.seasonId,
    unlockedAt: nowMs,
    triggerSeat,
    story: def.story,
    visitorPetId: def.visitorPetId,
    stamps: {},
  };
  return true;
}

export function checkFamilyPortraitMemory(
  snapshot: RoomSnapshot,
  triggerSeat: PlayerId,
  nowMs: number
): boolean {
  if (snapshot.christmas.tree.litAt === null) return false;
  if ((snapshot.catchGame?.history?.length ?? 0) < 1) return false;
  return unlockMemory(snapshot, 'memory_family', triggerSeat, nowMs);
}

/**
 * Awards shared Christmas tree stars with unique source keys, per-seat IANA 06:00 day boundary,
 * anti-double-count instance tracking (e.g. one festive dish can never also count as normal cook),
 * and hard cap of 20 earned stars. Never touches常驻 stamp cards.
 */
export function tryAwardTreeStar(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  kind: TreeStarSourceKind,
  nowMs: number,
  opts: { instanceId?: string | null } = {}
): { awarded: number; sourceKey: string | null } {
  if (!isSeasonActive(snapshot, nowMs)) {
    return { awarded: 0, sourceKey: null };
  }
  const tree = snapshot.christmas.tree;
  if (tree.earnedStars >= V22_CONFIG.christmas.treeMaxStars) {
    return { awarded: 0, sourceKey: null };
  }
  if (opts.instanceId && tree.creditedInstanceIds.includes(opts.instanceId)) {
    return { awarded: 0, sourceKey: null };
  }

  const seasonId = snapshot.christmas.seasonId;
  const dayKey = getBasketLocalDate(actor, nowMs);
  let sourceKey: string;
  let baseAmount: number;
  switch (kind) {
    case 'join':
      sourceKey = `star:${seasonId}:join:${actor}`;
      baseAmount = V22_CONFIG.christmas.starRewards.join;
      break;
    case 'pat':
      sourceKey = `star:${seasonId}:pat:${actor}:${dayKey}`;
      baseAmount = V22_CONFIG.christmas.starRewards.patDaily;
      break;
    case 'cook':
      sourceKey = `star:${seasonId}:cook:${actor}:${dayKey}`;
      baseAmount = V22_CONFIG.christmas.starRewards.cookDaily;
      break;
    case 'leave_meal':
      sourceKey = `star:${seasonId}:leave_meal:${actor}:${dayKey}`;
      baseAmount = V22_CONFIG.christmas.starRewards.leaveMealDaily;
      break;
    case 'fest_cook':
      sourceKey = `star:${seasonId}:fest_cook:${actor}:${dayKey}`;
      baseAmount = V22_CONFIG.christmas.starRewards.festCookDaily;
      break;
    case 'catch_run':
      sourceKey = `star:${seasonId}:catch:${actor}:${dayKey}`;
      baseAmount = V22_CONFIG.christmas.starRewards.catchRunDaily;
      break;
    case 'gift_send':
      sourceKey = `star:${seasonId}:gift_send:${actor}`;
      baseAmount = V22_CONFIG.christmas.starRewards.giftSend;
      break;
    case 'gift_receive':
      sourceKey = `star:${seasonId}:gift_receive:${actor}`;
      baseAmount = V22_CONFIG.christmas.starRewards.giftReceive;
      break;
  }

  if (tree.ledger.some((entry) => entry.sourceKey === sourceKey)) {
    return { awarded: 0, sourceKey };
  }

  const remaining = V22_CONFIG.christmas.treeMaxStars - tree.earnedStars;
  const amount = Math.min(baseAmount, remaining);
  if (amount <= 0) return { awarded: 0, sourceKey };

  tree.earnedStars += amount;
  tree.ledger.push({
    sourceKey,
    kind,
    seat: actor,
    amount,
    awardedAt: nowMs,
    dayKey: kind === 'join' || kind === 'gift_send' || kind === 'gift_receive' ? undefined : dayKey,
    instanceId: opts.instanceId ?? null,
  });
  if (opts.instanceId) {
    tree.creditedInstanceIds.push(opts.instanceId);
  }
  return { awarded: amount, sourceKey };
}

/** First explicit click starts the shared 14 x 24h UTC season and unlocks the permanent cartridge. */
export function startChristmasSeason(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return {
      ok: true,
      snapshot,
      data: {
        startedAt: snapshot.christmas.startedAt ?? nowMs,
        endsAt: snapshot.christmas.endsAt ?? nowMs,
        starsAwarded: 0,
      },
    };
  }
  if (isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonAlreadyStarted' };
  }

  snapshot.christmas.startedAt = nowMs;
  snapshot.christmas.startedBy = actor;
  snapshot.christmas.endsAt = nowMs + V22_CONFIG.christmas.durationMs;
  snapshot.christmas.cartridgeUnlocked = true;

  const star = tryAwardTreeStar(snapshot, actor, 'join', nowMs);

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_season_started', actionId, nowMs, {
    seasonId: snapshot.christmas.seasonId,
    endsAt: snapshot.christmas.endsAt,
    starsAwarded: star.awarded,
  });
  snapshot.updatedAt = nowMs;
  return {
    ok: true,
    snapshot,
    data: {
      startedAt: nowMs,
      endsAt: snapshot.christmas.endsAt,
      starsAwarded: star.awarded,
    },
  };
}

/** Second seat explicitly joins the active season to claim their +3 first-join tree stars. */
export function joinChristmasSeason(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ starsAwarded: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { starsAwarded: 0 } };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (!isSeasonActive(snapshot, nowMs)) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  const star = tryAwardTreeStar(snapshot, actor, 'join', nowMs);
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { starsAwarded: star.awarded } };
}

export function setChristmasVisualEnabled(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  enabled: boolean,
  nowMs: number
): RoomSnapshot {
  snapshot.christmas.visualEnabled[actor] = enabled;
  snapshot.updatedAt = nowMs;
  return snapshot;
}

/** Explicitly hangs 1 star or all currently earned unhung stars onto the tree. */
export function hangTreeStars(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  count: number | 'all',
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    const t = snapshot.christmas.tree;
    return { ok: true, snapshot, data: { hungNow: 0, hungStars: t.hungStars, stage: t.stage } };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  void actor;
  const tree = snapshot.christmas.tree;
  const unhung = Math.max(0, tree.earnedStars - tree.hungStars);
  if (unhung <= 0) {
    return { ok: false, snapshot, errorKey: 'error.noStarsToHang' };
  }
  const toHang = count === 'all' ? unhung : Math.min(unhung, Math.max(1, Math.floor(count)));
  tree.hungStars = Math.min(V22_CONFIG.christmas.treeMaxStars, tree.hungStars + toHang);
  tree.stage = computeTreeStage(tree.hungStars, tree.litAt);

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return {
    ok: true,
    snapshot,
    data: { hungNow: toHang, hungStars: tree.hungStars, stage: tree.stage },
  };
}

export type TreeLightActionMode =
  | 'light_now'
  | 'leave_for_partner'
  | 'wait_both_online'
  | 'cancel_wait';

/**
 * Handles lighting the tree once 20 stars are hung. Always allowed even after the 14-day window
 * closes so a ready tree is never wasted. Concurrent attempts settle and unlock memories only once.
 */
export function lightChristmasTree(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  mode: TreeLightActionMode,
  actionId: string,
  nowMs: number,
  opts: { bothOnline?: boolean } = {}
): ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    const t = snapshot.christmas.tree;
    return {
      ok: true,
      snapshot,
      data: { lit: t.litAt !== null, litTogether: t.litTogether, stage: t.stage },
    };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  const tree = snapshot.christmas.tree;
  if (tree.litAt !== null) {
    return { ok: false, snapshot, errorKey: 'error.treeAlreadyLit' };
  }
  if (tree.hungStars < V22_CONFIG.christmas.treeMaxStars) {
    return { ok: false, snapshot, errorKey: 'error.treeNotReadyToLight' };
  }

  if (mode === 'cancel_wait') {
    tree.lightingMode = 'none';
    tree.waitingBy = null;
    tree.waitingSince = null;
    tree.leftForSeat = null;
    recordProcessedAction(snapshot, actionId);
    snapshot.updatedAt = nowMs;
    return { ok: true, snapshot, data: { lit: false, litTogether: false, stage: tree.stage } };
  }

  if (mode === 'leave_for_partner') {
    tree.lightingMode = 'left_for_partner';
    tree.leftForSeat = getPartnerId(actor);
    tree.waitingBy = null;
    tree.waitingSince = null;
    recordProcessedAction(snapshot, actionId);
    snapshot.updatedAt = nowMs;
    return { ok: true, snapshot, data: { lit: false, litTogether: false, stage: tree.stage } };
  }

  if (mode === 'wait_both_online' && !opts.bothOnline) {
    tree.lightingMode = 'waiting_both';
    tree.waitingBy = actor;
    tree.waitingSince = nowMs;
    tree.leftForSeat = null;
    recordProcessedAction(snapshot, actionId);
    snapshot.updatedAt = nowMs;
    return { ok: true, snapshot, data: { lit: false, litTogether: false, stage: tree.stage } };
  }

  const litTogether = Boolean(
    opts.bothOnline && (mode === 'wait_both_online' || tree.lightingMode === 'waiting_both')
  );
  tree.litAt = nowMs;
  tree.litBy = actor;
  tree.litTogether = litTogether;
  tree.lightingMode = 'none';
  tree.waitingBy = null;
  tree.waitingSince = null;
  tree.leftForSeat = null;
  tree.stage = 5;

  unlockMemory(snapshot, 'memory_light', actor, nowMs);
  unlockMemory(snapshot, 'memory_g05', actor, nowMs);
  checkFamilyPortraitMemory(snapshot, actor, nowMs);

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_tree_lit', actionId, nowMs, {
    seasonId: snapshot.christmas.seasonId,
    litTogether,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { lit: true, litTogether, stage: 5 } };
}

export function replayTreeLight(snapshot: RoomSnapshot, nowMs: number): RoomSnapshot {
  snapshot.christmas.tree.lastReplayAt = nowMs;
  return snapshot;
}

export function saveSecretGiftDraft(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  draft: Omit<SecretGiftDraft, 'updatedAt'> | null,
  nowMs: number
): RoomSnapshot {
  if (!draft) {
    snapshot.christmas.giftDrafts[actor] = null;
    snapshot.updatedAt = nowMs;
    return snapshot;
  }
  snapshot.christmas.giftDrafts[actor] = {
    giftType: draft.giftType,
    wrapId: draft.wrapId,
    note: sliceGraphemes(draft.note, V22_CONFIG.christmas.secretGiftNoteMaxGraphemes, true),
    updatedAt: nowMs,
  };
  snapshot.updatedAt = nowMs;
  return snapshot;
}

/**
 * Sends one secret gift per seat per season with double-confirmation.
 * CRITICAL PRIVACY: giftType and note NEVER enter events, footprints, notifications, or public views
 * until the recipient opens it.
 */
export function sendSecretGift(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  payload: { giftType: SecretGiftType; wrapId: GiftWrapId; note: string; confirmed: boolean },
  actionId: string,
  nowMs: number
): ChristmasActionResult<SecretGiftPublicView> {
  if (hasProcessedAction(snapshot, actionId)) {
    const existing = snapshot.christmas.gifts.find((g) => g.sender === actor);
    return {
      ok: true,
      snapshot,
      data: existing ? toSecretGiftPublicView(existing) : undefined,
    };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (!isSeasonActive(snapshot, nowMs)) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  if (!payload.confirmed) {
    return { ok: false, snapshot, errorKey: 'error.giftNotConfirmed' };
  }
  if (!SECRET_GIFTS[payload.giftType] || !GIFT_WRAPS[payload.wrapId]) {
    return { ok: false, snapshot, errorKey: 'error.giftNotFound' };
  }
  if (snapshot.christmas.gifts.some((g) => g.sender === actor)) {
    return { ok: false, snapshot, errorKey: 'error.giftAlreadySent' };
  }

  const recipient = getPartnerId(actor);
  const gift: SecretGiftRecord = {
    id: `sgift_${snapshot.christmas.seasonId}_${actor}_${nowMs.toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    seasonId: snapshot.christmas.seasonId,
    sender: actor,
    recipient,
    giftType: payload.giftType,
    wrapId: payload.wrapId,
    note: sliceGraphemes(payload.note, V22_CONFIG.christmas.secretGiftNoteMaxGraphemes, true),
    sentAt: nowMs,
    openedAt: null,
    openedBy: null,
    placedAt: null,
    replyStampId: null,
    replyNote: '',
    repliedAt: null,
  };
  snapshot.christmas.gifts.push(gift);
  snapshot.christmas.giftDrafts[actor] = null;

  tryAwardTreeStar(snapshot, actor, 'gift_send', nowMs, { instanceId: gift.id });
  unlockMemory(snapshot, 'memory_g01', actor, nowMs);

  recordProcessedAction(snapshot, actionId);
  // Zero leak: NEVER include giftType or note!
  appendRoomEvent(snapshot, actor, 'fest_gift_sent', actionId, nowMs, {
    giftId: gift.id,
    recipient,
    wrapId: gift.wrapId,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: toSecretGiftPublicView(gift) };
}

/** Recipient-only secret gift opening; remains claimable even after the season ends. */
export function openSecretGift(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  giftId: string,
  actionId: string,
  nowMs: number
): ChristmasActionResult<SecretGiftRecord> {
  const gift = snapshot.christmas.gifts.find((g) => g.id === giftId);
  if (!gift) return { ok: false, snapshot, errorKey: 'error.giftNotFound' };
  if (hasProcessedAction(snapshot, actionId)) {
    if (gift.openedAt !== null && gift.openedBy === actor) {
      return { ok: true, snapshot, data: { ...gift } };
    }
    return { ok: false, snapshot, errorKey: 'error.giftAlreadyOpened' };
  }
  if (gift.recipient !== actor) {
    return { ok: false, snapshot, errorKey: 'error.giftNotYours' };
  }
  if (gift.openedAt !== null) {
    return { ok: false, snapshot, errorKey: 'error.giftAlreadyOpened' };
  }

  gift.openedAt = nowMs;
  gift.openedBy = actor;
  tryAwardTreeStar(snapshot, actor, 'gift_receive', nowMs, { instanceId: `${gift.id}_recv` });
  unlockMemory(snapshot, 'memory_c02', actor, nowMs);

  recordProcessedAction(snapshot, actionId);
  // Zero leak in events/footprints: only records the opening action itself.
  appendRoomEvent(snapshot, actor, 'fest_gift_opened', actionId, nowMs, {
    giftId: gift.id,
    sender: gift.sender,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...gift } };
}

export function replyAndPlaceSecretGift(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  giftId: string,
  opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean },
  actionId: string,
  nowMs: number
): ChristmasActionResult<SecretGiftRecord> {
  const gift = snapshot.christmas.gifts.find((g) => g.id === giftId);
  if (!gift) return { ok: false, snapshot, errorKey: 'error.giftNotFound' };
  if (gift.recipient !== actor || gift.openedAt === null) {
    return { ok: false, snapshot, errorKey: 'error.giftNotYours' };
  }
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { ...gift } };
  }
  if (opts.replyStampId && VALID_FESTIVE_STAMPS.has(opts.replyStampId)) {
    gift.replyStampId = opts.replyStampId;
    gift.repliedAt = nowMs;
  }
  if (typeof opts.replyNote === 'string') {
    gift.replyNote = sliceGraphemes(
      opts.replyNote,
      V22_CONFIG.christmas.secretGiftNoteMaxGraphemes,
      true
    );
    gift.repliedAt = nowMs;
  }
  if (opts.place) {
    gift.placedAt = nowMs;
  }
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...gift } };
}

/**
 * Masks unopened gift contents so shared UI/logs/previews never expose giftType or note.
 * Note: local single-DB IndexedDB provides UI isolation only, not cryptographic secrecy.
 */
export function toSecretGiftPublicView(gift: SecretGiftRecord): SecretGiftPublicView {
  const isUnopened = gift.openedAt === null;
  return {
    id: gift.id,
    seasonId: gift.seasonId,
    sender: gift.sender,
    recipient: gift.recipient,
    wrapId: gift.wrapId,
    sentAt: gift.sentAt,
    openedAt: gift.openedAt,
    placedAt: gift.placedAt,
    replyStampId: gift.replyStampId,
    replyNote: gift.replyNote,
    repliedAt: gift.repliedAt,
    isUnopened,
    giftType: isUnopened ? null : gift.giftType,
    note: isUnopened ? null : gift.note,
  };
}

export function getVisibleSecretGifts(snapshot: RoomSnapshot): SecretGiftPublicView[] {
  return snapshot.christmas.gifts.map(toSecretGiftPublicView);
}

export interface SendStockingPayload {
  payloadKind: 'sample' | 'ingredient' | 'festive_dish';
  sampleKind?: StockingSampleKind;
  ingredientId?: IngredientId;
  festiveDishId?: string;
  message?: string;
}

/**
 * Drops one item per seat per local 06:00 day into partner's stocking backlog queue.
 * Free festive samples grant ZERO tree stars and ZERO inventory duplication; real inventory
 * ingredients and festive dish instances are atomically deducted/locked.
 */
export function sendStockingItem(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  payload: SendStockingPayload,
  actionId: string,
  nowMs: number
): ChristmasActionResult<StockingItem> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (!isSeasonActive(snapshot, nowMs)) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }

  const dayKey = getBasketLocalDate(actor, nowMs);
  if (snapshot.christmas.stockings.lastSentDayBySeat[actor] === dayKey) {
    return { ok: false, snapshot, errorKey: 'error.stockingDailyLimit' };
  }

  const recipient = getPartnerId(actor);
  let sampleKind: StockingSampleKind | null = null;
  let ingredientId: IngredientId | null = null;
  let festiveDishId: string | null = null;
  let festiveRecipeId: FestiveRecipeId | null = null;

  if (payload.payloadKind === 'sample') {
    if (!payload.sampleKind || !VALID_SAMPLES.has(payload.sampleKind)) {
      return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
    }
    sampleKind = payload.sampleKind;
  } else if (payload.payloadKind === 'ingredient') {
    if (!payload.ingredientId || !INGREDIENTS[payload.ingredientId]) {
      return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
    }
    if ((snapshot.inventory[payload.ingredientId] ?? 0) < 1) {
      return { ok: false, snapshot, errorKey: 'error.notEnoughIngredients' };
    }
    snapshot.inventory[payload.ingredientId] = Math.max(
      0,
      (snapshot.inventory[payload.ingredientId] ?? 0) - 1
    );
    ingredientId = payload.ingredientId;
  } else if (payload.payloadKind === 'festive_dish') {
    const dish = snapshot.christmas.dishes.find((d) => d.id === payload.festiveDishId);
    if (!dish) return { ok: false, snapshot, errorKey: 'error.dishUnavailable' };
    if (dish.status !== 'available') return { ok: false, snapshot, errorKey: 'error.dishAlreadyUsed' };
    dish.status = 'gifted_stocking';
    dish.targetSeat = recipient;
    festiveDishId = dish.id;
    festiveRecipeId = dish.recipeId;
  } else {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }

  const item: StockingItem = {
    id: `sock_${recipient}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    recipient,
    sender: actor,
    payloadKind: payload.payloadKind,
    sampleKind,
    ingredientId,
    festiveDishId,
    festiveRecipeId,
    petEggPetId: null,
    message: sliceGraphemes(payload.message ?? '', V22_CONFIG.christmas.stockingMessageMaxGraphemes, true),
    sentAt: nowMs,
    claimedAt: null,
    claimedBy: null,
  };

  snapshot.christmas.stockings.items.push(item);
  snapshot.christmas.stockings.lastSentDayBySeat[actor] = dayKey;

  recordProcessedAction(snapshot, actionId);
  // Keep stocking note body out of public footprint stream until opened.
  appendRoomEvent(snapshot, actor, 'fest_stocking_sent', actionId, nowMs, {
    stockingItemId: item.id,
    recipient,
    payloadKind: item.payloadKind,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...item } };
}

/** Claims one unread stocking item by ID (FIFO backlog never overwrites). Allowed post-season. */
export function claimStockingItem(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  itemId: string,
  actionId: string,
  nowMs: number
): ChristmasActionResult<StockingItem> {
  const item = snapshot.christmas.stockings.items.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, snapshot, errorKey: 'error.stockingItemNotFound' };
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { ...item } };
  }
  if (item.recipient !== actor) {
    return { ok: false, snapshot, errorKey: 'error.giftNotYours' };
  }
  if (item.claimedAt !== null) {
    return { ok: false, snapshot, errorKey: 'error.dishAlreadyUsed' };
  }

  item.claimedAt = nowMs;
  item.claimedBy = actor;
  if (item.payloadKind === 'ingredient' && item.ingredientId) {
    // Returns custody of the real deducted ingredient into the room inventory (conservation).
    snapshot.inventory[item.ingredientId] = (snapshot.inventory[item.ingredientId] ?? 0) + 1;
  } else if (item.payloadKind === 'festive_dish' && item.festiveDishId) {
    const dish = snapshot.christmas.dishes.find((d) => d.id === item.festiveDishId);
    if (dish) {
      dish.status = 'consumed';
      dish.consumedAt = nowMs;
      dish.consumedBy = actor;
    }
  }

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_stocking_claimed', actionId, nowMs, {
    stockingItemId: item.id,
    sender: item.sender,
    payloadKind: item.payloadKind,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...item } };
}

export function getStockingUnreadCount(snapshot: RoomSnapshot, recipient: PlayerId): number {
  return snapshot.christmas.stockings.items.filter(
    (item) => item.recipient === recipient && item.claimedAt === null
  ).length;
}

/** Deterministic daily pet mini-egg check (never rerolls on refresh!). */
export function getDeterministicPetEgg(
  snapshot: RoomSnapshot,
  recipient: PlayerId,
  nowMs: number
): { dayKey: string; petId: string; message: { 'zh-CN': string; 'es-CL': string }; claimed: boolean } | null {
  if (!isSeasonActive(snapshot, nowMs)) return null;
  const dayKey = getBasketLocalDate('cn', nowMs);
  const hash = simpleDeterministicHash(
    `${snapshot.roomId}:${snapshot.christmas.seasonId}:${dayKey}:${recipient}`
  );
  const roll = (hash % 1000) / 1000;
  if (roll >= V22_CONFIG.christmas.petEggChanceThreshold) return null;
  const pick = PET_EGG_MESSAGES[hash % PET_EGG_MESSAGES.length];
  const claimKey = `${recipient}:${dayKey}`;
  return {
    dayKey,
    petId: pick.petId,
    message: pick.message,
    claimed: snapshot.christmas.stockings.claimedEggKeys.includes(claimKey),
  };
}

export function claimPetStockingEgg(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<StockingItem> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  const egg = getDeterministicPetEgg(snapshot, actor, nowMs);
  if (!egg) return { ok: false, snapshot, errorKey: 'error.stockingItemNotFound' };
  const claimKey = `${actor}:${egg.dayKey}`;
  if (snapshot.christmas.stockings.claimedEggKeys.includes(claimKey)) {
    return { ok: false, snapshot, errorKey: 'error.stockingEggClaimed' };
  }
  snapshot.christmas.stockings.claimedEggKeys.push(claimKey);
  const item: StockingItem = {
    id: `sock_egg_${actor}_${egg.dayKey}`,
    recipient: actor,
    sender: 'pet_egg',
    payloadKind: 'pet_egg',
    sampleKind: null,
    ingredientId: null,
    festiveDishId: null,
    festiveRecipeId: null,
    petEggPetId: egg.petId,
    message: egg.message['zh-CN'],
    sentAt: nowMs,
    claimedAt: nowMs,
    claimedBy: actor,
    eggDayKey: egg.dayKey,
  };
  snapshot.christmas.stockings.items.push(item);
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...item } };
}

// === Festive Kitchen (X01..X06) ===

export function claimFestiveStarterPack(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ stock: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (!isSeasonActive(snapshot, nowMs)) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  if (snapshot.christmas.starterPackClaimed[actor]) {
    return { ok: false, snapshot, errorKey: 'error.festiveStarterClaimed' };
  }
  snapshot.christmas.starterPackClaimed[actor] = true;
  snapshot.christmas.festiveMaterialStock += V22_CONFIG.christmas.festiveStarterPackQty;
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
}

export function claimFestiveDailyPack(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ stock: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (!isSeasonActive(snapshot, nowMs)) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  const dayKey = getBasketLocalDate(actor, nowMs);
  if (snapshot.christmas.dailyPackClaimedDay[actor] === dayKey) {
    return { ok: false, snapshot, errorKey: 'error.festiveDailyClaimed' };
  }
  snapshot.christmas.dailyPackClaimedDay[actor] = dayKey;
  snapshot.christmas.festiveMaterialStock += V22_CONFIG.christmas.festiveDailyPackQty;
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
}

/** 2 collectible surplus ingredients -> 1 festive material (with order protection). Allowed post-season. */
export function exchangeSurplusForFestiveMaterial(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  rawIngredients: string[],
  confirmOrderImpact: boolean,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ stock: number }> {
  void actor;
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  if (rawIngredients.length !== V22_CONFIG.christmas.surplusToFestiveCost) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }
  const ingredients = rawIngredients as IngredientId[];
  if (ingredients.some((id) => !INGREDIENTS[id])) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }

  const required: Partial<Record<IngredientId, number>> = {};
  for (const id of ingredients) required[id] = (required[id] ?? 0) + 1;
  for (const [id, qty] of Object.entries(required) as Array<[IngredientId, number]>) {
    if ((snapshot.inventory[id] ?? 0) < qty) {
      return { ok: false, snapshot, errorKey: 'error.notEnoughIngredients' };
    }
  }

  const affectedOrders = getOrdersAffectedByIngredients(snapshot, ingredients);
  if (affectedOrders.length > 0 && !confirmOrderImpact) {
    return {
      ok: false,
      snapshot,
      errorKey: 'error.orderImpactWarning',
      affectedOrders,
    };
  }

  for (const [id, qty] of Object.entries(required) as Array<[IngredientId, number]>) {
    snapshot.inventory[id] = Math.max(0, (snapshot.inventory[id] ?? 0) - qty);
  }
  snapshot.christmas.festiveMaterialStock += V22_CONFIG.christmas.surplusToFestiveYield;

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { stock: snapshot.christmas.festiveMaterialStock } };
}

/**
 * Cooks X01..X05 creating a unique per-instance dish (never double-counted as a normal dish!).
 * Post-season: already-unlocked festive recipes remain cookable using festive material stock.
 */
export function cookFestiveDish(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: Exclude<FestiveRecipeId, 'x06'>,
  actionId: string,
  nowMs: number
): ChristmasActionResult<FestiveDishInstance> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  const def = FESTIVE_RECIPES[recipeId];
  if (!def || def.isDualDinner) {
    return { ok: false, snapshot, errorKey: 'error.dishUnavailable' };
  }
  const active = isSeasonActive(snapshot, nowMs);
  if (!active && !snapshot.christmas.unlockedRecipes[recipeId]) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  if (snapshot.christmas.festiveMaterialStock < def.materialCost) {
    return { ok: false, snapshot, errorKey: 'error.festiveMaterialLow' };
  }

  snapshot.christmas.festiveMaterialStock = Math.max(
    0,
    snapshot.christmas.festiveMaterialStock - def.materialCost
  );

  const dish: FestiveDishInstance = {
    id: `fdish_${recipeId}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    recipeId,
    cookedBy: actor,
    cookedAt: nowMs,
    status: 'available',
    targetSeat: null,
    consumedAt: null,
    consumedBy: null,
    note: '',
  };
  snapshot.christmas.dishes.push(dish);

  const prev = snapshot.christmas.unlockedRecipes[recipeId];
  snapshot.christmas.unlockedRecipes[recipeId] = {
    unlockedAt: prev?.unlockedAt ?? nowMs,
    unlockedBy: prev?.unlockedBy ?? actor,
    cookCount: (prev?.cookCount ?? 0) + 1,
  };

  tryAwardTreeStar(snapshot, actor, 'fest_cook', nowMs, { instanceId: dish.id });
  if (recipeId === 'x01') {
    unlockMemory(snapshot, 'memory_g04', actor, nowMs);
  }

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_dish_cooked', actionId, nowMs, {
    dishId: dish.id,
    recipeId,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...dish } };
}

/** Consumes or gifts a crafted festive dish instance exactly once. */
export function consumeFestiveDish(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  dishId: string,
  mode: 'eat' | 'leave_for_partner',
  note: string,
  actionId: string,
  nowMs: number
): ChristmasActionResult<FestiveDishInstance> {
  const dish = snapshot.christmas.dishes.find((d) => d.id === dishId);
  if (!dish) return { ok: false, snapshot, errorKey: 'error.dishUnavailable' };
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { ...dish } };
  }
  if (mode === 'leave_for_partner') {
    if (dish.status !== 'available') return { ok: false, snapshot, errorKey: 'error.dishAlreadyUsed' };
    dish.status = 'left_for_partner';
    dish.targetSeat = getPartnerId(actor);
    dish.note = sliceGraphemes(note, 80, true);
  } else {
    if (dish.status === 'left_for_partner') {
      if (dish.targetSeat !== actor) return { ok: false, snapshot, errorKey: 'error.giftNotYours' };
    } else if (dish.status !== 'available') {
      return { ok: false, snapshot, errorKey: 'error.dishAlreadyUsed' };
    }
    dish.status = 'consumed';
    dish.consumedAt = nowMs;
    dish.consumedBy = actor;
  }
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...dish } };
}

/**
 * X06 Dual-hemisphere Christmas dinner (independent from normal relayPot & leftMeals!).
 * One seat prepares `main`, the other prepares `dessert_drink`. Post-season allows finishing an
 * already in-progress dinner.
 */
export function prepareFestiveDinnerPart(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  part: 'main' | 'dessert_drink',
  actionId: string,
  nowMs: number
): ChristmasActionResult<ChristmasEventState['dinner']> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: snapshot.christmas.dinner };
  }
  if (!isSeasonStarted(snapshot)) {
    return { ok: false, snapshot, errorKey: 'error.seasonNotStarted' };
  }
  const active = isSeasonActive(snapshot, nowMs);
  if (!active && !snapshot.christmas.dinner) {
    return { ok: false, snapshot, errorKey: 'error.seasonEnded' };
  }
  if (!snapshot.christmas.dinner) {
    snapshot.christmas.dinner = {
      id: `dinner_${snapshot.christmas.seasonId}_${nowMs.toString(36)}`,
      seasonId: snapshot.christmas.seasonId,
      main: null,
      dessertDrink: null,
      readyAt: null,
      enjoyedBy: { cn: null, cl: null },
      completedAt: null,
    };
  }
  const dinner = snapshot.christmas.dinner;
  const currentPart = part === 'main' ? dinner.main : dinner.dessertDrink;
  const otherPart = part === 'main' ? dinner.dessertDrink : dinner.main;
  if (currentPart !== null) {
    return { ok: false, snapshot, errorKey: 'error.dinnerPartTaken' };
  }
  if (otherPart !== null && otherPart.preparedBy === actor) {
    return { ok: false, snapshot, errorKey: 'error.dinnerSameSeatPrep' };
  }

  let usedFreeSupply = false;
  if (snapshot.christmas.festiveMaterialStock >= 1) {
    snapshot.christmas.festiveMaterialStock -= 1;
  } else if (active) {
    // Free festive supply keeps X06 approachable even if starter pack was already cooked.
    usedFreeSupply = true;
  } else {
    return { ok: false, snapshot, errorKey: 'error.festiveMaterialLow' };
  }

  const record = { preparedBy: actor, preparedAt: nowMs, usedFreeSupply };
  if (part === 'main') dinner.main = record;
  else dinner.dessertDrink = record;

  if (dinner.main && dinner.dessertDrink) {
    dinner.readyAt = nowMs;
    const prev = snapshot.christmas.unlockedRecipes.x06;
    snapshot.christmas.unlockedRecipes.x06 = {
      unlockedAt: prev?.unlockedAt ?? nowMs,
      unlockedBy: prev?.unlockedBy ?? actor,
      cookCount: (prev?.cookCount ?? 0) + 1,
    };
  }

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_dinner_prepared', actionId, nowMs, {
    dinnerId: dinner.id,
    part,
    usedFreeSupply,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: dinner };
}

export function enjoyFestiveDinner(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): ChristmasActionResult<{ completedBoth: boolean }> {
  if (hasProcessedAction(snapshot, actionId)) {
    const d = snapshot.christmas.dinner;
    return { ok: true, snapshot, data: { completedBoth: Boolean(d?.completedAt) } };
  }
  const dinner = snapshot.christmas.dinner;
  if (!dinner || !dinner.readyAt) {
    return { ok: false, snapshot, errorKey: 'error.dinnerNotReady' };
  }
  if (dinner.enjoyedBy[actor] !== null) {
    return { ok: false, snapshot, errorKey: 'error.dinnerAlreadyEnjoyed' };
  }
  dinner.enjoyedBy[actor] = nowMs;
  let completedBoth = false;
  if (dinner.enjoyedBy.cn !== null && dinner.enjoyedBy.cl !== null) {
    dinner.completedAt = nowMs;
    unlockMemory(snapshot, 'memory_feast', actor, nowMs);
    completedBoth = true;
  }
  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'fest_dinner_enjoyed', actionId, nowMs, {
    dinnerId: dinner.id,
    completedBoth,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { completedBoth } };
}

// === Album Stamps & Seasonal Easter Eggs ===

export function stampMemory(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  memoryId: MemoryId,
  stampId: FestiveStampId,
  nowMs: number
): ChristmasActionResult {
  const mem = snapshot.christmas.album[memoryId];
  if (!mem) return { ok: false, snapshot, errorKey: 'error.memoryNotUnlocked' };
  if (!VALID_FESTIVE_STAMPS.has(stampId)) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }
  mem.stamps[actor] = stampId;
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot };
}

/** Sends snow (CN->CL) or jacaranda petals (CL->CN); also usable from hub without owning globe/drink. */
export function sendWeatherEffect(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  kind: 'snow' | 'jacaranda_petals',
  source: 'globe' | 'drink' | 'festival_hub',
  actionId: string,
  nowMs: number
): ChristmasActionResult<WeatherEffectRecord> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  const toSeat = getPartnerId(actor);
  const effect: WeatherEffectRecord = {
    id: `wx_${kind}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind,
    fromSeat: actor,
    toSeat,
    createdAt: nowMs,
    source,
    consumedAt: null,
    lastReplayAt: null,
  };
  snapshot.christmas.weatherEffects.push(effect);
  if (snapshot.christmas.weatherEffects.length > V22_CONFIG.goods.snowEffectRetentionMax) {
    snapshot.christmas.weatherEffects = snapshot.christmas.weatherEffects.slice(
      -V22_CONFIG.goods.snowEffectRetentionMax
    );
  }
  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(
    snapshot,
    actor,
    kind === 'snow' ? 'good_snow_sent' : 'good_petals_sent',
    actionId,
    nowMs,
    { effectId: effect.id, toSeat, source }
  );
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...effect } };
}

export function consumeWeatherEffect(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  effectId: string,
  nowMs: number
): ChristmasActionResult<WeatherEffectRecord> {
  const eff = snapshot.christmas.weatherEffects.find((e) => e.id === effectId);
  if (!eff) return { ok: false, snapshot, errorKey: 'error.invalidEffect' };
  if (eff.toSeat !== actor) return { ok: false, snapshot, errorKey: 'error.giftNotYours' };
  if (eff.consumedAt === null) {
    eff.consumedAt = nowMs;
    snapshot.updatedAt = nowMs;
  }
  return { ok: true, snapshot, data: { ...eff } };
}

export function replayWeatherEffect(
  snapshot: RoomSnapshot,
  effectId: string,
  nowMs: number
): ChristmasActionResult<WeatherEffectRecord> {
  const eff = snapshot.christmas.weatherEffects.find((e) => e.id === effectId);
  if (!eff) return { ok: false, snapshot, errorKey: 'error.invalidEffect' };
  eff.lastReplayAt = nowMs;
  return { ok: true, snapshot, data: { ...eff } };
}

/** Triggers `memory_c05` ("黑猫与星灯") when lighting a lantern at night during the season. */
export function checkNightLanternMemory(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  nowMs: number
): boolean {
  if (!isSeasonStarted(snapshot)) return false;
  const local = getLocalTimeSnapshot(actor, nowMs);
  const isNight =
    local.hour >= V22_CONFIG.christmas.nightLanternStartHour ||
    local.hour < V22_CONFIG.christmas.nightLanternEndHour;
  if (!isNight) return false;
  return unlockMemory(snapshot, 'memory_c05', actor, nowMs);
}

/** Checks viewer's local Dec 24 Christmas Eve Santa note (works with DEV time simulation). */
export function checkChristmasEveSantaNote(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  nowMs: number
): boolean {
  if (!isSeasonStarted(snapshot)) return false;
  if (snapshot.christmas.santaNotes[actor]) return false;
  const local = getLocalTimeSnapshot(actor, nowMs);
  if (
    local.month !== V22_CONFIG.christmas.christmasEveMonth ||
    local.day !== V22_CONFIG.christmas.christmasEveDay
  ) {
    return false;
  }
  snapshot.christmas.santaNotes[actor] = {
    seasonId: snapshot.christmas.seasonId,
    seat: actor,
    localDate: local.localDate,
    createdAt: nowMs,
    readAt: null,
    message: SANTA_EVE_MESSAGES[actor],
  };
  snapshot.updatedAt = nowMs;
  return true;
}

/** Dual-star shimmer strictly requires DISTINCT seats (`cn` AND `cl`) online simultaneously. */
export function recordDualStarShimmer(
  snapshot: RoomSnapshot,
  presence: { cnOnline: boolean; clOnline: boolean },
  nowMs: number
): boolean {
  if (!presence.cnOnline || !presence.clOnline) return false;
  if (!isSeasonStarted(snapshot)) return false;
  snapshot.christmas.dualStarShimmerAt = nowMs;
  snapshot.christmas.dualStarShimmerCount += 1;
  snapshot.updatedAt = nowMs;
  return true;
}

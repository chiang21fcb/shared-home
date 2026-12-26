import { getPartnerId } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { MUG_DRINKS, PLACEABLE_GOODS, ROOM_SLOTS, ROOM_SLOT_IDS } from '@/data/v22/goods';
import { V22_CONFIG } from '@/data/v22/config';
import { getOrdersAffectedByIngredients } from '@/game/v2/orders';
import { getCardDefinition, getCardState } from '@/game/v2/seriesState';
import { sliceGraphemes } from '@/game/v2/format';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import { checkNightLanternMemory, sendWeatherEffect } from '@/game/v22/christmasEngine';
import type {
  GoodsActionResult,
  GoodsState,
  IngredientId,
  MugDrinkId,
  MugDrinkSlot,
  PetId,
  PlaceableGoodId,
  PlayerId,
  RoomSlotId,
  RoomSlotState,
  RoomSnapshot,
  SeriesCardId,
  StampId,
} from '@/types/game';

export function createInitialGoodsState(): GoodsState {
  const slots = {} as Record<RoomSlotId, RoomSlotState>;
  for (const slotId of ROOM_SLOT_IDS) {
    slots[slotId] = {
      slotId,
      goodId: null,
      slotVersion: 0,
      placedBy: null,
      placedAt: null,
    };
  }
  return {
    slots,
    moonLamp: {
      isOn: false,
      updatedBy: null,
      updatedAt: null,
      note: '',
      noteAuthor: null,
      noteAt: null,
      reply: '',
      replyAuthor: null,
      replyAt: null,
      replyStampId: null,
    },
    mugPair: { cn: null, cl: null },
    snowGlobe: {
      lastShakenAt: null,
      lastShakenBy: null,
      shakeCount: 0,
    },
    goldenPlush: {
      hugCount: 0,
      lastHuggedAt: null,
      lastHuggedBy: null,
      attractedPetId: null,
      attractedUntil: null,
    },
    cookieJar: {
      count: 0,
      totalBaked: 0,
      totalTaken: 0,
      lastBakedBy: null,
      lastBakedAt: null,
      lastTakenBy: null,
      lastTakenAt: null,
    },
    decor: {
      vinylPlaying: false,
      ambientWind: 0.35,
      ambientRain: 0.35,
      audioMuted: true,
      fairyLightsOn: false,
      corkboardPinnedCardIds: [],
    },
  };
}

export function isGoodOwned(snapshot: RoomSnapshot, goodId: PlaceableGoodId): boolean {
  const card = getCardState(snapshot.series, goodId);
  return Boolean(card && card.ownedAt !== null);
}

export function getOwnedPlaceableGoods(snapshot: RoomSnapshot): PlaceableGoodId[] {
  return (Object.keys(PLACEABLE_GOODS) as PlaceableGoodId[]).filter((id) =>
    isGoodOwned(snapshot, id)
  );
}

export function findSlotHoldingGood(
  snapshot: RoomSnapshot,
  goodId: PlaceableGoodId
): RoomSlotState | null {
  for (const slot of Object.values(snapshot.goods.slots)) {
    if (slot.goodId === goodId) return slot;
  }
  return null;
}

export function getStoredPlaceableGoods(snapshot: RoomSnapshot): PlaceableGoodId[] {
  const placed = new Set(
    Object.values(snapshot.goods.slots)
      .map((slot) => slot.goodId)
      .filter((id): id is PlaceableGoodId => id !== null)
  );
  return getOwnedPlaceableGoods(snapshot).filter((id) => !placed.has(id));
}

/**
 * Places or swaps a home good/decor into a fixed 1F slot with optimistic `slotVersion` conflict
 * detection. Placing/previewing never mints stamps or spams footprints.
 */
export function placeGood(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  slotId: RoomSlotId,
  goodId: PlaceableGoodId,
  expectedSlotVersion: number,
  actionId: string,
  nowMs: number
): GoodsActionResult<RoomSlotState> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: snapshot.goods.slots[slotId] };
  }
  const slotDef = ROOM_SLOTS[slotId];
  const slot = snapshot.goods.slots[slotId];
  if (!slotDef || !slot) {
    return { ok: false, snapshot, errorKey: 'error.slotInvalid' };
  }
  if (!isGoodOwned(snapshot, goodId)) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  if (!slotDef.compatibleGoods.includes(goodId)) {
    return { ok: false, snapshot, errorKey: 'error.slotNotCompatible' };
  }
  if (slot.slotVersion !== expectedSlotVersion) {
    return {
      ok: false,
      snapshot,
      errorKey: 'error.slotConflict',
      conflictSlot: { ...slot },
    };
  }

  const prevSlot = findSlotHoldingGood(snapshot, goodId);
  if (prevSlot && prevSlot.slotId !== slotId) {
    prevSlot.goodId = null;
    prevSlot.slotVersion += 1;
    prevSlot.placedBy = actor;
    prevSlot.placedAt = nowMs;
  }

  slot.goodId = goodId;
  slot.slotVersion += 1;
  slot.placedBy = actor;
  slot.placedAt = nowMs;

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...slot } };
}

/** Removes a displayed good into shared storage. Pending drinks/notes/challenges remain deliverable. */
export function storeGood(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  slotId: RoomSlotId,
  expectedSlotVersion: number,
  actionId: string,
  nowMs: number
): GoodsActionResult<RoomSlotState> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: snapshot.goods.slots[slotId] };
  }
  const slot = snapshot.goods.slots[slotId];
  if (!slot) {
    return { ok: false, snapshot, errorKey: 'error.slotInvalid' };
  }
  if (slot.slotVersion !== expectedSlotVersion) {
    return {
      ok: false,
      snapshot,
      errorKey: 'error.slotConflict',
      conflictSlot: { ...slot },
    };
  }
  slot.goodId = null;
  slot.slotVersion += 1;
  slot.placedBy = actor;
  slot.placedAt = nowMs;

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...slot } };
}

export interface MoonLampUpdateInput {
  isOn: boolean;
  note?: string;
  reply?: string;
  replyStampId?: StampId | null;
}

/**
 * Toggles the moon lamp and optionally leaves a goodnight note or morning reply.
 * Only meaningful notes/replies emit a footprint; plain switch toggling never farms stamps.
 */
export function setMoonLampState(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  input: MoonLampUpdateInput,
  actionId: string,
  nowMs: number
): GoodsActionResult<{ memoryUnlocked: boolean }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { memoryUnlocked: false } };
  }
  if (!isGoodOwned(snapshot, 'home_moon_lamp')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }

  const lamp = snapshot.goods.moonLamp;
  lamp.isOn = input.isOn;
  lamp.updatedBy = actor;
  lamp.updatedAt = nowMs;

  const cleanNote =
    typeof input.note === 'string'
      ? sliceGraphemes(input.note, V22_CONFIG.goods.moonNoteMaxGraphemes, true)
      : '';
  const cleanReply =
    typeof input.reply === 'string'
      ? sliceGraphemes(input.reply, V22_CONFIG.goods.moonNoteMaxGraphemes, true)
      : '';

  let hasMeaningfulMessage = false;
  if (cleanNote) {
    lamp.note = cleanNote;
    lamp.noteAuthor = actor;
    lamp.noteAt = nowMs;
    lamp.reply = '';
    lamp.replyAuthor = null;
    lamp.replyAt = null;
    lamp.replyStampId = null;
    hasMeaningfulMessage = true;
  }
  if (cleanReply || input.replyStampId) {
    lamp.reply = cleanReply;
    lamp.replyAuthor = actor;
    lamp.replyAt = nowMs;
    lamp.replyStampId = input.replyStampId ?? lamp.replyStampId;
    hasMeaningfulMessage = true;
  }

  let memoryUnlocked = false;
  if (lamp.isOn) {
    memoryUnlocked = checkNightLanternMemory(snapshot, actor, nowMs);
  }

  recordProcessedAction(snapshot, actionId);
  if (hasMeaningfulMessage) {
    appendRoomEvent(snapshot, actor, 'good_moon_note', actionId, nowMs, {
      goodId: 'home_moon_lamp',
      isOn: lamp.isOn,
      isReply: Boolean(cleanReply || input.replyStampId),
      stampId: input.replyStampId ?? null,
    });
  }
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { memoryUnlocked } };
}

/**
 * Sends a drink to the partner's independent mug slot (empty / hot / cold).
 * Base drinks are free; festive X02/X05 dishes can also be served by consuming one available
 * dish instance atomically so it cannot be double-gifted or double-consumed.
 */
export function sendMugDrink(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  drinkId: MugDrinkId,
  opts: { note?: string; festiveDishId?: string | null } = {},
  actionId: string,
  nowMs: number
): GoodsActionResult<MugDrinkSlot> {
  if (hasProcessedAction(snapshot, actionId)) {
    const recipient = getPartnerId(actor);
    return { ok: true, snapshot, data: snapshot.goods.mugPair[recipient] ?? undefined };
  }
  const def = MUG_DRINKS[drinkId];
  if (!def) {
    return { ok: false, snapshot, errorKey: 'error.mugDrinkInvalid' };
  }
  if (!isGoodOwned(snapshot, 'home_mug_pair')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const recipient = getPartnerId(actor);
  const existing = snapshot.goods.mugPair[recipient];
  if (existing && existing.claimedAt === null) {
    return { ok: false, snapshot, errorKey: 'error.mugSlotOccupied' };
  }

  let source: 'base' | 'festive_dish' = 'base';
  let sourceDishInstanceId: string | null = null;
  if (opts.festiveDishId) {
    const dish = snapshot.christmas.dishes.find((d) => d.id === opts.festiveDishId);
    if (!dish) return { ok: false, snapshot, errorKey: 'error.dishUnavailable' };
    if (dish.status !== 'available') return { ok: false, snapshot, errorKey: 'error.dishAlreadyUsed' };
    if (def.festiveRecipeId && dish.recipeId !== def.festiveRecipeId) {
      return { ok: false, snapshot, errorKey: 'error.mugDrinkInvalid' };
    }
    if (!def.festiveRecipeId) {
      return { ok: false, snapshot, errorKey: 'error.mugDrinkInvalid' };
    }
    dish.status = 'served_mug';
    dish.targetSeat = recipient;
    dish.consumedAt = nowMs;
    dish.consumedBy = actor;
    source = 'festive_dish';
    sourceDishInstanceId = dish.id;
  }

  const slot: MugDrinkSlot = {
    id: `mug_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    drinkId,
    visualState: def.visualState,
    source,
    sourceDishInstanceId,
    sentBy: actor,
    recipient,
    note: sliceGraphemes(opts.note ?? '', V22_CONFIG.goods.drinkNoteMaxGraphemes),
    sentAt: nowMs,
    claimedAt: null,
    replyStampId: null,
  };
  snapshot.goods.mugPair[recipient] = slot;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'good_drink_sent', actionId, nowMs, {
    drinkSlotId: slot.id,
    drinkId,
    visualState: slot.visualState,
    source,
    recipient,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { ...slot } };
}

export function claimMugDrink(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  replyStampId: StampId | null,
  actionId: string,
  nowMs: number
): GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  const slot = snapshot.goods.mugPair[actor];
  if (!slot || slot.claimedAt !== null) {
    return { ok: false, snapshot, errorKey: 'error.mugEmpty' };
  }

  const drinkId = slot.drinkId;
  const from = slot.sentBy;
  const drinkSlotId = slot.id;
  snapshot.goods.mugPair[actor] = null;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'good_drink_claimed', actionId, nowMs, {
    drinkSlotId,
    drinkId,
    from,
    replyStampId,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { drinkId, from } };
}

export function shakeSnowGlobe(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  opts: { sendSnow?: boolean } = {},
  actionId: string,
  nowMs: number
): GoodsActionResult<{ effectId: string | null }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { effectId: null } };
  }
  if (!isGoodOwned(snapshot, 'home_andes_globe')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  snapshot.goods.snowGlobe.lastShakenAt = nowMs;
  snapshot.goods.snowGlobe.lastShakenBy = actor;
  snapshot.goods.snowGlobe.shakeCount += 1;

  let effectId: string | null = null;
  if (opts.sendSnow) {
    const eff = sendWeatherEffect(snapshot, actor, 'snow', 'globe', `${actionId}_snow`, nowMs);
    if (eff.ok && eff.data) effectId = eff.data.id;
  } else {
    recordProcessedAction(snapshot, actionId);
  }
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { effectId } };
}

/** Hugs the golden plush and attracts an already-unlocked pet nearby (never unlocks early!). */
export function hugGoldenPlush(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  preferredPetId: PetId | null,
  actionId: string,
  nowMs: number
): GoodsActionResult<{ attractedPetId: PetId | null }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return {
      ok: true,
      snapshot,
      data: { attractedPetId: (snapshot.goods.goldenPlush.attractedPetId as PetId) ?? null },
    };
  }
  if (!isGoodOwned(snapshot, 'home_golden_plush')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const unlocked = (Object.keys(snapshot.pets) as PetId[]).filter(
    (id) => snapshot.pets[id]?.unlockedAt !== null && !snapshot.pets[id]?.isAway
  );
  const chosen =
    preferredPetId && unlocked.includes(preferredPetId)
      ? preferredPetId
      : unlocked.includes('g01')
        ? 'g01'
        : unlocked[0] ?? null;

  snapshot.goods.goldenPlush.hugCount += 1;
  snapshot.goods.goldenPlush.lastHuggedAt = nowMs;
  snapshot.goods.goldenPlush.lastHuggedBy = actor;
  snapshot.goods.goldenPlush.attractedPetId = chosen;
  snapshot.goods.goldenPlush.attractedUntil = nowMs + V22_CONFIG.goods.plushAttractDurationMs;

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { attractedPetId: chosen } };
}

/**
 * Cookie jar baking: 2 collectible ingredients -> 4 cookies, cap 12.
 * Rejects pantry staples, warns when active orders need the chosen ingredients unless confirmed,
 * and deducts/credits atomically inside the caller's single IDB transaction.
 */
export function bakeCookies(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  rawIngredients: string[],
  confirmOrderImpact: boolean,
  actionId: string,
  nowMs: number
): GoodsActionResult<{ count: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { count: snapshot.goods.cookieJar.count } };
  }
  if (!isGoodOwned(snapshot, 'home_cookie_jar')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  if (rawIngredients.length !== V22_CONFIG.goods.cookieBakeCost) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }
  const ingredients = rawIngredients as IngredientId[];
  if (ingredients.some((id) => !INGREDIENTS[id])) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid' };
  }
  const jar = snapshot.goods.cookieJar;
  if (jar.count + V22_CONFIG.goods.cookieBakeYield > V22_CONFIG.goods.cookieJarCap) {
    return { ok: false, snapshot, errorKey: 'error.cookieJarFull' };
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
  jar.count += V22_CONFIG.goods.cookieBakeYield;
  jar.totalBaked += V22_CONFIG.goods.cookieBakeYield;
  jar.lastBakedBy = actor;
  jar.lastBakedAt = nowMs;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'good_cookie_baked', actionId, nowMs, {
    goodId: 'home_cookie_jar',
    ingredients,
    count: jar.count,
  });
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { count: jar.count } };
}

/** Takes exactly 1 cookie atomically; never drops below 0 or spoils. */
export function takeCookie(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): GoodsActionResult<{ count: number }> {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, data: { count: snapshot.goods.cookieJar.count } };
  }
  if (!isGoodOwned(snapshot, 'home_cookie_jar')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const jar = snapshot.goods.cookieJar;
  if (jar.count <= 0) {
    return { ok: false, snapshot, errorKey: 'error.cookieJarEmpty' };
  }
  jar.count -= 1;
  jar.totalTaken += 1;
  jar.lastTakenBy = actor;
  jar.lastTakenAt = nowMs;

  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { count: jar.count } };
}

export function toggleFairyLights(
  snapshot: RoomSnapshot,
  isOn: boolean,
  nowMs: number
): GoodsActionResult<{ isOn: boolean }> {
  if (!isGoodOwned(snapshot, 'card_s1_decor_fairy_lights')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  snapshot.goods.decor.fairyLightsOn = isOn;
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: { isOn } };
}

export function updateVinylControls(
  snapshot: RoomSnapshot,
  patch: Partial<{
    vinylPlaying: boolean;
    ambientWind: number;
    ambientRain: number;
    audioMuted: boolean;
  }>,
  nowMs: number
): GoodsActionResult {
  if (!isGoodOwned(snapshot, 'card_s1_decor_vinyl')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  if (typeof patch.vinylPlaying === 'boolean') {
    snapshot.goods.decor.vinylPlaying = patch.vinylPlaying;
  }
  if (typeof patch.ambientWind === 'number' && Number.isFinite(patch.ambientWind)) {
    snapshot.goods.decor.ambientWind = clamp(patch.ambientWind);
  }
  if (typeof patch.ambientRain === 'number' && Number.isFinite(patch.ambientRain)) {
    snapshot.goods.decor.ambientRain = clamp(patch.ambientRain);
  }
  if (typeof patch.audioMuted === 'boolean') {
    snapshot.goods.decor.audioMuted = patch.audioMuted;
  }
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot };
}

export function toggleCorkboardPin(
  snapshot: RoomSnapshot,
  cardId: SeriesCardId,
  pinned: boolean,
  nowMs: number
): GoodsActionResult<SeriesCardId[]> {
  if (!isGoodOwned(snapshot, 'card_s1_decor_corkboard')) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const cardDef = getCardDefinition(cardId);
  const cardState = getCardState(snapshot.series, cardId);
  if (!cardDef || cardDef.kind !== 'postcard' || !cardState || cardState.ownedAt === null) {
    return { ok: false, snapshot, errorKey: 'error.goodNotOwned' };
  }
  const current = new Set(snapshot.goods.decor.corkboardPinnedCardIds);
  if (pinned) current.add(cardId);
  else current.delete(cardId);
  snapshot.goods.decor.corkboardPinnedCardIds = Array.from(current);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot, data: [...snapshot.goods.decor.corkboardPinnedCardIds] };
}

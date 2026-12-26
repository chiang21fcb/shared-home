import type {
  FootprintActionType,
  FootprintEvent,
  FootprintGroup,
  PlayerId,
  RoomEvent,
  RoomEventType,
  RoomSnapshot,
} from '@/types/game';

const FOOTPRINT_TYPES = new Set<RoomEventType>([
  'collect_basket',
  'help_collect_basket',
  'cook_meal',
  'leave_meal',
  'receive_meal',
  'start_relay',
  'finish_relay',
  'feed_pet',
  'write_note',
  'send_stamp',
  'clean_dust',
  'water_herbs',
  'harvest_herbs',
  'rescue_home',
  'open_pack',
  'gift_pack',
  'order_placed',
  'order_withdrawn',
  'order_fulfilled',
  'exchange_stamp',
  'pet_renamed',
  'pet_arrived',
  'visitor_interacted',
  'good_moon_note',
  'good_drink_sent',
  'good_drink_claimed',
  'good_snow_sent',
  'good_petals_sent',
  'good_cookie_baked',
  'fest_season_started',
  'fest_tree_lit',
  'fest_gift_sent',
  'fest_gift_opened',
  'fest_stocking_sent',
  'fest_stocking_claimed',
  'fest_dish_cooked',
  'fest_dinner_prepared',
  'fest_dinner_enjoyed',
  'catch_challenge_sent',
  'catch_challenge_completed',
]);

const GROUP_BY_TYPE: Partial<Record<FootprintActionType, FootprintGroup>> = {
  collect_basket: 'basket',
  help_collect_basket: 'basket',
  cook_meal: 'kitchen',
  leave_meal: 'meal',
  receive_meal: 'meal',
  start_relay: 'relay',
  finish_relay: 'relay',
  feed_pet: 'pet',
  pet_renamed: 'pet',
  pet_arrived: 'pet',
  visitor_interacted: 'pet',
  write_note: 'note',
  send_stamp: 'stamp',
  clean_dust: 'care',
  water_herbs: 'care',
  harvest_herbs: 'care',
  rescue_home: 'care',
  open_pack: 'pack',
  gift_pack: 'pack',
  order_placed: 'order',
  order_withdrawn: 'order',
  order_fulfilled: 'order',
  exchange_stamp: 'exchange',
  good_moon_note: 'goods',
  good_drink_sent: 'goods',
  good_drink_claimed: 'goods',
  good_snow_sent: 'goods',
  good_petals_sent: 'goods',
  good_cookie_baked: 'goods',
  fest_season_started: 'festival',
  fest_tree_lit: 'festival',
  fest_gift_sent: 'festival',
  fest_gift_opened: 'festival',
  fest_stocking_sent: 'festival',
  fest_stocking_claimed: 'festival',
  fest_dish_cooked: 'festival',
  fest_dinner_prepared: 'festival',
  fest_dinner_enjoyed: 'festival',
  catch_challenge_sent: 'catch',
  catch_challenge_completed: 'catch',
};

const MERGE_WINDOW_MS = 15 * 60 * 1000;

let debugSuppressEffects = false;

/** Used only by the DEV panel. Debug actions must not write footprints or rewards. */
export function setV2EffectSuppression(suppress: boolean): void {
  debugSuppressEffects = suppress;
}

export function isV2EffectSuppressed(): boolean {
  return debugSuppressEffects;
}

export function isFootprintEligibleType(type: RoomEventType): boolean {
  return FOOTPRINT_TYPES.has(type);
}

function objectIdForEvent(event: RoomEvent): string | null {
  const d = event.data;
  const pick = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
  switch (event.type) {
    case 'collect_basket':
    case 'help_collect_basket':
      return pick(d.basketId);
    case 'cook_meal':
      return pick(d.recipeId);
    case 'leave_meal':
    case 'receive_meal':
      return pick(d.mealId);
    case 'start_relay':
    case 'finish_relay':
      return pick(d.relayJobId) ?? pick(d.recipeId);
    case 'feed_pet':
      return pick(d.petId);
    case 'write_note':
    case 'send_stamp':
      return pick(d.noteId) ?? pick(d.petId) ?? pick(d.target) ?? pick(d.mealId);
    case 'clean_dust':
      return pick(d.dustId);
    case 'water_herbs':
    case 'harvest_herbs':
    case 'rescue_home':
      return pick(d.episodeId) ?? pick(d.recipeId);
    case 'open_pack':
    case 'gift_pack':
      return pick(d.packId);
    case 'order_placed':
    case 'order_withdrawn':
    case 'order_fulfilled':
      return pick(d.orderId);
    case 'exchange_stamp':
      return pick(d.weekKey) ?? 'leftover-box';
    case 'pet_renamed':
    case 'pet_arrived':
    case 'visitor_interacted':
      return pick(d.petId);
    case 'good_moon_note':
      return pick(d.goodId) ?? 'home_moon_lamp';
    case 'good_drink_sent':
    case 'good_drink_claimed':
      return pick(d.drinkSlotId);
    case 'good_snow_sent':
    case 'good_petals_sent':
      return pick(d.effectId);
    case 'good_cookie_baked':
      return 'home_cookie_jar';
    case 'fest_season_started':
    case 'fest_tree_lit':
      return pick(d.seasonId);
    case 'fest_gift_sent':
    case 'fest_gift_opened':
      return pick(d.giftId);
    case 'fest_stocking_sent':
    case 'fest_stocking_claimed':
      return pick(d.stockingItemId);
    case 'fest_dish_cooked':
      return pick(d.dishId) ?? pick(d.recipeId);
    case 'fest_dinner_prepared':
    case 'fest_dinner_enjoyed':
      return pick(d.dinnerId);
    case 'catch_challenge_sent':
    case 'catch_challenge_completed':
      return pick(d.challengeId);
    default:
      return null;
  }
}

function relationForEvent(
  snapshot: RoomSnapshot,
  event: RoomEvent,
  objectId: string | null
): string | null {
  const provided = event.data.relatedFootprintId;
  if (typeof provided === 'string' && provided.length > 0) return provided;

  if (!objectId) return null;
  const find = (types: RoomEventType[], otherSeatOnly: boolean) =>
    [...snapshot.footprints]
      .reverse()
      .find(
        (fp) =>
          fp.objectId === objectId &&
          types.includes(fp.actionType as RoomEventType) &&
          (!otherSeatOnly || fp.seat !== event.actor)
      )?.id ?? null;

  switch (event.type) {
    case 'receive_meal':
      return find(['leave_meal'], true);
    case 'finish_relay':
      return find(['start_relay'], true);
    case 'open_pack':
      return find(['gift_pack'], true);
    case 'order_fulfilled':
      return find(['order_placed'], true);
    case 'good_drink_claimed':
      return find(['good_drink_sent'], true);
    case 'fest_gift_opened':
      return find(['fest_gift_sent'], true);
    case 'fest_stocking_claimed':
      return find(['fest_stocking_sent'], true);
    case 'catch_challenge_completed':
      return find(['catch_challenge_sent'], true);
    default:
      return null;
  }
}

/**
 * Adds a private footprint from a freshly appended room event, EXCEPT when the event is not
 * an explicit life action, the seat paused sharing, or DEV suppressed effects.
 * Passive online/milestone/pet-arrival events are deliberately never placed on the timeline.
 */
export function appendFootprintForEvent(snapshot: RoomSnapshot, event: RoomEvent): FootprintEvent | null {
  if (debugSuppressEffects) return null;
  if (!isFootprintEligibleType(event.type)) return null;
  const member = snapshot.members[event.actor];
  if (!member || member.shareFootprints === false) return null;

  const actionType = event.type as FootprintActionType;
  const group = GROUP_BY_TYPE[actionType] ?? 'other';
  const objectId = objectIdForEvent(event);
  const relatedFootprintId = relationForEvent(snapshot, event, objectId);

  // Same seat visit: merge every category into the most recent group whose FIRST
  // action is strictly under 15 minutes old. Existing group IDs and their stamps
  // stay untouched; a new event merely joins that visit card.
  let groupId = `fpgroup_${event.actor}_${event.createdAt}`;
  const sameSeat = snapshot.footprints.filter((fp) => fp.seat === event.actor);
  if (sameSeat.length > 0) {
    const starts = new Map<string, number>();
    for (const fp of sameSeat) {
      const start = starts.get(fp.groupId);
      if (start === undefined || fp.at < start) starts.set(fp.groupId, fp.at);
    }
    const matching = [...starts.entries()]
      .filter(
        ([, start]) =>
          event.createdAt >= start && event.createdAt - start < MERGE_WINDOW_MS
      )
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (matching.length > 0) groupId = matching[0][0];
  }

  const footprint: FootprintEvent = {
    id: `fp_${event.id}`,
    roomId: snapshot.roomId,
    seat: event.actor,
    at: event.createdAt,
    actionType,
    group,
    groupId,
    objectId,
    sourceEventId: event.id,
    relatedFootprintId,
    data: { ...event.data },
  };
  snapshot.footprints.push(footprint);

  // 48h timeline queries are never truncated by the V1 400-event log bound.
  const cutoff = event.createdAt - 14 * 24 * 60 * 60 * 1000;
  if (snapshot.footprints.length > 3000) {
    snapshot.footprints = snapshot.footprints.filter((fp) => fp.at >= cutoff).slice(-3000);
  }
  return footprint;
}

export function setFootprintPrivacy(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  share: boolean
): RoomSnapshot {
  snapshot.members[actor].shareFootprints = share;
  return snapshot;
}

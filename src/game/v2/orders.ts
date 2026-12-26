import { getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import {
  awardClosedLoopStamp,
} from '@/game/v2/stampCard';
import type {
  MealOrder,
  PlayerId,
  RecipeId,
  RelayCookingJob,
  RoomSnapshot,
} from '@/types/game';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';

export interface OrderResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  errorKey?: 'error.orderInvalidRecipe' | 'error.orderOwn';
  order?: MealOrder;
}

export interface FulfilledOrderInfo {
  orderId: string;
  recipeId: RecipeId;
  orderedBy: PlayerId;
  fulfilledBy: PlayerId;
  sourceId: string;
  stampAwarded: boolean;
  loopKey: string;
}

/** Each seat has one long-lived order slot. Replacing/withdrawing is always allowed. */
export function placeOrder(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  actionId: string,
  nowMs: number
): OrderResult {
  if (!RECIPES[recipeId]) {
    return { ok: false, snapshot, errorKey: 'error.orderInvalidRecipe' };
  }
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, order: snapshot.orders[actor] ?? undefined };
  }
  const order: MealOrder = {
    id: `order_${actor}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    orderedBy: actor,
    target: getPartnerId(actor),
    recipeId,
    status: 'active',
    createdAt: nowMs,
    updatedAt: nowMs,
    fulfilledAt: null,
    fulfilledBy: null,
    sourceMealId: null,
    sourceRelayId: null,
  };
  snapshot.orders[actor] = order;
  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'order_placed', actionId, nowMs, {
    orderId: order.id,
    recipeId,
    target: order.target,
  });
  return { ok: true, snapshot, order };
}

export function withdrawOrder(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): OrderResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  recordProcessedAction(snapshot, actionId);
  const previous = snapshot.orders[actor];
  snapshot.orders[actor] = null;
  if (previous) {
    appendRoomEvent(snapshot, actor, 'order_withdrawn', actionId, nowMs, {
      orderId: previous.id,
      recipeId: previous.recipeId,
      status: previous.status,
    });
  }
  return { ok: true, snapshot, order: previous ?? undefined };
}

function orderHasPostRecipeCook(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  order: MealOrder
): boolean {
  return snapshot.events.some(
    (event) =>
      event.type === 'cook_meal' &&
      event.actor === actor &&
      event.data.recipeId === order.recipeId &&
      event.createdAt >= order.updatedAt
  );
}

export function isQuickOrderEligible(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  receiver: PlayerId,
  recipeId: RecipeId
): boolean {
  if (actor === receiver) return false;
  const order = snapshot.orders[receiver];
  if (!order || order.status !== 'active') return false;
  if (order.orderedBy !== receiver || order.target !== actor) return false;
  if (order.recipeId !== recipeId) return false;
  return orderHasPostRecipeCook(snapshot, actor, order);
}

/**
 * Quick-dish order: partner must have cooked the ordered dish after the order version existed,
 * then successfully leave it under the cloche for the order's owner. Returns null when ineligible.
 */
export function fulfillQuickOrderOnLeave(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  receiver: PlayerId,
  recipeId: RecipeId,
  mealId: string,
  sourceEventId: string,
  nowMs: number
): FulfilledOrderInfo | null {
  if (!isQuickOrderEligible(snapshot, actor, receiver, recipeId)) return null;
  const order = snapshot.orders[receiver]!;

  order.status = 'fulfilled';
  order.updatedAt = nowMs;
  order.fulfilledAt = nowMs;
  order.fulfilledBy = actor;
  order.sourceMealId = mealId;
  order.sourceRelayId = null;

  // Bonus loop stamps have their own weekly cap; fulfillment is never blocked by it.
  const stamp = awardClosedLoopStamp(
    snapshot,
    actor,
    `order:${order.id}`,
    sourceEventId,
    nowMs
  );
  return {
    orderId: order.id,
    recipeId,
    orderedBy: receiver,
    fulfilledBy: actor,
    sourceId: mealId,
    stampAwarded: stamp.awarded,
    loopKey: `order:${order.id}`,
  };
}

/** Binds a relay pot to the partner's active order version at start time. */
export function bindOrderToRelayStart(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  nowMs: number
): string | null {
  const partner = getPartnerId(actor);
  const order = snapshot.orders[partner];
  if (!order || order.status !== 'active') return null;
  if (order.target !== actor || order.recipeId !== recipeId) return null;
  if (order.updatedAt > nowMs) return null;
  return order.id;
}

/**
 * Relay order completion: only the order owner collects the pot, and the pot must have been
 * bound to this exact order id at start time. Replacing the order therefore invalidates old pots.
 */
export function fulfillRelayOrderOnCollect(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  job: RelayCookingJob,
  relayId: string,
  nowMs: number,
  awardLoop: boolean
): FulfilledOrderInfo | null {
  if (!job.orderId) return null;
  const order = snapshot.orders[actor];
  if (!order || order.status !== 'active') return null;
  if (order.id !== job.orderId) return null;
  if (order.orderedBy !== actor || order.target !== job.startedBy) return null;
  if (order.recipeId !== job.recipeId) return null;
  if (order.updatedAt > job.startedAt) return null;
  if (job.startedAt > nowMs) return null;

  order.status = 'fulfilled';
  order.updatedAt = nowMs;
  order.fulfilledAt = nowMs;
  order.fulfilledBy = actor;
  order.sourceMealId = null;
  order.sourceRelayId = relayId;

  let stampAwarded = false;
  if (awardLoop) {
    stampAwarded = awardClosedLoopStamp(
      snapshot,
      actor,
      `order:${order.id}`,
      `order_fulfilled_${order.id}`,
      nowMs
    ).awarded;
  }
  return {
    orderId: order.id,
    recipeId: order.recipeId,
    orderedBy: actor,
    fulfilledBy: actor,
    sourceId: relayId,
    stampAwarded,
    loopKey: `order:${order.id}`,
  };
}

/** Active orders whose recipe uses any of the given ingredients (for pre-confirm impact notice). */
export function getOrdersAffectedByIngredients(
  snapshot: RoomSnapshot,
  ingredientIds: string[]
): MealOrder[] {
  const selected = new Set(ingredientIds);
  return (['cn', 'cl'] as PlayerId[])
    .map((seat) => snapshot.orders[seat])
    .filter((order): order is MealOrder => {
      if (!order || order.status !== 'active') return false;
      return RECIPES[order.recipeId].ingredients.some((ing) => selected.has(ing));
    });
}

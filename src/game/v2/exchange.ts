import { INGREDIENTS } from '@/data/ingredients';
import { getRoomStampWeekKey, MAX_WEEKLY_EXCHANGES, getWeeklyExchangeCount, appendStampSlot, recordWeeklyExchange } from '@/game/v2/stampCard';
import { appendRoomEvent, hasProcessedAction, recordProcessedAction } from '@/game/world/initialState';
import type { IngredientId, PlayerId, RoomSnapshot } from '@/types/game';

export interface ExchangeResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  errorKey?: 'error.exchangeInvalid' | 'error.notEnoughIngredients' | 'error.weeklyExchangeLimit';
  newPackIds: string[];
}

/**
 * Leftover box: spend exactly two collectible ingredients (same kind allowed) for +1 shared stamp.
 * Pantry staples are not IngredientIds and can never be submitted. Weekly cap is checked inside
 * the same business transaction as the inventory deduction.
 */
export function exchangeLeftoversForStamp(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  rawIngredients: string[],
  actionId: string,
  nowMs: number
): ExchangeResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, newPackIds: [] };
  }
  if (rawIngredients.length !== 2) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid', newPackIds: [] };
  }
  const ingredients = rawIngredients as IngredientId[];
  if (ingredients.some((id) => !INGREDIENTS[id])) {
    return { ok: false, snapshot, errorKey: 'error.exchangeInvalid', newPackIds: [] };
  }
  if (getWeeklyExchangeCount(snapshot, nowMs) >= MAX_WEEKLY_EXCHANGES) {
    return { ok: false, snapshot, errorKey: 'error.weeklyExchangeLimit', newPackIds: [] };
  }

  const required: Partial<Record<IngredientId, number>> = {};
  for (const id of ingredients) required[id] = (required[id] ?? 0) + 1;
  for (const [id, qty] of Object.entries(required) as Array<[IngredientId, number]>) {
    if ((snapshot.inventory[id] ?? 0) < qty) {
      return { ok: false, snapshot, errorKey: 'error.notEnoughIngredients', newPackIds: [] };
    }
  }

  const beforePackIds = new Set(snapshot.packs.map((pack) => pack.id));
  const weekKey = getRoomStampWeekKey(nowMs);
  for (const [id, qty] of Object.entries(required) as Array<[IngredientId, number]>) {
    snapshot.inventory[id] = Math.max(0, (snapshot.inventory[id] ?? 0) - qty);
  }
  recordWeeklyExchange(snapshot, nowMs);
  appendStampSlot(snapshot, {
    seat: actor,
    earnedAt: nowMs,
    kind: 'exchange',
    sourceKey: `exchange:${weekKey}:${nowMs.toString(36)}`,
    sourceEventId: null,
    weekKey,
  });
  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'exchange_stamp', actionId, nowMs, {
    ingredients,
    weekKey,
  });
  const newPackIds = snapshot.packs.filter((p) => !beforePackIds.has(p.id)).map((p) => p.id);
  return { ok: true, snapshot, newPackIds };
}

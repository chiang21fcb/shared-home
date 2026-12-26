import { getBasketLocalDate } from '@/services/time/gameClock';
import { issueStampPackFor } from '@/game/v2/seriesState';
import type {
  PlayerId,
  RoomEventType,
  RoomSnapshot,
  SharedStampSlot,
} from '@/types/game';

export const STAMP_CARD_SIZE = 10;
export const MAX_WEEKLY_LOOP_STAMPS = 4;
export const MAX_WEEKLY_EXCHANGES = 3;

/** Explicit life actions eligible for the "first valid action of the day" stamp. */
const DAILY_STAMP_ELIGIBLE_ACTIONS = new Set<RoomEventType>([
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
]);

/** Per-seat daily boundary is local 06:00, using the same business-day helper as morning baskets. */
export function getSeatStampDayKey(actor: PlayerId, nowMs: number): string {
  return getBasketLocalDate(actor, nowMs);
}

/** Room week boundary is Monday 06:00 Asia/Shanghai. Before 06:00 Monday still belongs to last week. */
export function getRoomStampWeekKey(nowMs: number): string {
  const businessDate = getBasketLocalDate('cn', nowMs);
  const [y, m, d] = businessDate.split('-').map(Number);
  const utcNoon = Date.UTC(y, m - 1, d);
  const weekday = new Date(utcNoon).getUTCDay(); // 0 Sun .. 6 Sat
  const daysSinceMonday = (weekday + 6) % 7;
  const monday = new Date(utcNoon - daysSinceMonday * 86400000);
  return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, '0')}-${String(
    monday.getUTCDate()
  ).padStart(2, '0')}`;
}

export function canEarnDailyStampForAction(action: RoomEventType): boolean {
  return DAILY_STAMP_ELIGIBLE_ACTIONS.has(action);
}

/** Adds one stamp and auto-redeems every completed 10-slot card, carrying any remainder naturally. */
export function appendStampSlot(
  snapshot: RoomSnapshot,
  slot: Omit<SharedStampSlot, 'id'>
): { completedPacks: number } {
  let completedPacks = 0;
  const id = `st_${slot.earnedAt.toString(36)}_${snapshot.stampCard.totalIssued + 1}_${slot.seat}`;
  snapshot.stampCard.slots.push({ ...slot, id });
  snapshot.stampCard.totalIssued += 1;

  // Normally exactly 10, but the loop handles carried overflow too.
  while (snapshot.stampCard.slots.length >= STAMP_CARD_SIZE) {
    snapshot.stampCard.slots = snapshot.stampCard.slots.slice(STAMP_CARD_SIZE);
    snapshot.stampCard.packsEarned += 1;
    issueStampPackFor(snapshot, slot.seat, slot.earnedAt);
    completedPacks += 1;
  }
  return { completedPacks };
}

/**
 * Awards exactly one +1 stamp per seat per local business day for the first explicit life action.
 * Browsing, pack opening, timeline stamp replies, accessory switching, tutorial replay and debug
 * code never call this helper.
 */
export function awardDailyFirstStamp(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionType: RoomEventType,
  sourceEventId: string,
  nowMs: number
): boolean {
  if (!canEarnDailyStampForAction(actionType)) return false;
  const dayKey = getSeatStampDayKey(actor, nowMs);
  if (snapshot.stats.lastDailyStampDate[actor] === dayKey) return false;
  snapshot.stats.lastDailyStampDate[actor] = dayKey;
  appendStampSlot(snapshot, {
    seat: actor,
    earnedAt: nowMs,
    kind: 'daily',
    sourceKey: `daily:${actor}:${dayKey}`,
    sourceEventId,
    dayKey,
  });
  return true;
}

/**
 * +1 for a completed two-person loop (relay, completed partner order, teammate rescue).
 * At most 4 per room per Shanghai week; each loop object can only ever be counted once,
 * even if weekly quota is full or the action is retried.
 */
export function awardClosedLoopStamp(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  sourceKey: string,
  sourceEventId: string,
  nowMs: number
): { awarded: boolean; reason?: 'duplicate' | 'weeklyCap' } {
  if (!sourceKey) return { awarded: false, reason: 'duplicate' };
  if (snapshot.stampCard.processedLoopKeys.includes(sourceKey)) {
    return { awarded: false, reason: 'duplicate' };
  }
  snapshot.stampCard.processedLoopKeys.push(sourceKey);
  if (snapshot.stampCard.processedLoopKeys.length > 1000) {
    snapshot.stampCard.processedLoopKeys = snapshot.stampCard.processedLoopKeys.slice(-1000);
  }

  const weekKey = getRoomStampWeekKey(nowMs);
  const current = snapshot.stats.weeklyLoopStamps[weekKey] ?? 0;
  if (current >= MAX_WEEKLY_LOOP_STAMPS) {
    return { awarded: false, reason: 'weeklyCap' };
  }
  snapshot.stats.weeklyLoopStamps[weekKey] = current + 1;
  appendStampSlot(snapshot, {
    seat: actor,
    earnedAt: nowMs,
    kind: 'loop',
    sourceKey,
    sourceEventId,
    weekKey,
  });
  return { awarded: true };
}

export function getWeeklyLoopStampCount(snapshot: RoomSnapshot, nowMs: number): number {
  return snapshot.stats.weeklyLoopStamps[getRoomStampWeekKey(nowMs)] ?? 0;
}

export function getWeeklyExchangeCount(snapshot: RoomSnapshot, nowMs: number): number {
  return snapshot.stats.weeklyExchangeCounts[getRoomStampWeekKey(nowMs)] ?? 0;
}

export function recordWeeklyExchange(snapshot: RoomSnapshot, nowMs: number): void {
  const weekKey = getRoomStampWeekKey(nowMs);
  snapshot.stats.weeklyExchangeCounts[weekKey] =
    (snapshot.stats.weeklyExchangeCounts[weekKey] ?? 0) + 1;
}

export function getStampCardSummary(snapshot: RoomSnapshot, nowMs: number) {
  return {
    filled: snapshot.stampCard.slots.length,
    size: STAMP_CARD_SIZE,
    packsEarned: snapshot.stampCard.packsEarned,
    weeklyLoops: getWeeklyLoopStampCount(snapshot, nowMs),
    weeklyLoopCap: MAX_WEEKLY_LOOP_STAMPS,
    weeklyExchanges: getWeeklyExchangeCount(snapshot, nowMs),
    weeklyExchangeCap: MAX_WEEKLY_EXCHANGES,
    extraCredits: snapshot.series.extraCredits,
  };
}

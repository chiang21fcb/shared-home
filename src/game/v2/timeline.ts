import { getPartnerId, PLAYERS } from '@/data/config';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import type {
  FootprintActionType,
  FootprintEvent,
  PlayerId,
  RoomSnapshot,
  StampId,
  TimelineStampRecord,
} from '@/types/game';
import { recordProcessedAction } from '@/game/world/initialState';

export const TIMELINE_WINDOW_HOURS = 48;

export interface TimelineGroup {
  groupId: string;
  seat: PlayerId;
  group: FootprintEvent['group'];
  primaryAction: FootprintEvent['actionType'];
  startAt: number;
  endAt: number;
  events: FootprintEvent[];
  stamp: TimelineStampRecord | null;
}

export type TimelinePairKind = 'source' | 'morning_evening' | 'passing';

export interface TimelinePair {
  id: string;
  kind: TimelinePairKind;
  sourceType:
    | 'relay'
    | 'meal'
    | 'pack'
    | 'order'
    | 'rescue'
    | 'gift'
    | 'stocking'
    | 'drink'
    | 'challenge'
    | 'morning_evening'
    | 'passing';
  aGroup: string;
  bGroup: string;
  minutes: number;
}

export interface TimelineData {
  nowMs: number;
  startMs: number;
  endMs: number;
  groups: TimelineGroup[];
  pairs: TimelinePair[];
}

const SUMMARY_PRIORITY: Partial<Record<FootprintActionType, number>> = {
  fest_tree_lit: 0,
  fest_gift_opened: 1,
  fest_gift_sent: 2,
  leave_meal: 3,
  receive_meal: 4,
  open_pack: 5,
  order_fulfilled: 6,
  finish_relay: 7,
  catch_challenge_completed: 8,
  catch_challenge_sent: 9,
  fest_dinner_enjoyed: 10,
  rescue_home: 11,
  gift_pack: 12,
  fest_stocking_sent: 13,
  fest_stocking_claimed: 14,
  good_drink_sent: 15,
  good_drink_claimed: 16,
  good_moon_note: 17,
  good_snow_sent: 18,
  good_petals_sent: 19,
  fest_dinner_prepared: 20,
  fest_dish_cooked: 21,
  feed_pet: 22,
  cook_meal: 23,
  order_placed: 24,
  start_relay: 25,
  harvest_herbs: 26,
  water_herbs: 27,
  collect_basket: 28,
  help_collect_basket: 29,
  write_note: 30,
  send_stamp: 31,
  clean_dust: 32,
  exchange_stamp: 33,
  good_cookie_baked: 34,
  fest_season_started: 35,
  pet_arrived: 11,
  visitor_interacted: 22,
  pet_renamed: 36,
  order_withdrawn: 37,
};

/** Most emotionally important action first; stable on real time, then id. */
export function sortFootprintsForSummary(events: FootprintEvent[]): FootprintEvent[] {
  return [...events].sort((a, b) => {
    const pa = SUMMARY_PRIORITY[a.actionType] ?? 50;
    const pb = SUMMARY_PRIORITY[b.actionType] ?? 50;
    return pa - pb || a.at - b.at || a.id.localeCompare(b.id);
  });
}

const SOURCE_PRIORITY: Record<TimelinePair['sourceType'], number> = {
  relay: 0,
  gift: 1,
  pack: 2,
  challenge: 3,
  meal: 4,
  stocking: 5,
  drink: 6,
  order: 7,
  rescue: 8,
  morning_evening: 9,
  passing: 10,
};

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * One UTC-continuous 48h timeline. Footprints are already grouped into 15-minute cards at
 * write time; this query only reads the 48h window and computes real source pairs + ambient
 * morning/evening/passing arcs. No online/browse/debug entries exist in the source log.
 */
export function buildTimeline(snapshot: RoomSnapshot, nowMs: number): TimelineData {
  const startMs = nowMs - TIMELINE_WINDOW_HOURS * 60 * 60 * 1000;
  const endMs = nowMs;

  const inWindow = snapshot.footprints.filter((fp) => fp.at >= startMs && fp.at <= endMs);
  const byGroup = new Map<string, FootprintEvent[]>();
  for (const fp of inWindow) {
    const list = byGroup.get(fp.groupId) ?? [];
    list.push(fp);
    byGroup.set(fp.groupId, list);
  }
  const stampMap = new Map(snapshot.timelineStamps.map((st) => [st.cardKey, st]));
  const groups: TimelineGroup[] = [];
  for (const [groupId, events] of byGroup.entries()) {
    events.sort((a, b) => a.at - b.at);
    const first = events[0];
    const primary = sortFootprintsForSummary(events)[0] ?? first;
    groups.push({
      groupId,
      seat: first.seat,
      group: primary.group,
      primaryAction: primary.actionType,
      startAt: first.at,
      endAt: events[events.length - 1].at,
      events,
      stamp: stampMap.get(groupId) ?? null,
    });
  }
  groups.sort((a, b) => a.startAt - b.startAt || a.groupId.localeCompare(b.groupId));

  const groupByEventId = new Map<string, string>();
  const groupByFootprintId = new Map<string, string>();
  const orderPlacedGroup = new Map<string, string>();
  for (const fp of inWindow) {
    groupByEventId.set(fp.id, fp.groupId);
    groupByFootprintId.set(fp.id, fp.groupId);
    if (fp.actionType === 'order_placed' && fp.objectId) {
      orderPlacedGroup.set(fp.objectId, fp.groupId);
    }
  }
  void groupByEventId;
  const eventById = new Map(inWindow.map((fp) => [fp.id, fp]));
  const groupById = new Map(groups.map((g) => [g.groupId, g]));

  type SourcePairType = 'relay' | 'meal' | 'pack' | 'order' | 'rescue' | 'gift' | 'stocking' | 'drink' | 'challenge';
  const sourceCandidates = new Map<
    string,
    { kind: 'source'; sourceType: SourcePairType; a: string; b: string; atA: number; atB: number }
  >();

  const addSource = (
    a: string | undefined,
    b: string | undefined,
    sourceType: SourcePairType,
    atA?: number,
    atB?: number
  ) => {
    if (!a || !b || a === b) return;
    const ga = groupById.get(a);
    const gb = groupById.get(b);
    if (!ga || !gb || ga.seat === gb.seat) return;
    const key = pairKey(a, b);
    const old = sourceCandidates.get(key);
    const next = { kind: 'source' as const, sourceType, a, b, atA: atA ?? ga.startAt, atB: atB ?? gb.startAt };
    if (!old || SOURCE_PRIORITY[sourceType] < SOURCE_PRIORITY[old.sourceType]) {
      sourceCandidates.set(key, next);
    }
  };

  for (const fp of inWindow) {
    const myGroup = fp.groupId;
    if (fp.relatedFootprintId) {
      const related = eventById.get(fp.relatedFootprintId);
      const otherGroup = related?.groupId;
      if (fp.actionType === 'finish_relay') addSource(otherGroup, myGroup, 'relay', related?.at, fp.at);
      else if (fp.actionType === 'receive_meal') addSource(otherGroup, myGroup, 'meal', related?.at, fp.at);
      else if (fp.actionType === 'open_pack') addSource(otherGroup, myGroup, 'pack', related?.at, fp.at);
      else if (fp.actionType === 'rescue_home') addSource(otherGroup, myGroup, 'rescue', related?.at, fp.at);
      else if (fp.actionType === 'fest_gift_opened') addSource(otherGroup, myGroup, 'gift', related?.at, fp.at);
      else if (fp.actionType === 'fest_stocking_claimed') addSource(otherGroup, myGroup, 'stocking', related?.at, fp.at);
      else if (fp.actionType === 'good_drink_claimed') addSource(otherGroup, myGroup, 'drink', related?.at, fp.at);
      else if (fp.actionType === 'catch_challenge_completed') addSource(otherGroup, myGroup, 'challenge', related?.at, fp.at);
    }
    const orderId = asString(fp.data.orderId);
    if (orderId && (fp.actionType === 'leave_meal' || fp.actionType === 'finish_relay')) {
      const orderGroup = orderPlacedGroup.get(orderId);
      addSource(orderGroup, myGroup, 'order', undefined, fp.at);
    }
  }

  // Source pairs: unique group pair, relay priority. Multiple source partners per group are allowed.
  const pairs: TimelinePair[] = [];
  const seenPairs = new Set<string>();
  const sourceUsed = new Set<string>();
  const sortedSources = [...sourceCandidates.entries()].sort((a, b) => {
    const pa = SOURCE_PRIORITY[a[1].sourceType];
    const pb = SOURCE_PRIORITY[b[1].sourceType];
    if (pa !== pb) return pa - pb;
    const da = Math.abs(a[1].atB - a[1].atA);
    const db = Math.abs(b[1].atB - b[1].atA);
    return da - db || a[0].localeCompare(b[0]);
  });
  for (const [key, cand] of sortedSources) {
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    sourceUsed.add(cand.a);
    sourceUsed.add(cand.b);
    pairs.push({
      id: `pair_src_${cand.sourceType}_${key}`,
      kind: 'source',
      sourceType: cand.sourceType,
      aGroup: cand.a,
      bGroup: cand.b,
      minutes: Math.round(Math.abs(cand.atB - cand.atA) / 60000),
    });
  }

  // Ambient arcs only involve groups not already part of a source relation.
  const ambientGroups = groups.filter((g) => !sourceUsed.has(g.groupId));
  const ambientCandidate: Array<{
    sourceType: 'morning_evening' | 'passing';
    a: string;
    b: string;
    minutes: number;
    key: string;
  }> = [];
  for (let i = 0; i < ambientGroups.length; i++) {
    for (let j = i + 1; j < ambientGroups.length; j++) {
      const ga = ambientGroups[i];
      const gb = ambientGroups[j];
      if (ga.seat === gb.seat) continue;
      const diff = Math.abs(ga.startAt - gb.startAt);
      const minutes = Math.round(diff / 60000);
      if (minutes > 60) continue;
      const la = getLocalTimeSnapshot(ga.seat, ga.startAt);
      const lb = getLocalTimeSnapshot(gb.seat, gb.startAt);
      const isMorning = (h: number) => h >= 6 && h < 10.5;
      const isEvening = (h: number) => h >= 19 && h <= 23.5;
      const morningEvening =
        (isMorning(la.decimalHour) && isEvening(lb.decimalHour)) ||
        (isEvening(la.decimalHour) && isMorning(lb.decimalHour));
      if (morningEvening) {
        ambientCandidate.push({ sourceType: 'morning_evening', a: ga.groupId, b: gb.groupId, minutes, key: pairKey(ga.groupId, gb.groupId) });
      } else if (minutes < 30) {
        ambientCandidate.push({ sourceType: 'passing', a: ga.groupId, b: gb.groupId, minutes, key: pairKey(ga.groupId, gb.groupId) });
      }
    }
  }
  ambientCandidate.sort((a, b) => {
    const pa = SOURCE_PRIORITY[a.sourceType];
    const pb = SOURCE_PRIORITY[b.sourceType];
    if (pa !== pb) return pa - pb;
    return a.minutes - b.minutes || a.key.localeCompare(b.key);
  });
  const ambientUsed = new Set<string>();
  for (const cand of ambientCandidate) {
    if (seenPairs.has(cand.key)) continue;
    if (ambientUsed.has(cand.a) || ambientUsed.has(cand.b)) continue;
    ambientUsed.add(cand.a);
    ambientUsed.add(cand.b);
    seenPairs.add(cand.key);
    pairs.push({
      id: `pair_amb_${cand.sourceType}_${cand.key}`,
      kind: cand.sourceType === 'morning_evening' ? 'morning_evening' : 'passing',
      sourceType: cand.sourceType,
      aGroup: cand.a,
      bGroup: cand.b,
      minutes: cand.minutes,
    });
  }

  pairs.sort((a, b) => a.minutes - b.minutes || a.id.localeCompare(b.id));
  return { nowMs, startMs, endMs, groups, pairs };
}

/** Latest partner stamp that is still visible on this seat's 48h cards. */
export function findLatestPartnerReplyGroupId(
  snapshot: RoomSnapshot,
  seat: PlayerId,
  nowMs: number
): string | null {
  const partner = getPartnerId(seat);
  const candidates = buildTimeline(snapshot, nowMs).groups
    .filter((group) => group.seat === seat && group.stamp?.stampedBy === partner)
    .sort((a, b) => (b.stamp?.updatedAt ?? 0) - (a.stamp?.updatedAt ?? 0));
  return candidates[0]?.groupId ?? null;
}

export interface SetTimelineStampResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  errorKey?: 'error.timelineCardMissing' | 'error.cannotSelfStamp' | 'error.timelineCardExpired';
}

/**
 * Partner-only quick stamp on a footprint card. May be changed freely. Deliberately does NOT
 * append a room event or footprint, so replying cannot create a new light point or farm stamps.
 */
export function setTimelineStamp(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  cardKey: string,
  stampId: StampId,
  actionId: string,
  nowMs: number
): SetTimelineStampResult {
  if (snapshot.processedActionIds.includes(actionId)) return { ok: true, snapshot };
  const cardEvents = snapshot.footprints.filter(
    (fp) => fp.groupId === cardKey && fp.at >= nowMs - TIMELINE_WINDOW_HOURS * 60 * 60 * 1000
  );
  if (cardEvents.length === 0) return { ok: false, snapshot, errorKey: 'error.timelineCardMissing' };
  const recipient = cardEvents[0].seat;
  if (recipient === actor) {
    return { ok: false, snapshot, errorKey: 'error.cannotSelfStamp' };
  }
  if (getPartnerId(recipient) !== actor) {
    return { ok: false, snapshot, errorKey: 'error.cannotSelfStamp' };
  }
  const existing = snapshot.timelineStamps.find((stamp) => stamp.cardKey === cardKey);
  if (existing) {
    existing.stampId = stampId;
    existing.stampedBy = actor;
    existing.updatedAt = nowMs;
  } else {
    snapshot.timelineStamps.push({
      cardKey,
      recipient,
      stampedBy: actor,
      stampId,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
  }
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { ok: true, snapshot };
}

export function seatColorLabel(seat: PlayerId): string {
  return PLAYERS[seat].shortLabel['zh-CN'] === '上海' ? 'SHA' : 'SCL';
}

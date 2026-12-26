import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS, getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS, STAMP_LIST } from '@/data/stamps';
import { SERIES_1_BY_ID } from '@/data/v2Series';
import { MUG_DRINKS } from '@/data/v22/goods';
import { FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import {
  buildTimeline,
  sortFootprintsForSummary,
  type TimelineGroup,
  type TimelinePair,
} from '@/game/v2/timeline';
import { formatDualTimeStamp } from '@/game/v2/format';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText, t } from '@/i18n';
import type {
  FestiveRecipeId,
  FootprintEvent,
  Locale,
  MugDrinkId,
  PlayerId,
  RoomSnapshot,
  StampId,
} from '@/types/game';

interface FootprintsTimelineProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onSetStamp: (cardKey: string, stampId: StampId) => Promise<unknown>;
  /** Deep-link target from the double-clock light band. */
  initialFocusCardKey?: string | null;
}

const TRACK_WIDTH = 1152; // 24px per hour across a UTC-continuous 48h span
const LANE_HEIGHT = 86;
const DOT_TOP = 34;
const CLUSTER_DISTANCE_PX = 22;

function timeToX(at: number, startMs: number, endMs: number): number {
  return ((at - startMs) / (endMs - startMs)) * TRACK_WIDTH;
}

function actionLabel(
  event: FootprintEvent,
  snapshot: RoomSnapshot,
  locale: Locale
): string {
  const data = event.data;
  const dishId = typeof data.recipeId === 'string' ? data.recipeId : null;
  const dish = dishId && RECIPES[dishId as keyof typeof RECIPES] ? pickText(RECIPES[dishId as keyof typeof RECIPES].name, locale) : '';
  const petId = typeof data.petId === 'string' ? data.petId : null;
  const pet = petId ? getPetDisplayName(petId as never, snapshot, locale) : '';
  const stampId = typeof data.stampId === 'string' ? data.stampId : null;
  const stamp = stampId && STAMPS[stampId as StampId] ? pickText(STAMPS[stampId as StampId].name, locale) : '';
  const cardId = typeof data.cardId === 'string' ? data.cardId : null;
  const card = cardId && SERIES_1_BY_ID[cardId as keyof typeof SERIES_1_BY_ID]
    ? pickText(SERIES_1_BY_ID[cardId as keyof typeof SERIES_1_BY_ID].name, locale)
    : '';
  const drinkId = typeof data.drinkId === 'string' ? data.drinkId : null;
  const drink = drinkId && MUG_DRINKS[drinkId as MugDrinkId]
    ? pickText(MUG_DRINKS[drinkId as MugDrinkId].name, locale)
    : '';
  const festDish = dishId && FESTIVE_RECIPES[dishId as FestiveRecipeId]
    ? pickText(FESTIVE_RECIPES[dishId as FestiveRecipeId].name, locale)
    : '';
  switch (event.actionType) {
    case 'collect_basket':
      return t(locale, 'tl.action.collect_basket');
    case 'help_collect_basket':
      return t(locale, 'tl.action.help_collect_basket');
    case 'cook_meal':
      return t(locale, 'tl.action.cook_meal', { dish });
    case 'leave_meal':
      return t(locale, 'tl.action.leave_meal', { dish });
    case 'receive_meal':
      return t(locale, 'tl.action.receive_meal', { dish });
    case 'start_relay':
      return t(locale, 'tl.action.start_relay', { dish });
    case 'finish_relay':
      return t(locale, 'tl.action.finish_relay', { dish });
    case 'feed_pet':
      return t(locale, 'tl.action.feed_pet', { pet });
    case 'write_note':
      return t(locale, 'tl.action.write_note');
    case 'send_stamp':
      return t(locale, 'tl.action.send_stamp', { stamp });
    case 'clean_dust':
      return t(locale, 'tl.action.clean_dust');
    case 'water_herbs':
      return t(locale, 'tl.action.water_herbs');
    case 'harvest_herbs':
      return t(locale, 'tl.action.harvest_herbs');
    case 'rescue_home':
      return t(locale, 'tl.action.rescue_home');
    case 'open_pack':
      return t(locale, 'tl.action.open_pack', { card });
    case 'gift_pack':
      return t(locale, 'tl.action.gift_pack');
    case 'order_placed':
      return t(locale, 'tl.action.order_placed');
    case 'order_withdrawn':
      return t(locale, 'tl.action.order_withdrawn');
    case 'order_fulfilled':
      return t(locale, 'tl.action.order_fulfilled');
    case 'exchange_stamp':
      return t(locale, 'tl.action.exchange_stamp');
    case 'pet_renamed':
      return t(locale, 'tl.action.pet_renamed');
    case 'pet_arrived':
      return t(locale, 'tl.action.pet_arrived', { pet });
    case 'visitor_interacted':
      return t(locale, 'tl.action.visitor_interacted', { pet });
    case 'good_moon_note':
      return t(locale, 'tl.action.good_moon_note');
    case 'good_drink_sent':
      return t(locale, 'tl.action.good_drink_sent', { drink });
    case 'good_drink_claimed':
      return t(locale, 'tl.action.good_drink_claimed', { drink });
    case 'good_snow_sent':
      return t(locale, 'tl.action.good_snow_sent');
    case 'good_petals_sent':
      return t(locale, 'tl.action.good_petals_sent');
    case 'good_cookie_baked':
      return t(locale, 'tl.action.good_cookie_baked');
    case 'fest_season_started':
      return t(locale, 'tl.action.fest_season_started');
    case 'fest_tree_lit':
      return t(locale, 'tl.action.fest_tree_lit');
    case 'fest_gift_sent':
      // Unopened secret gift zero-leak: never read giftType or note!
      return t(locale, 'tl.action.fest_gift_sent');
    case 'fest_gift_opened':
      return t(locale, 'tl.action.fest_gift_opened');
    case 'fest_stocking_sent':
      return t(locale, 'tl.action.fest_stocking_sent');
    case 'fest_stocking_claimed':
      return t(locale, 'tl.action.fest_stocking_claimed');
    case 'fest_dish_cooked':
      return t(locale, 'tl.action.fest_dish_cooked', { dish: festDish });
    case 'fest_dinner_prepared':
      return t(locale, 'tl.action.fest_dinner_prepared');
    case 'fest_dinner_enjoyed':
      return t(locale, 'tl.action.fest_dinner_enjoyed');
    case 'catch_challenge_sent':
      return t(locale, 'tl.action.catch_challenge_sent');
    case 'catch_challenge_completed':
      return t(locale, 'tl.action.catch_challenge_completed');
    default:
      return t(locale, 'tl.action.fallback');
  }
}

function groupTitle(group: TimelineGroup, locale: Locale): string {
  const d = formatDualTimeStamp(group.startAt);
  const date = locale === 'es-CL' ? `${d.shaTime} · ${d.shaDate}` : `${d.shaTime} · ${d.shaDate}`;
  return date;
}

function tickLabels(seat: PlayerId, startMs: number, endMs: number): Array<{ left: number; label: string; hour: number }> {
  const result: Array<{ left: number; label: string; hour: number }> = [];
  const timeZone = PLAYERS[seat].timezone;
  const first = Math.ceil(startMs / (30 * 60000)) * 30 * 60000;
  for (let ms = first; ms <= endMs; ms += 30 * 60000) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
    if (Number(map.minute) !== 0 || Number(map.second) !== 0) continue;
    const hour = Number(map.hour);
    const left = ((ms - startMs) / (endMs - startMs)) * TRACK_WIDTH;
    if (left < 0 || left > TRACK_WIDTH) continue;
    result.push({ left, label: `${String(hour).padStart(2, '0')}:00`, hour });
  }
  return result;
}

function backgroundSegments(seat: PlayerId, startMs: number, endMs: number) {
  const segments: Array<{ left: number; width: number; color: string }> = [];
  const step = 60 * 60 * 1000;
  const first = Math.floor(startMs / step) * step;
  for (let ms = first; ms < endMs; ms += step) {
    const segStart = Math.max(ms, startMs);
    const segEnd = Math.min(ms + step, endMs);
    if (segEnd <= segStart) continue;
    const local = getLocalTimeSnapshot(seat, (segStart + segEnd) / 2);
    const color =
      local.nightBlend >= 0.65
        ? 'rgba(119, 132, 188, 0.14)'
        : local.nightBlend <= 0.25
          ? local.isDaylight
            ? 'rgba(255, 238, 190, 0.22)'
            : 'rgba(255, 223, 170, 0.20)'
          : 'rgba(238, 160, 126, 0.17)';
    segments.push({
      left: ((segStart - startMs) / (endMs - startMs)) * TRACK_WIDTH,
      width: ((segEnd - segStart) / (endMs - startMs)) * TRACK_WIDTH,
      color,
    });
  }
  return segments;
}

function pairLabel(pair: TimelinePair, locale: Locale): string {
  switch (pair.sourceType) {
    case 'relay':
      return t(locale, 'timeline.pair.relay');
    case 'meal':
      return t(locale, 'timeline.pair.meal');
    case 'pack':
      return t(locale, 'timeline.pair.pack');
    case 'order':
      return t(locale, 'timeline.pair.order');
    case 'rescue':
      return t(locale, 'timeline.pair.rescue');
    case 'gift':
      return t(locale, 'timeline.pair.gift');
    case 'stocking':
      return t(locale, 'timeline.pair.stocking');
    case 'drink':
      return t(locale, 'timeline.pair.drink');
    case 'challenge':
      return t(locale, 'timeline.pair.challenge');
    case 'morning_evening':
      return t(locale, 'timeline.pair.morning');
    case 'passing':
      return t(locale, 'timeline.pair.passing', { min: pair.minutes });
    default:
      return '';
  }
}

export const FootprintsTimeline: React.FC<FootprintsTimelineProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  onSetStamp,
  initialFocusCardKey = null,
}) => {
  const [viewerSeat, setViewerSeat] = useState<PlayerId>(seat);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [stampOpenFor, setStampOpenFor] = useState<string | null>(null);
  const [clusterOpen, setClusterOpen] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => setViewerSeat(seat), [seat]);
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollLeft = element.scrollWidth;
  }, [viewerSeat]);

  const timeline = useMemo(() => buildTimeline(snapshot, nowMs), [snapshot, nowMs]);
  const partnerSeat = getPartnerId(viewerSeat);
  const paused = snapshot.members[seat].shareFootprints === false;

  useEffect(() => {
    if (!initialFocusCardKey) return;
    if (!timeline.groups.some((group) => group.groupId === initialFocusCardKey)) return;
    setSelectedGroup(initialFocusCardKey);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      cardRefs.current[initialFocusCardKey]?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [initialFocusCardKey, timeline.groups]);

  const pairByGroup = useMemo(() => {
    const map = new Map<string, TimelinePair[]>();
    for (const pair of timeline.pairs) {
      for (const key of [pair.aGroup, pair.bGroup]) {
        const list = map.get(key) ?? [];
        list.push(pair);
        map.set(key, list);
      }
    }
    return map;
  }, [timeline.pairs]);

  const tickSets = useMemo(
    () => ({
      cn: tickLabels('cn', timeline.startMs, timeline.endMs),
      cl: tickLabels('cl', timeline.startMs, timeline.endMs),
    }),
    [timeline.startMs, timeline.endMs]
  );

  const backgrounds = useMemo(
    () => ({
      cn: backgroundSegments('cn', timeline.startMs, timeline.endMs),
      cl: backgroundSegments('cl', timeline.startMs, timeline.endMs),
    }),
    [timeline.startMs, timeline.endMs]
  );

  const laneY = (groupSeat: PlayerId) => (groupSeat === viewerSeat ? DOT_TOP : LANE_HEIGHT + DOT_TOP);
  const xFor = (at: number) => timeToX(at, timeline.startMs, timeline.endMs);

  const dotClusters = useMemo(() => {
    const result: Array<{ key: string; seat: PlayerId; x: number; groups: TimelineGroup[] }> = [];
    for (const lane of ['cn', 'cl'] as PlayerId[]) {
      const laneGroups = timeline.groups
        .filter((group) => group.seat === lane)
        .sort((a, b) => a.startAt - b.startAt || a.groupId.localeCompare(b.groupId));
      const runs: TimelineGroup[][] = [];
      for (const group of laneGroups) {
        const x = timeToX(group.startAt, timeline.startMs, timeline.endMs);
        const last = runs[runs.length - 1];
        if (last) {
          const lastX = timeToX(last[last.length - 1].startAt, timeline.startMs, timeline.endMs);
          if (x - lastX <= CLUSTER_DISTANCE_PX) {
            last.push(group);
            continue;
          }
        }
        runs.push([group]);
      }
      for (const groups of runs) {
        const xs = groups.map((group) => timeToX(group.startAt, timeline.startMs, timeline.endMs));
        result.push({
          key: `cluster-${lane}-${groups[0].groupId}`,
          seat: lane,
          x: xs.reduce((sum, x) => sum + x, 0) / xs.length,
          groups,
        });
      }
    }
    return result;
  }, [timeline.groups, timeline.startMs, timeline.endMs]);

  const openCluster = dotClusters.find((cluster) => cluster.key === clusterOpen) ?? null;

  const handleStamp = async (cardKey: string, stampId: StampId) => {
    const res = (await onSetStamp(cardKey, stampId)) as { ok?: boolean };
    if (res?.ok) {
      setNotice(t(locale, 'timeline.stampSaved'));
      setStampOpenFor(null);
      window.setTimeout(() => setNotice(''), 3200);
    }
  };

  const scrollToNow = () => {
    const element = scrollRef.current;
    if (!element) return;
    const behavior =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    element.scrollTo({ left: element.scrollWidth, behavior });
  };

  const selectGroup = (groupId: string) => {
    setSelectedGroup(groupId);
    const card = cardRefs.current[groupId];
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const renderTrack = (playerId: PlayerId, label: string) => {
    const ticks = tickSets[playerId];
    const segments = backgrounds[playerId];
    return (
      <div className="timeline-track" style={{ height: LANE_HEIGHT }}>
        {segments.map((seg, idx) => (
          <span
            key={idx}
            className="timeline-segment"
            style={{ left: seg.left, width: seg.width, background: seg.color }}
          />
        ))}
        {ticks.map((tick, idx) => (
          <span key={`${tick.left}-${idx}`} className="timeline-tick" style={{ left: tick.left }}>
            {tick.hour % 2 === 0 && <em>{tick.label}</em>}
          </span>
        ))}
        <div className="timeline-lane-label">{label}</div>
      </div>
    );
  };

  return (
    <div className="timeline-panel">
      <div className="timeline-head">
        <div>
          <div className="timeline-title">{t(locale, 'timeline.title')}</div>
          <div className="timeline-sub">{t(locale, 'timeline.subtitle')}</div>
        </div>
        <div className="timeline-actions">
          <button
            type="button"
            className="story-btn soft tiny"
            onClick={() => setViewerSeat(viewerSeat === seat ? getPartnerId(seat) : seat)}
          >
            {t(locale, 'timeline.swap')}
          </button>
          <button type="button" className="story-btn soft tiny" onClick={scrollToNow}>
            {t(locale, 'timeline.now')}
          </button>
        </div>
      </div>

      <div className="timeline-submeta">
        {t(locale, 'timeline.swapHint', {
          me: pickText(PLAYERS[viewerSeat].shortLabel, locale),
          partner: pickText(PLAYERS[partnerSeat].shortLabel, locale),
        })}
      </div>

      {paused && <div className="story-card timeline-warning">{t(locale, 'timeline.paused')}</div>}
      {notice && <div className="story-card timeline-notice">{notice}</div>}

      <div className="timeline-legend">
        <span className="legend-source">{t(locale, 'timeline.legend.source')}</span>
        <span className="legend-morning">{t(locale, 'timeline.legend.morning')}</span>
        <span className="legend-passing">{t(locale, 'timeline.legend.passing')}</span>
      </div>

      <div
        ref={scrollRef}
        className="timeline-scroll"
        tabIndex={0}
        role="region"
        aria-label={t(locale, 'timeline.title')}
      >
        <div className="timeline-content" style={{ width: TRACK_WIDTH }}>
          {renderTrack(viewerSeat, t(locale, 'timeline.lane.self', { city: pickText(PLAYERS[viewerSeat].shortLabel, locale) }))}
          {renderTrack(partnerSeat, t(locale, 'timeline.lane.partner', { city: pickText(PLAYERS[partnerSeat].shortLabel, locale) }))}

          <svg
            className="timeline-pairs"
            width={TRACK_WIDTH}
            height={LANE_HEIGHT * 2}
            viewBox={`0 0 ${TRACK_WIDTH} ${LANE_HEIGHT * 2}`}
            aria-hidden="true"
          >
            <defs>
              <marker id="arrow-source" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 1 L 7 4 L 0 7 z" fill="#9A7458" />
              </marker>
            </defs>
            {timeline.pairs.map((pair) => {
              const ga = timeline.groups.find((g) => g.groupId === pair.aGroup);
              const gb = timeline.groups.find((g) => g.groupId === pair.bGroup);
              if (!ga || !gb) return null;
              const x1 = xFor(ga.startAt);
              const x2 = xFor(gb.startAt);
              const y1 = laneY(ga.seat);
              const y2 = laneY(gb.seat);
              const middleY = (y1 + y2) / 2 - 14;
              const rawLabelX = (x1 + x2) / 2;
              const labelX = Math.min(TRACK_WIDTH - 68, Math.max(68, rawLabelX));
              const labelAnchor = rawLabelX < 68 ? 'start' : rawLabelX > TRACK_WIDTH - 68 ? 'end' : 'middle';
              const stroke =
                pair.kind === 'source'
                  ? '#9A7458'
                  : pair.sourceType === 'morning_evening'
                    ? '#B58EB8'
                    : '#D7A24A';
              return (
                <g key={pair.id}>
                  <path
                    d={`M ${x1} ${y1} C ${x1} ${middleY}, ${x2} ${middleY}, ${x2} ${y2}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={pair.kind === 'source' ? 1.2 : 1.9}
                    strokeDasharray={pair.kind === 'source' ? '4 4' : undefined}
                    markerEnd={pair.kind === 'source' ? 'url(#arrow-source)' : undefined}
                    opacity={pair.kind === 'source' ? 0.78 : 0.86}
                  />
                  <text
                    x={labelX}
                    y={Math.max(16, (y1 + y2) / 2 - 8)}
                    textAnchor={labelAnchor}
                    className="timeline-pair-label"
                  >
                    {pairLabel(pair, locale)}
                  </text>
                </g>
              );
            })}
          </svg>

          {dotClusters.map((cluster) => {
            const y = laneY(cluster.seat);
            if (cluster.groups.length === 1) {
              const group = cluster.groups[0];
              const isSelected = selectedGroup === group.groupId;
              return (
                <button
                  key={cluster.key}
                  type="button"
                  data-group-id={group.groupId}
                  data-timeline-x={cluster.x.toFixed(2)}
                  aria-label={groupTitle(group, locale)}
                  title={groupTitle(group, locale)}
                  className={`timeline-dot ${cluster.seat} ${group.stamp ? 'stamped' : ''} ${isSelected ? 'selected' : ''}`}
                  style={{ left: cluster.x - 9, top: y - 9 }}
                  onClick={() => selectGroup(group.groupId)}
                />
              );
            }
            const isOpen = clusterOpen === cluster.key;
            const selectedInside = cluster.groups.some((group) => group.groupId === selectedGroup);
            const stampedInside = cluster.groups.some((group) => group.stamp);
            return (
              <button
                key={cluster.key}
                type="button"
                data-cluster-key={cluster.key}
                data-group-ids={cluster.groups.map((group) => group.groupId).join(',')}
                aria-label={t(locale, 'timeline.clusterLabel', { count: cluster.groups.length })}
                aria-expanded={isOpen}
                title={t(locale, 'timeline.clusterLabel', { count: cluster.groups.length })}
                className={`timeline-dot timeline-cluster ${cluster.seat} ${stampedInside ? 'stamped' : ''} ${selectedInside ? 'selected' : ''} ${isOpen ? 'open' : ''}`}
                style={{ left: cluster.x - 13, top: y - 13 }}
                onClick={() => setClusterOpen(isOpen ? null : cluster.key)}
              >
                {cluster.groups.length}
              </button>
            );
          })}
        </div>
      </div>

      {openCluster && (
        <div className="timeline-cluster-panel">
          <div className="timeline-cluster-title">
            {t(locale, 'timeline.clusterTitle', { count: openCluster.groups.length })}
          </div>
          {openCluster.groups.map((group) => {
            const d = formatDualTimeStamp(group.startAt);
            const primary = sortFootprintsForSummary(group.events)[0];
            return (
              <button
                key={group.groupId}
                type="button"
                data-group-id={group.groupId}
                className={`timeline-cluster-item ${selectedGroup === group.groupId ? 'selected' : ''}`}
                onClick={() => {
                  selectGroup(group.groupId);
                  setClusterOpen(null);
                }}
              >
                <span className="timeline-cluster-time">
                  SHA {d.shaTime} · SCL {d.sclTime}
                </span>
                <span className="timeline-cluster-action">
                  {actionLabel(primary, snapshot, locale)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {timeline.groups.length === 0 ? (
        <div className="story-card timeline-empty">{t(locale, 'timeline.empty')}</div>
      ) : (
        <div className="timeline-cards">
          {[...timeline.groups].reverse().map((group) => {
            const stamp = group.stamp;
            const isMyCard = group.seat === seat;
            const pairList = pairByGroup.get(group.groupId) ?? [];
            const date = formatDualTimeStamp(group.startAt);
            const summaryEvents = sortFootprintsForSummary(group.events);
            const isExpanded = Boolean(expandedGroups[group.groupId]);
            const shown = isExpanded ? summaryEvents : summaryEvents.slice(0, 2);
            const hiddenCount = Math.max(0, summaryEvents.length - 2);
            return (
              <div
                key={group.groupId}
                data-group-id={group.groupId}
                ref={(el) => {
                  cardRefs.current[group.groupId] = el;
                }}
                className={`timeline-card ${group.seat} ${stamp ? 'stamped' : ''} ${selectedGroup === group.groupId ? 'selected' : ''}`}
                onClick={() => setSelectedGroup(group.groupId)}
              >
                <div className="timeline-card-head">
                  <span className={`timeline-seat-chip ${group.seat}`}>
                    {pickText(PLAYERS[group.seat].shortLabel, locale)}
                  </span>
                  <span className="timeline-card-time">
                    SHA {date.shaDate} {date.shaTime}
                  </span>
                  <span className="timeline-card-time">
                    SCL {date.sclDate} {date.sclTime}
                  </span>
                </div>
                <div className="timeline-card-actions">
                  {shown.map((ev) => (
                    <span key={ev.id}>{actionLabel(ev, snapshot, locale)}</span>
                  ))}
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      className="timeline-expand-btn"
                      aria-expanded={isExpanded}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [group.groupId]: !prev[group.groupId],
                        }));
                      }}
                    >
                      {isExpanded
                        ? t(locale, 'timeline.showFewer')
                        : t(locale, 'timeline.moreActions', { count: hiddenCount })}
                    </button>
                  )}
                </div>
                {pairList.length > 0 && (
                  <div className="timeline-pair-chips">
                    {pairList.map((pair) => (
                      <span key={pair.id}>{pairLabel(pair, locale)}</span>
                    ))}
                  </div>
                )}
                <div className="timeline-card-foot">
                  {stamp ? (
                    <span className="timeline-stamp">
                      <img src={getAssetUrl(stamp.stampId)} alt={pickText(STAMPS[stamp.stampId].name, locale)} />
                      <span>{t(locale, 'timeline.stampedByPartner')} · {pickText(STAMPS[stamp.stampId].name, locale)}</span>
                    </span>
                  ) : isMyCard ? (
                    <span className="timeline-self-hint">{t(locale, 'timeline.stampSelfHint')}</span>
                  ) : null}
                  {!isMyCard && (
                    <button
                      type="button"
                      className="story-btn soft tiny"
                      onClick={(e) => {
                        e.stopPropagation();
                        setStampOpenFor(stampOpenFor === group.groupId ? null : group.groupId);
                      }}
                    >
                      {stamp ? t(locale, 'timeline.changeStamp') : t(locale, 'timeline.reply')}
                    </button>
                  )}
                </div>
                {stampOpenFor === group.groupId && !isMyCard && (
                  <div className="timeline-stamp-picker" onClick={(e) => e.stopPropagation()}>
                    {STAMP_LIST.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        title={pickText(st.name, locale)}
                        onClick={() => void handleStamp(group.groupId, st.id)}
                      >
                        <img src={getAssetUrl(st.id)} alt={pickText(st.name, locale)} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="timeline-privacy-note">{t(locale, 'timeline.privateNote')}</div>
    </div>
  );
};

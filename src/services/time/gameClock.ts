import SunCalc from 'suncalc';
import { GAME_BALANCE, PLAYERS, getPartnerId } from '@/data/config';
import type { Hemisphere, PlayerId, Season, SkyKey } from '@/types/game';

export interface TimeOverrideState {
  enabled: boolean;
  paused: boolean;
  /** Fixed epoch when paused, or anchor epoch when running with offset */
  simulatedMs: number | null;
  /** Offset in ms from real Date.now() when not paused */
  offsetMs: number;
  forceSunsetGlow: boolean;
  forceSeasonPair: 'natural' | 'cn_winter_cl_summer' | 'cn_summer_cl_winter' | 'spring_autumn';
}

export interface LocalTimeSnapshot {
  playerId: PlayerId;
  timezone: string;
  epochMs: number;
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  /** YYYY-MM-DD in player's IANA timezone */
  localDate: string;
  /** Continuous hour 0..24 */
  decimalHour: number;
  /** UTC offset in minutes (e.g. +480 for Shanghai, -180 or -240 for Santiago) */
  utcOffsetMinutes: number;
  season: Season;
  /** True astronomical sunrise & sunset from SunCalc */
  sunriseMs: number;
  sunsetMs: number;
  /** 0 = full daylight, 1 = full night (smooth twilight transition) */
  nightBlend: number;
  isDaylight: boolean;
  isLateNight: boolean; // 22:00 - 05:00 local
  /** Sky texture key for this side (before global sunset convergence override) */
  baseSkyKey: SkyKey;
}

export interface WorldTimeSnapshot {
  epochMs: number;
  utcIso: string;
  viewerId: PlayerId;
  partnerId: PlayerId;
  cn: LocalTimeSnapshot;
  cl: LocalTimeSnapshot;
  viewer: LocalTimeSnapshot;
  partner: LocalTimeSnapshot;
  /** Exact current hour difference (e.g. 11 or 12, dynamically tracking Chile DST!) */
  hourDifference: number;
  /** Partner calendar relation relative to viewer: -1 yesterday, 0 same day, +1 tomorrow */
  partnerDayDelta: -1 | 0 | 1;
  /** Artistic sunset convergence intensity (0..1) when CN sunrise x CL sunset or CN sunset x CL sunrise */
  sunsetConvergence: number;
  sunsetConvergenceKind: 'none' | 'cn_sunrise_cl_sunset' | 'cn_sunset_cl_sunrise';
  isSunsetConvergence: boolean;
  /** Final sky keys rendered in Big Window (viewer) and Arched Antipode Window (partner) */
  bigWindowSky: SkyKey;
  smallWindowSky: SkyKey;
  /** Room ambient lighting blend (follows viewer's local day/night, 0=day, 1=night) */
  roomNightBlend: number;
}

const DEFAULT_OVERRIDE: TimeOverrideState = {
  enabled: false,
  paused: false,
  simulatedMs: null,
  offsetMs: 0,
  forceSunsetGlow: false,
  forceSeasonPair: 'natural',
};

let currentOverride: TimeOverrideState = { ...DEFAULT_OVERRIDE };

export function getTimeOverride(): TimeOverrideState {
  return { ...currentOverride };
}

export function setTimeOverride(patch: Partial<TimeOverrideState>): TimeOverrideState {
  if (!import.meta.env.DEV && !import.meta.env.VITEST) {
    return { ...DEFAULT_OVERRIDE };
  }
  currentOverride = { ...currentOverride, ...patch };
  return { ...currentOverride };
}

export function resetTimeOverride(): TimeOverrideState {
  currentOverride = { ...DEFAULT_OVERRIDE };
  return { ...currentOverride };
}

/** Unified clock entry point — never scatter raw Date.now() across gameplay logic! */
export function getNowMs(explicitEpochMs?: number): number {
  if (typeof explicitEpochMs === 'number') {
    return explicitEpochMs;
  }
  if ((import.meta.env.DEV || import.meta.env.VITEST) && currentOverride.enabled) {
    if (currentOverride.paused && currentOverride.simulatedMs !== null) {
      return currentOverride.simulatedMs;
    }
    return Date.now() + currentOverride.offsetMs;
  }
  return Date.now();
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function getZonedParts(epochMs: number, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  localDate: string;
  utcOffsetMinutes: number;
} {
  const date = new Date(epochMs);
  const parts = getPartsFormatter(timeZone).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const localDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // Exact UTC offset in minutes by comparing zoned wall clock interpreted as UTC against actual UTC epoch
  const asUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const utcOffsetMinutes = Math.round((asUtcMs - Math.floor(epochMs / 1000) * 1000) / 60000);

  return { year, month, day, hour, minute, second, localDate, utcOffsetMinutes };
}

export function getSeasonForMonth(month: number, hemisphere: Hemisphere): Season {
  // Meteorological seasons: Northern hemisphere vs Southern hemisphere exact opposite
  if (hemisphere === 'north') {
    if (month === 12 || month === 1 || month === 2) return 'winter';
    if (month >= 3 && month <= 5) return 'spring';
    if (month >= 6 && month <= 8) return 'summer';
    return 'autumn';
  }
  // Southern hemisphere (Chile)
  if (month === 12 || month === 1 || month === 2) return 'summer';
  if (month >= 3 && month <= 5) return 'autumn';
  if (month >= 6 && month <= 8) return 'winter';
  return 'spring';
}

function resolveSeasonWithOverride(playerId: PlayerId, naturalSeason: Season): Season {
  if (!(import.meta.env.DEV || import.meta.env.VITEST) || !currentOverride.enabled) {
    return naturalSeason;
  }
  switch (currentOverride.forceSeasonPair) {
    case 'cn_winter_cl_summer':
      return playerId === 'cn' ? 'winter' : 'summer';
    case 'cn_summer_cl_winter':
      return playerId === 'cn' ? 'summer' : 'winter';
    case 'spring_autumn':
      return playerId === 'cn' ? 'spring' : 'autumn';
    default:
      return naturalSeason;
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Compute SunCalc sunrise & sunset strictly for the player's LOCAL calendar date
 * (anchoring SunCalc at local solar noon of that calendar day avoids UTC date-wrap bugs!).
 */
export function getLocalSunTimes(
  year: number,
  month: number,
  day: number,
  utcOffsetMinutes: number,
  lat: number,
  lng: number
): { sunriseMs: number; sunsetMs: number } {
  const localNoonUtcMs = Date.UTC(year, month - 1, day, 12, 0, 0) - utcOffsetMinutes * 60000;
  const times = SunCalc.getTimes(new Date(localNoonUtcMs), lat, lng);
  const sunriseMs = times.sunrise.getTime();
  const sunsetMs = times.sunset.getTime();
  return { sunriseMs, sunsetMs };
}

export function getLocalTimeSnapshot(playerId: PlayerId, epochMs: number): LocalTimeSnapshot {
  const cfg = PLAYERS[playerId];
  const z = getZonedParts(epochMs, cfg.timezone);
  const decimalHour = z.hour + z.minute / 60 + z.second / 3600;
  const naturalSeason = getSeasonForMonth(z.month, cfg.hemisphere);
  const season = resolveSeasonWithOverride(playerId, naturalSeason);

  const { sunriseMs, sunsetMs } = getLocalSunTimes(
    z.year,
    z.month,
    z.day,
    z.utcOffsetMinutes,
    cfg.lat,
    cfg.lng
  );

  // Smooth twilight blend around real astronomical sunrise & sunset (+/- 35 min)
  const twilightHalfMs = 35 * 60 * 1000;
  let nightBlend: number;
  if (epochMs <= sunriseMs - twilightHalfMs || epochMs >= sunsetMs + twilightHalfMs) {
    nightBlend = 1;
  } else if (epochMs >= sunriseMs + twilightHalfMs && epochMs <= sunsetMs - twilightHalfMs) {
    nightBlend = 0;
  } else if (epochMs < sunriseMs + twilightHalfMs) {
    nightBlend = 1 - smoothstep(sunriseMs - twilightHalfMs, sunriseMs + twilightHalfMs, epochMs);
  } else {
    nightBlend = smoothstep(sunsetMs - twilightHalfMs, sunsetMs + twilightHalfMs, epochMs);
  }

  const isDaylight = nightBlend < 0.5;
  const isLateNight = z.hour >= 22 || z.hour < 5;

  // Choose base sky texture from day/night + season + twilight
  let baseSkyKey: SkyKey;
  if (nightBlend >= 0.65) {
    baseSkyKey = 'sky_starry_night';
  } else if (nightBlend > 0.25) {
    baseSkyKey = 'sky_sunset_glow';
  } else if (season === 'summer') {
    baseSkyKey = 'sky_summer_day';
  } else if (season === 'winter') {
    baseSkyKey = 'sky_winter_day';
  } else {
    baseSkyKey = 'sky_mild_day';
  }

  return {
    playerId,
    timezone: cfg.timezone,
    epochMs,
    year: z.year,
    month: z.month,
    day: z.day,
    hour: z.hour,
    minute: z.minute,
    second: z.second,
    localDate: z.localDate,
    decimalHour,
    utcOffsetMinutes: z.utcOffsetMinutes,
    season,
    sunriseMs,
    sunsetMs,
    nightBlend,
    isDaylight,
    isLateNight,
    baseSkyKey,
  };
}

/**
 * Artistic Sunset Convergence calculation:
 * Because Shanghai & Santiago sunrise/sunset do not overlap strictly every single day of the year,
 * we compute the real astronomical midpoint of the two daily antipode twilight pairings:
 *   1) CN sunrise x CL sunset
 *   2) CN sunset  x CL sunrise
 * and create a gentle artistic glow window (~1.5-2h total) centered on the midpoint
 * while preserving exact real astronomical sunrise/sunset separately in LocalTimeSnapshot.
 */
function computeSunsetConvergence(
  epochMs: number,
  cn: LocalTimeSnapshot,
  cl: LocalTimeSnapshot
): { intensity: number; kind: 'none' | 'cn_sunrise_cl_sunset' | 'cn_sunset_cl_sunrise' } {
  if ((import.meta.env.DEV || import.meta.env.VITEST) && currentOverride.enabled && currentOverride.forceSunsetGlow) {
    return { intensity: 0.92, kind: 'cn_sunset_cl_sunrise' };
  }

  // Evaluate candidate pairings across adjacent days (-1, 0, +1) so midnight crossings never break continuity
  const dayMs = 24 * 60 * 60 * 1000;
  const halfWinMs = GAME_BALANCE.sunsetConvergenceHalfWindowMin * 60 * 1000;

  let bestIntensity = 0;
  let bestKind: 'none' | 'cn_sunrise_cl_sunset' | 'cn_sunset_cl_sunrise' = 'none';

  const checkPair = (
    tA: number,
    tB: number,
    kind: 'cn_sunrise_cl_sunset' | 'cn_sunset_cl_sunrise'
  ) => {
    for (const shift of [-dayMs, 0, dayMs]) {
      const a = tA;
      const b = tB + shift;
      // Only pair events within 4.5 hours of each other (true antipode dawn/dusk pairing)
      if (Math.abs(a - b) > 4.5 * 60 * 60 * 1000) continue;
      const mid = (a + b) / 2;
      const dist = Math.abs(epochMs - mid);
      if (dist < halfWinMs) {
        const val = 1 - smoothstep(halfWinMs * 0.25, halfWinMs, dist);
        if (val > bestIntensity) {
          bestIntensity = val;
          bestKind = kind;
        }
      }
    }
  };

  checkPair(cn.sunriseMs, cl.sunsetMs, 'cn_sunrise_cl_sunset');
  checkPair(cn.sunsetMs, cl.sunriseMs, 'cn_sunset_cl_sunrise');

  return { intensity: bestIntensity, kind: bestIntensity > 0.08 ? bestKind : 'none' };
}

function compareDateStrings(a: string, b: string): -1 | 0 | 1 {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

export function getWorldTimeSnapshot(viewerId: PlayerId, explicitEpochMs?: number): WorldTimeSnapshot {
  const epochMs = getNowMs(explicitEpochMs);
  const cn = getLocalTimeSnapshot('cn', epochMs);
  const cl = getLocalTimeSnapshot('cl', epochMs);
  const partnerId = getPartnerId(viewerId);
  const viewer = viewerId === 'cn' ? cn : cl;
  const partner = partnerId === 'cn' ? cn : cl;

  const hourDifference = Math.abs(cn.utcOffsetMinutes - cl.utcOffsetMinutes) / 60;
  const partnerDayDelta = compareDateStrings(partner.localDate, viewer.localDate);

  const conv = computeSunsetConvergence(epochMs, cn, cl);
  const isSunsetConvergence = conv.intensity >= 0.25;

  const bigWindowSky: SkyKey = isSunsetConvergence ? 'sky_sunset_glow' : viewer.baseSkyKey;
  const smallWindowSky: SkyKey = isSunsetConvergence ? 'sky_sunset_glow' : partner.baseSkyKey;

  // Room interior night blend follows viewer's local day/night; during sunset convergence soften slightly toward warm dusk
  const roomNightBlend = isSunsetConvergence
    ? viewer.nightBlend * 0.65 + 0.2 * conv.intensity
    : viewer.nightBlend;

  return {
    epochMs,
    utcIso: new Date(epochMs).toISOString(),
    viewerId,
    partnerId,
    cn,
    cl,
    viewer,
    partner,
    hourDifference,
    partnerDayDelta,
    sunsetConvergence: conv.intensity,
    sunsetConvergenceKind: conv.kind,
    isSunsetConvergence,
    bigWindowSky,
    smallWindowSky,
    roomNightBlend,
  };
}

/**
 * Returns the morning basket "business day" YYYY-MM-DD for a player.
 * Before 06:00 local time, the active basket day is still the previous local calendar date.
 */
export function getBasketLocalDate(playerId: PlayerId, epochMs: number): string {
  const cfg = PLAYERS[playerId];
  const z = getZonedParts(epochMs, cfg.timezone);
  if (z.hour >= GAME_BALANCE.basketRefreshLocalHour) {
    return z.localDate;
  }
  // Subtract 7 hours to safely land on previous calendar date even across DST transitions
  const prev = getZonedParts(epochMs - 7 * 60 * 60 * 1000, cfg.timezone);
  return prev.localDate;
}

/**
 * Generate the last N eligible basket local dates up to epochMs (for multi-day offline catchup capped at maxStored).
 */
export function getRecentBasketDates(
  playerId: PlayerId,
  epochMs: number,
  sinceEpochMs: number,
  maxCount: number = GAME_BALANCE.basketMaxStoredPerPlayer
): string[] {
  const dates: string[] = [];
  const seen = new Set<string>();
  const startDay = getBasketLocalDate(playerId, sinceEpochMs);
  // Step backwards in 24h increments up to maxCount + 2 days
  for (let i = 0; i < maxCount + 2; i++) {
    const t = epochMs - i * 24 * 60 * 60 * 1000;
    const d = getBasketLocalDate(playerId, t);
    if (d < startDay) break;
    if (!seen.has(d)) {
      seen.add(d);
      dates.push(d);
    }
    if (dates.length >= maxCount) break;
  }
  return dates.reverse();
}

export function formatClockTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatTimeInZone(epochMs: number, timeZone: string): string {
  const z = getZonedParts(epochMs, timeZone);
  return formatClockTime(z.hour, z.minute);
}

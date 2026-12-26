import { PLAYERS } from '@/data/config';
import { getZonedParts } from '@/services/time/gameClock';
import type { Locale, PlayerId } from '@/types/game';

export interface DualTimeStamp {
  epochMs: number;
  shaDate: string;
  shaTime: string;
  sclDate: string;
  sclTime: string;
}

export function formatDualTimeStamp(epochMs: number): DualTimeStamp {
  const sha = getZonedParts(epochMs, PLAYERS.cn.timezone);
  const scl = getZonedParts(epochMs, PLAYERS.cl.timezone);
  const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return {
    epochMs,
    shaDate: sha.localDate,
    shaTime: hhmm(sha.hour, sha.minute),
    sclDate: scl.localDate,
    sclTime: hhmm(scl.hour, scl.minute),
  };
}

export function formatLocalDateShort(epochMs: number, playerId: PlayerId): string {
  const z = getZonedParts(epochMs, PLAYERS[playerId].timezone);
  return `${z.year}-${String(z.month).padStart(2, '0')}-${String(z.day).padStart(2, '0')}`;
}

export function formatLocalTimeShort(epochMs: number, playerId: PlayerId): string {
  const z = getZonedParts(epochMs, PLAYERS[playerId].timezone);
  return `${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;
}

export function formatStampLine(epochMs: number, locale: Locale): string {
  const d = formatDualTimeStamp(epochMs);
  void locale;
  return `SHA ${d.shaDate} ${d.shaTime} · SCL ${d.sclDate} ${d.sclTime}`;
}

/** Splits text into user-perceived grapheme clusters (safe for CN, ES accents, newlines & emoji). */
export function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

export function countGraphemes(text: string): number {
  return splitGraphemes(text).length;
}

export function sliceGraphemes(raw: string, max: number, preserveNewlines = false): string {
  const normalized = preserveNewlines
    ? raw.replace(/\r\n?/g, '\n').trim()
    : raw.trim();
  return splitGraphemes(normalized).slice(0, max).join('');
}


import type { BilingualText, PlayerConfig, PlayerId, SpaceId } from '@/types/game';

export const APP_CONFIG = {
  names: {
    'zh-CN': '我们的小家',
    'es-CL': 'Nuestro Hogar',
  } as BilingualText,
  tagline: {
    'zh-CN': '上海 ↔ 圣地亚哥 · 跨时差双人手绘小屋',
    'es-CL': 'Shanghái ↔ Santiago · Nuestro hogar a través del huso horario',
  } as BilingualText,
  schemaVersion: 1,
  designWidth: 1344,
  designHeight: 756,
} as const;

export const PLAYERS: Record<PlayerId, PlayerConfig> = {
  cn: {
    id: 'cn',
    defaultLocale: 'zh-CN',
    timezone: 'Asia/Shanghai',
    hemisphere: 'north',
    city: {
      'zh-CN': '中国 · 上海',
      'es-CL': 'Shanghái, China',
    },
    shortLabel: {
      'zh-CN': '上海',
      'es-CL': 'Shanghái',
    },
    lat: 31.2304,
    lng: 121.4737,
  },
  cl: {
    id: 'cl',
    defaultLocale: 'es-CL',
    timezone: 'America/Santiago',
    hemisphere: 'south',
    city: {
      'zh-CN': '智利 · 圣地亚哥',
      'es-CL': 'Santiago, Chile',
    },
    shortLabel: {
      'zh-CN': '圣地亚哥',
      'es-CL': 'Santiago',
    },
    lat: -33.4489,
    lng: -70.6693,
  },
};

export function getPartnerId(playerId: PlayerId): PlayerId {
  return playerId === 'cn' ? 'cl' : 'cn';
}

export interface SpaceDefinition {
  id: SpaceId;
  unlocked: boolean;
  name: BilingualText;
  comingSoonSign?: BilingualText;
  comingSoonHint?: BilingualText;
}

export const SPACES: Record<SpaceId, SpaceDefinition> = {
  floor1: {
    id: 'floor1',
    unlocked: true,
    name: { 'zh-CN': '1F 客厅与小厨房', 'es-CL': '1er piso · Living y cocina' },
  },
  floor2: {
    id: 'floor2',
    unlocked: false,
    name: { 'zh-CN': '2F 卧室与猫爬架阁楼', 'es-CL': '2do piso · Dormitorio y altillo' },
    comingSoonSign: { 'zh-CN': '2F 施工中', 'es-CL': 'Segundo piso en construcción' },
    comingSoonHint: {
      'zh-CN': '二楼的猫爬架和阳光卧室还在慢慢搭木头，敬请期待呀。',
      'es-CL': 'Todavía estamos armando las maderas del segundo piso y el rascador. ¡Muy pronto!',
    },
  },
  backyard: {
    id: 'backyard',
    unlocked: false,
    name: { 'zh-CN': '后院小菜园', 'es-CL': 'El patio y la huerta' },
    comingSoonSign: { 'zh-CN': '后院整理中', 'es-CL': 'Estamos preparando el patio' },
    comingSoonHint: {
      'zh-CN': '后院的泥土刚松好，很快就能种香草、让大狗们出来撒欢啦。',
      'es-CL': 'Estamos preparando la tierra del patio para plantar hierbas y que corran los perritos.',
    },
  },
  treehouse: {
    id: 'treehouse',
    unlocked: false,
    name: { 'zh-CN': '树屋秘密基地', 'es-CL': 'Casa del árbol' },
  },
  floor3: {
    id: 'floor3',
    unlocked: false,
    name: { 'zh-CN': '3F 书房与手工间', 'es-CL': '3er piso · Estudio' },
  },
  rooftop: {
    id: 'rooftop',
    unlocked: false,
    name: { 'zh-CN': '天台观星露台', 'es-CL': 'Terraza de estrellas' },
  },
};

export const GAME_BALANCE = {
  // Morning baskets
  basketRefreshLocalHour: 6,
  basketMaxStoredPerPlayer: 3,
  basketItemsPerDelivery: 3,

  // Relay slow cooker
  relayDurationMs: 4 * 60 * 60 * 1000, // 4 hours default (configurable)

  // Sunset convergence artistic window (minutes around twilight pair)
  sunsetConvergenceHalfWindowMin: 60,

  // Gentle care thresholds (hours since last effective care by EITHER player)
  careMildMessHours: 24,
  careAwayHours: 48,
  careMaxEscalationHours: 72,
  herbHarvestCycleHours: 8,

  // Pet bond & progression (calm ~2-3 week full progression, anti-spam)
  petMaxBond: 100,
  petPatBondGain: 2,
  petDailyPatBondCap: 3, // max 3 bond-granting pats/day/player/pet (visual patting is always unlimited!)
  petFeedBaseBond: 8,
  petFeedFavoriteBonus: 6,
  petFeedDailyCap: 2,
  petTurnTakingBonus: 6, // extra bond when alternating CN <-> CL care!
  petGiftDropChance: 0.34,
  petGiftPityThreshold: 4, // guaranteed rare gift after 4 feeds without a gift

  // Notes & stamps
  noteMaxLength: 80,

  // Rare both-online easter egg
  bothOnlineWindowMs: 3 * 60 * 1000,
  bothOnlineToastCooldownMs: 15 * 60 * 1000,

  // Milestones
  fullMonthDays: 30,
} as const;

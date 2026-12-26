import type { BilingualText, PlayerConfig, PlayerId, SpaceId } from '@/types/game';

export const APP_CONFIG = {
  names: {
    'zh-CN': '晨暮小家',
    'es-CL': 'Casa Mañana',
  } as BilingualText,
  tagline: {
    'zh-CN': '上海 ↔ 圣地亚哥 · 跨时差双人手绘小屋',
    'es-CL': 'Shanghái ↔ Santiago · Nuestro hogar a través del huso horario',
  } as BilingualText,
  schemaVersion: 4,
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

  // Pet bond & progression (V2.2.1 Plan B warm slow-care economy)
  petMaxBond: 100,
  petPatBondGain: 1,
  petDailyPatBondCap: 2, // max 2 effective pats/day/seat/pet (local 06:00; visual feedback unlimited!)
  petFeedBaseBond: 2,
  petFeedFavoriteBonus: 2,
  petFeedDailyCap: 1, // max 1 effective feed/day/seat/pet (local 06:00)
  petTurnTakingBonus: 1, // extra bond when alternating effective feeder CN <-> CL
  petFamilyDailyBondCap: 8, // shared family daily cap per pet (Shanghai 06:00)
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

/**
 * V2.2.1 Plan B "温馨慢养" centralized pacing rules.
 * All durations run strictly against GameClock UTC timestamps (never calendar-midnight counts).
 */
export const PET_PACING_CONFIG = {
  tiers: [
    {
      minAdopted: 1,
      maxAdopted: 1,
      minIntervalMs: 48 * 60 * 60 * 1000,
      minBondPetsCount: 1,
      minBondThreshold: 20,
      maxTier: 1 as const,
    },
    {
      minAdopted: 2,
      maxAdopted: 4,
      minIntervalMs: 96 * 60 * 60 * 1000,
      minBondPetsCount: 1,
      minBondThreshold: 20,
      maxTier: 1 as const,
    },
    {
      minAdopted: 5,
      maxAdopted: 8,
      minIntervalMs: 168 * 60 * 60 * 1000,
      minBondPetsCount: 3,
      minBondThreshold: 20,
      maxTier: 2 as const,
    },
    {
      minAdopted: 9,
      maxAdopted: 11,
      minIntervalMs: 240 * 60 * 60 * 1000,
      minBondPetsCount: 5,
      minBondThreshold: 60,
      maxTier: 3 as const,
    },
  ],
  starterBond: 15,
  newAdoptedBond: 0,
  maxBond: 100,
  // Visitor state machine timings (overlaps cooldown tail -> earliest arrival Days 1,3,7,11,15,22,29,36,43,53,63,73)
  traceLeadBeforeReadyMs: 36 * 60 * 60 * 1000,
  traceToVisitDelayMs: 24 * 60 * 60 * 1000,
  soloWelcomeDelayMs: 24 * 60 * 60 * 1000,
  // Bond economy
  patBondGain: 1,
  patDailyEffectiveCapPerSeat: 2,
  feedBaseBondGain: 2,
  feedFavoriteBonus: 2,
  feedAlternatingBonus: 1,
  feedDailyEffectiveCapPerSeat: 1,
  familyDailyBondCapPerPet: 8,
  // Cumulative thresholds for the 11 non-starter pets
  thresholds: {
    c03Baskets: 3,
    c02HotDishes: 5,
    c01DailyCnDistinct: 3,
    g02TargetDishes: 3, // d02, d07, d08 total
    c04FusionDistinct: 3, // >=1 containing ing_cl_salmon or ing_cl_avocado
    c05LateNightsDistinct: 3, // 22:00 <= local hour < 05:00 attributed to night-start date
    g03OrdersFulfilled: 5,
    g04LeftMealsClaimed: 5,
    c06NormalRelays: 5,
    g05NormalRelays: 8, // plus >=1 d17 & >=1 d19
    g06MutualHelps: 12,
    g06PetsAtBond60: 5,
  },
  milestoneDays: [7, 30, 100, 365] as const,
  growthBands: [
    { id: 'newcomer' as const, min: 0, max: 19, zh: '初来乍到', es: 'Recién llegado' },
    { id: 'familiar' as const, min: 20, max: 39, zh: '渐渐熟悉', es: 'Tomando confianza' },
    { id: 'fond' as const, min: 40, max: 59, zh: '喜欢这个家', es: 'Feliz en casa' },
    { id: 'close' as const, min: 60, max: 79, zh: '亲密伙伴', es: 'Compañero cercano' },
    { id: 'family' as const, min: 80, max: 99, zh: '家里的一分子', es: 'Parte de la familia' },
    { id: 'forever' as const, min: 100, max: 100, zh: '永远的家人', es: 'Familia para siempre' },
  ],
} as const;

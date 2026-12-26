import type { BilingualText, HomeGoodId, LegacyAccessoryId, SeriesCardId } from '@/types/game';

export type SeriesCardKind = 'home_good' | 'postcard' | 'decor';

export interface SeriesCardDefinition {
  id: SeriesCardId;
  kind: SeriesCardKind;
  /** Card illustration ID in V2.2 (`home_*`) or V2.1 (`card_s1_*`) asset manifests. */
  assetId: string;
  rarity: 'common' | 'sparkle';
  name: BilingualText;
  seriesLabel: BilingualText;
}

export const SERIES_1_ID = 'antipode-1' as const;

/** Exact 1:1 V2.1 accessory -> V2.2 home good replacement table (matches v22_assets.json). */
export const LEGACY_ACCESSORY_TO_GOOD: Record<LegacyAccessoryId, HomeGoodId> = {
  acc_straw_hat: 'home_moon_lamp',
  acc_sunglasses: 'home_mug_pair',
  acc_matcha_scarf: 'home_andes_globe',
  acc_red_bow: 'home_golden_plush',
  acc_chef_hat: 'home_cookie_jar',
  acc_star_beret: 'home_handheld',
};

/**
 * Series 1 (`antipode-1`): 16 cards total = 12 common + 4 foil (`sparkle`).
 * Fixed 4 foil cards: home_handheld, card_s1_decor_vinyl, card_s1_post_antipode_moon, card_s1_post_midnight_steam.
 * Fairy lights (`card_s1_decor_fairy_lights`) downgraded to common.
 */
export const SERIES_1_CARDS: SeriesCardDefinition[] = [
  {
    id: 'home_moon_lamp',
    kind: 'home_good',
    assetId: 'home_moon_lamp',
    rarity: 'common',
    name: { 'zh-CN': '月亮小夜灯', 'es-CL': 'Lámpara de luna' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'home_mug_pair',
    kind: 'home_good',
    assetId: 'home_mug_pair',
    rarity: 'common',
    name: { 'zh-CN': '双人马克杯', 'es-CL': 'Par de tazones' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'home_andes_globe',
    kind: 'home_good',
    assetId: 'home_andes_globe',
    rarity: 'common',
    name: { 'zh-CN': '安第斯雪景球', 'es-CL': 'Bola de nieve andina' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'home_golden_plush',
    kind: 'home_good',
    assetId: 'home_golden_plush',
    rarity: 'common',
    name: { 'zh-CN': '金毛毛绒玩偶', 'es-CL': 'Peluche golden' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'home_cookie_jar',
    kind: 'home_good',
    assetId: 'home_cookie_jar',
    rarity: 'common',
    name: { 'zh-CN': '共享曲奇罐', 'es-CL': 'Frasco de galletas' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'home_handheld',
    kind: 'home_good',
    assetId: 'home_handheld',
    rarity: 'sparkle',
    name: { 'zh-CN': '复古掌机', 'es-CL': 'Consola retro' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_bund_dawn',
    kind: 'postcard',
    assetId: 'card_s1_post_bund_dawn',
    rarity: 'common',
    name: { 'zh-CN': '上海晨雾', 'es-CL': 'Niebla matinal de Shanghái' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_andes_dusk',
    kind: 'postcard',
    assetId: 'card_s1_post_andes_dusk',
    rarity: 'common',
    name: { 'zh-CN': '安第斯晚霞', 'es-CL': 'Atardecer en los Andes' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_jacaranda',
    kind: 'postcard',
    assetId: 'card_s1_post_jacaranda',
    rarity: 'common',
    name: { 'zh-CN': '蓝花楹巷', 'es-CL': 'Callejón de jacarandás' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_osmanthus',
    kind: 'postcard',
    assetId: 'card_s1_post_osmanthus',
    rarity: 'common',
    name: { 'zh-CN': '上海甜桂花', 'es-CL': 'Dulce osmanto de Shanghái' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_antipode_moon',
    kind: 'postcard',
    assetId: 'card_s1_post_antipode_moon',
    rarity: 'sparkle',
    name: { 'zh-CN': '同一轮月亮', 'es-CL': 'La misma luna' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_post_midnight_steam',
    kind: 'postcard',
    assetId: 'card_s1_post_midnight_steam',
    rarity: 'sparkle',
    name: { 'zh-CN': '餐罩热气', 'es-CL': 'Vapor bajo la campana' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_decor_vinyl',
    kind: 'decor',
    assetId: 'card_s1_decor_vinyl',
    rarity: 'sparkle',
    name: { 'zh-CN': '黑胶唱机', 'es-CL': 'Tornamesa de vinilo' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_decor_fairy_lights',
    kind: 'decor',
    assetId: 'card_s1_decor_fairy_lights',
    rarity: 'common',
    name: { 'zh-CN': '星星灯串', 'es-CL': 'Luces de estrellas' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_decor_corkboard',
    kind: 'decor',
    assetId: 'card_s1_decor_corkboard',
    rarity: 'common',
    name: { 'zh-CN': '软木板', 'es-CL': 'Corcho de recuerdos' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
  {
    id: 'card_s1_decor_andes_rug',
    kind: 'decor',
    assetId: 'card_s1_decor_andes_rug',
    rarity: 'common',
    name: { 'zh-CN': '安第斯挂毯', 'es-CL': 'Tapiz andino' },
    seriesLabel: { 'zh-CN': '反季海风 · 第一弹', 'es-CL': 'Brisa Antípoda · Serie 1' },
  },
];

export const SERIES_1_BY_ID: Record<SeriesCardId, SeriesCardDefinition> = Object.fromEntries(
  SERIES_1_CARDS.map((card) => [card.id, card])
) as Record<SeriesCardId, SeriesCardDefinition>;

export const SERIES_1_HOME_GOOD_IDS: HomeGoodId[] = SERIES_1_CARDS.filter(
  (card) => card.kind === 'home_good'
).map((card) => card.id as HomeGoodId);

export const SERIES_1_FOIL_CARD_IDS: SeriesCardId[] = SERIES_1_CARDS.filter(
  (card) => card.rarity === 'sparkle'
).map((card) => card.id);

/** Deterministic initial welcome-prize assignment: two distinct home goods reserved for CN and CL. */
export const WELCOME_RESERVED_GOOD: Record<'cn' | 'cl', HomeGoodId> = {
  cn: 'home_moon_lamp',
  cl: 'home_mug_pair',
};

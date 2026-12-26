import type {
  BilingualText,
  MugDrinkId,
  PlaceableGoodId,
  RoomSlotId,
} from '@/types/game';

export interface HomeGoodDefinition {
  id: PlaceableGoodId;
  category: 'home_good' | 'decor';
  /** Base asset ID in V2.2 manifest (for home_good & room decor cutouts). */
  roomAssetId: string;
  /** Optional variant asset IDs in V2.2 manifest. */
  variantAssetIds?: Record<string, string>;
  cardAssetId: string;
  name: BilingualText;
  description: BilingualText;
  defaultSlotId: RoomSlotId;
  compatibleSlots: RoomSlotId[];
}

export interface RoomSlotDefinition {
  id: RoomSlotId;
  name: BilingualText;
  compatibleGoods: PlaceableGoodId[];
  /** Suggested layer hint for UI renderer (actual calibrated coordinates come from assets/UI). */
  zone: 'cabinet' | 'sofa' | 'table' | 'kitchen' | 'entry' | 'window' | 'wall';
}

export interface MugDrinkDefinition {
  id: MugDrinkId;
  visualState: 'hot' | 'cold';
  isFestive: boolean;
  festiveRecipeId?: 'x02' | 'x05';
  name: BilingualText;
}

export const PLACEABLE_GOOD_LIST: HomeGoodDefinition[] = [
  {
    id: 'home_moon_lamp',
    category: 'home_good',
    roomAssetId: 'home_moon_lamp',
    variantAssetIds: { off: 'home_moon_lamp', on: 'home_moon_lamp_on' },
    cardAssetId: 'home_moon_lamp',
    name: { 'zh-CN': '月亮小夜灯', 'es-CL': 'Lámpara de luna' },
    description: {
      'zh-CN': '点亮后给 TA 留一句晚安，另一端醒来能回早安或轻轻关灯。',
      'es-CL': 'Enciéndela con un buenas noches; al despertar te pueden responder.',
    },
    defaultSlotId: 'entry_console',
    compatibleSlots: ['entry_console', 'cabinet_top', 'sofa_side'],
  },
  {
    id: 'home_mug_pair',
    category: 'home_good',
    roomAssetId: 'home_mug_pair',
    variantAssetIds: {
      empty: 'home_mug_pair',
      hot: 'home_mug_pair_hot',
      cold: 'home_mug_pair_cold',
    },
    cardAssetId: 'home_mug_pair',
    name: { 'zh-CN': '双人马克杯', 'es-CL': 'Par de tazones' },
    description: {
      'zh-CN': '两边各有独立饮品位，常备热饮免费泡，也可以端出节日特饮。',
      'es-CL': 'Cada lado tiene su propio espacio para bebidas tibias o heladas.',
    },
    defaultSlotId: 'table_side',
    compatibleSlots: ['table_side', 'kitchen_counter', 'cabinet_top'],
  },
  {
    id: 'home_andes_globe',
    category: 'home_good',
    roomAssetId: 'home_andes_globe',
    variantAssetIds: { still: 'home_andes_globe', snow: 'home_andes_globe_snow' },
    cardAssetId: 'home_andes_globe',
    name: { 'zh-CN': '安第斯雪景球', 'es-CL': 'Bola de nieve andina' },
    description: {
      'zh-CN': '轻轻一摇，把雪山的小雪寄到正在过夏天的圣地亚哥。',
      'es-CL': 'Sacúdela para enviar un poco de nieve hasta el otro hemisferio.',
    },
    defaultSlotId: 'cabinet_top',
    compatibleSlots: ['cabinet_top', 'sofa_side', 'table_side', 'entry_console'],
  },
  {
    id: 'home_golden_plush',
    category: 'home_good',
    roomAssetId: 'home_golden_plush',
    cardAssetId: 'home_golden_plush',
    name: { 'zh-CN': '金毛毛绒玩偶', 'es-CL': 'Peluche golden' },
    description: {
      'zh-CN': '抱一抱软乎乎的玩偶，会把屋里的猫狗朋友悄悄引过来陪伴。',
      'es-CL': 'Abrázalo para llamar cerca a las mascotas que ya viven en casa.',
    },
    defaultSlotId: 'sofa_side',
    compatibleSlots: ['sofa_side', 'entry_console', 'cabinet_top'],
  },
  {
    id: 'home_cookie_jar',
    category: 'home_good',
    roomAssetId: 'home_cookie_jar',
    variantAssetIds: { full: 'home_cookie_jar', empty: 'home_cookie_jar_empty' },
    cardAssetId: 'home_cookie_jar',
    name: { 'zh-CN': '共享曲奇罐', 'es-CL': 'Frasco de galletas' },
    description: {
      'zh-CN': '用 2 份可收集食材烤 4 块不会变质的曲奇（最多 12 块），随时来拿 1 块。',
      'es-CL': 'Hornea 4 galletas con 2 ingredientes (máximo 12) para compartir.',
    },
    defaultSlotId: 'kitchen_counter',
    compatibleSlots: ['kitchen_counter', 'table_side', 'cabinet_top'],
  },
  {
    id: 'home_handheld',
    category: 'home_good',
    roomAssetId: 'home_handheld',
    variantAssetIds: { off: 'home_handheld', on: 'home_handheld_on' },
    cardAssetId: 'home_handheld',
    name: { 'zh-CN': '复古掌机', 'es-CL': 'Consola retro' },
    description: {
      'zh-CN': '点开就能玩《圣诞接礼物》，还可以把同种子关卡留给 TA 挑战。',
      'es-CL': 'Ábrela para jugar Atrapa los regalos y dejar desafíos.',
    },
    defaultSlotId: 'sofa_side',
    compatibleSlots: ['sofa_side', 'entry_console', 'cabinet_top'],
  },
  {
    id: 'card_s1_decor_vinyl',
    category: 'decor',
    roomAssetId: 'decor_vinyl_room',
    cardAssetId: 'card_s1_decor_vinyl',
    name: { 'zh-CN': '黑胶唱机', 'es-CL': 'Tornamesa de vinilo' },
    description: {
      'zh-CN': '转盘轻轻转，可自己调风声与细雨白噪音，默认静音。',
      'es-CL': 'Gira el disco con sonido local de viento y lluvia (silenciado por defecto).',
    },
    defaultSlotId: 'cabinet_top',
    compatibleSlots: ['cabinet_top', 'kitchen_counter', 'entry_console'],
  },
  {
    id: 'card_s1_decor_fairy_lights',
    category: 'decor',
    roomAssetId: 'decor_lights_room',
    cardAssetId: 'card_s1_decor_fairy_lights',
    name: { 'zh-CN': '星星灯串', 'es-CL': 'Luces de estrellas' },
    description: {
      'zh-CN': '挂在窗上沿的一弧柔光星星灯，点一下开关。',
      'es-CL': 'Una guirnalda suave sobre la ventana con interruptor.',
    },
    defaultSlotId: 'window_upper',
    compatibleSlots: ['window_upper'],
  },
  {
    id: 'card_s1_decor_corkboard',
    category: 'decor',
    roomAssetId: 'decor_board_room',
    cardAssetId: 'card_s1_decor_corkboard',
    name: { 'zh-CN': '软木板', 'es-CL': 'Corcho de recuerdos' },
    description: {
      'zh-CN': '把已收集的明信片钉上去，随时重看背面的 20 字小短评。',
      'es-CL': 'Fija tus postales conseguidas y vuelve a leer sus notas.',
    },
    defaultSlotId: 'wall_left',
    compatibleSlots: ['wall_left', 'wall_right'],
  },
  {
    id: 'card_s1_decor_andes_rug',
    category: 'decor',
    roomAssetId: 'decor_tapestry_room',
    cardAssetId: 'card_s1_decor_andes_rug',
    name: { 'zh-CN': '安第斯挂毯', 'es-CL': 'Tapiz andino' },
    description: {
      'zh-CN': '织满安第斯几何纹样的壁挂小毯子。',
      'es-CL': 'Un tapiz tejido con motivos andinos para la pared.',
    },
    defaultSlotId: 'wall_right',
    compatibleSlots: ['wall_right', 'wall_left'],
  },
];

export const PLACEABLE_GOODS: Record<PlaceableGoodId, HomeGoodDefinition> = Object.fromEntries(
  PLACEABLE_GOOD_LIST.map((g) => [g.id, g])
) as Record<PlaceableGoodId, HomeGoodDefinition>;

export const PLACEABLE_GOOD_IDS: PlaceableGoodId[] = PLACEABLE_GOOD_LIST.map((g) => g.id);

export const ROOM_SLOT_LIST: RoomSlotDefinition[] = [
  {
    id: 'cabinet_top',
    zone: 'cabinet',
    name: { 'zh-CN': '展示柜顶', 'es-CL': 'Encima de la vitrina' },
    compatibleGoods: [
      'home_moon_lamp',
      'home_mug_pair',
      'home_andes_globe',
      'home_golden_plush',
      'home_cookie_jar',
      'home_handheld',
      'card_s1_decor_vinyl',
    ],
  },
  {
    id: 'sofa_side',
    zone: 'sofa',
    name: { 'zh-CN': '沙发侧位', 'es-CL': 'Junto al sillón' },
    compatibleGoods: [
      'home_moon_lamp',
      'home_andes_globe',
      'home_golden_plush',
      'home_handheld',
    ],
  },
  {
    id: 'table_side',
    zone: 'table',
    name: { 'zh-CN': '餐桌小件位', 'es-CL': 'Rincón de la mesa' },
    compatibleGoods: ['home_mug_pair', 'home_cookie_jar', 'home_andes_globe'],
  },
  {
    id: 'kitchen_counter',
    zone: 'kitchen',
    name: { 'zh-CN': '厨房小件位', 'es-CL': 'Encimera de la cocina' },
    compatibleGoods: ['home_cookie_jar', 'home_mug_pair', 'card_s1_decor_vinyl'],
  },
  {
    id: 'entry_console',
    zone: 'entry',
    name: { 'zh-CN': '玄关灯位', 'es-CL': 'Repisa de entrada' },
    compatibleGoods: [
      'home_moon_lamp',
      'home_andes_globe',
      'home_golden_plush',
      'home_handheld',
      'card_s1_decor_vinyl',
    ],
  },
  {
    id: 'window_upper',
    zone: 'window',
    name: { 'zh-CN': '窗上沿', 'es-CL': 'Sobre la ventana' },
    compatibleGoods: ['card_s1_decor_fairy_lights'],
  },
  {
    id: 'wall_left',
    zone: 'wall',
    name: { 'zh-CN': '墙面左侧', 'es-CL': 'Pared izquierda' },
    compatibleGoods: ['card_s1_decor_corkboard', 'card_s1_decor_andes_rug'],
  },
  {
    id: 'wall_right',
    zone: 'wall',
    name: { 'zh-CN': '墙面右侧', 'es-CL': 'Pared derecha' },
    compatibleGoods: ['card_s1_decor_andes_rug', 'card_s1_decor_corkboard'],
  },
];

export const ROOM_SLOTS: Record<RoomSlotId, RoomSlotDefinition> = Object.fromEntries(
  ROOM_SLOT_LIST.map((s) => [s.id, s])
) as Record<RoomSlotId, RoomSlotDefinition>;

export const ROOM_SLOT_IDS: RoomSlotId[] = ROOM_SLOT_LIST.map((s) => s.id);

export const MUG_DRINK_LIST: MugDrinkDefinition[] = [
  {
    id: 'hot_milk',
    visualState: 'hot',
    isFestive: false,
    name: { 'zh-CN': '热牛奶', 'es-CL': 'Leche tibia' },
  },
  {
    id: 'hot_cocoa',
    visualState: 'hot',
    isFestive: false,
    festiveRecipeId: 'x02',
    name: { 'zh-CN': '热巧克力', 'es-CL': 'Chocolate caliente' },
  },
  {
    id: 'coffee',
    visualState: 'hot',
    isFestive: false,
    name: { 'zh-CN': '手冲咖啡', 'es-CL': 'Café recién hecho' },
  },
  {
    id: 'matcha_latte',
    visualState: 'hot',
    isFestive: false,
    name: { 'zh-CN': '抹茶拿铁', 'es-CL': 'Matcha latte' },
  },
  {
    id: 'iced_berry_tea',
    visualState: 'cold',
    isFestive: false,
    festiveRecipeId: 'x05',
    name: { 'zh-CN': '冰莓果茶', 'es-CL': 'Té helado de berries' },
  },
];

export const MUG_DRINKS: Record<MugDrinkId, MugDrinkDefinition> = Object.fromEntries(
  MUG_DRINK_LIST.map((d) => [d.id, d])
) as Record<MugDrinkId, MugDrinkDefinition>;

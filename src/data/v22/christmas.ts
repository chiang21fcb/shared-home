import type {
  BilingualText,
  ChristmasSeasonId,
  FestiveStampId,
  GiftWrapId,
  SecretGiftType,
  StockingSampleKind,
} from '@/types/game';

export const CHRISTMAS_SEASON_ID: ChristmasSeasonId = 'christmas_01';

export const CHRISTMAS_SEASON_TITLE: BilingualText = {
  'zh-CN': '你那边的夏天，我这里的雪',
  'es-CL': 'Tu verano, mi nieve',
};

export interface SecretGiftDefinition {
  id: SecretGiftType;
  assetId: string;
  name: BilingualText;
  description: BilingualText;
}

export const SECRET_GIFT_LIST: SecretGiftDefinition[] = [
  {
    id: 'gift_bear',
    assetId: 'gift_bear',
    name: { 'zh-CN': '圣诞小熊', 'es-CL': 'Osito navideño' },
    description: { 'zh-CN': '戴着红绿围巾的软软小熊。', 'es-CL': 'Un osito suave para abrazar a la distancia.' },
  },
  {
    id: 'gift_globe',
    assetId: 'gift_globe',
    name: { 'zh-CN': '圣诞雪景球', 'es-CL': 'Esfera de nieve' },
    description: { 'zh-CN': '摇一下就能下起温柔的小雪。', 'es-CL': 'Guarda una pequeña nevada para el verano.' },
  },
  {
    id: 'gift_mug',
    assetId: 'gift_mug',
    name: { 'zh-CN': '圣诞马克杯', 'es-CL': 'Tazón navideño' },
    description: { 'zh-CN': '捧在手心刚刚好的热可可杯。', 'es-CL': 'El tazón perfecto para el chocolate caliente.' },
  },
  {
    id: 'gift_musicbox',
    assetId: 'gift_musicbox',
    name: { 'zh-CN': '八音盒', 'es-CL': 'Cajita musical' },
    description: { 'zh-CN': '打开盖子，好像听见远方的叮当声。', 'es-CL': 'Al abrirla suena una melodía tranquila.' },
  },
  {
    id: 'gift_house',
    assetId: 'gift_house',
    name: { 'zh-CN': '姜饼小屋', 'es-CL': 'Casita de jengibre' },
    description: { 'zh-CN': '糖霜屋顶亮着小黄灯的甜蜜小屋。', 'es-CL': 'Una casita dulce con techo nevado de glaseado.' },
  },
  {
    id: 'gift_starlight',
    assetId: 'gift_starlight',
    name: { 'zh-CN': '双星小灯', 'es-CL': 'Lamparita de estrellas' },
    description: { 'zh-CN': '上海一颗，圣地亚哥一颗，同时亮起来。', 'es-CL': 'Dos estrellitas que brillan desde ambos hemisferios.' },
  },
];

export const SECRET_GIFTS: Record<SecretGiftType, SecretGiftDefinition> = Object.fromEntries(
  SECRET_GIFT_LIST.map((g) => [g.id, g])
) as Record<SecretGiftType, SecretGiftDefinition>;

export interface GiftWrapDefinition {
  id: GiftWrapId;
  assetId: string;
  name: BilingualText;
}

export const GIFT_WRAP_LIST: GiftWrapDefinition[] = [
  { id: 'wrap_ruby', assetId: 'wrap_ruby', name: { 'zh-CN': '红金礼盒', 'es-CL': 'Papel rubí' } },
  { id: 'wrap_ice', assetId: 'wrap_ice', name: { 'zh-CN': '冰蓝礼盒', 'es-CL': 'Papel cielo' } },
  { id: 'wrap_mint', assetId: 'wrap_mint', name: { 'zh-CN': '薄荷礼盒', 'es-CL': 'Papel menta' } },
  { id: 'wrap_cookie', assetId: 'wrap_cookie', name: { 'zh-CN': '姜饼礼盒', 'es-CL': 'Papel galleta' } },
];

export const GIFT_WRAPS: Record<GiftWrapId, GiftWrapDefinition> = Object.fromEntries(
  GIFT_WRAP_LIST.map((w) => [w.id, w])
) as Record<GiftWrapId, GiftWrapDefinition>;

export interface FestiveStampDefinition {
  id: FestiveStampId;
  assetId: string;
  name: BilingualText;
}

export const FESTIVE_STAMP_LIST: FestiveStampDefinition[] = [
  { id: 'fest_stamp_pine', assetId: 'fest_stamp_pine', name: { 'zh-CN': '小圣诞树', 'es-CL': 'Pinito' } },
  { id: 'fest_stamp_cheers', assetId: 'fest_stamp_cheers', name: { 'zh-CN': '双杯碰杯', 'es-CL': 'Brindis' } },
  { id: 'fest_stamp_spark', assetId: 'fest_stamp_spark', name: { 'zh-CN': '双星', 'es-CL': 'Estrellas' } },
  { id: 'fest_stamp_sock', assetId: 'fest_stamp_sock', name: { 'zh-CN': '小圣诞袜', 'es-CL': 'Botita' } },
];

export const FESTIVE_STAMPS: Record<FestiveStampId, FestiveStampDefinition> = Object.fromEntries(
  FESTIVE_STAMP_LIST.map((s) => [s.id, s])
) as Record<FestiveStampId, FestiveStampDefinition>;

export interface StockingSampleDefinition {
  id: StockingSampleKind;
  name: BilingualText;
}

export const STOCKING_SAMPLE_LIST: StockingSampleDefinition[] = [
  { id: 'candy', name: { 'zh-CN': '拐杖糖样品', 'es-CL': 'Bastoncito de dulce' } },
  { id: 'cookie', name: { 'zh-CN': '迷你姜饼', 'es-CL': 'Mini galleta' } },
  { id: 'cocoa', name: { 'zh-CN': '热可可小包', 'es-CL': 'Sobrecito de cacao' } },
  { id: 'sticker', name: { 'zh-CN': '圣诞贴纸', 'es-CL': 'Sticker navideño' } },
  { id: 'note', name: { 'zh-CN': '悄悄话纸条', 'es-CL': 'Notita' } },
  { id: 'star_ornament', name: { 'zh-CN': '亮片小星星', 'es-CL': 'Estrellita brillante' } },
];

export const PET_EGG_MESSAGES: Array<{ petId: string; message: BilingualText }> = [
  {
    petId: 'g01',
    message: {
      'zh-CN': '小金叼来一根松枝，晃着尾巴塞进了袜口。',
      'es-CL': 'El golden dejó una ramita de pino moviendo la cola.',
    },
  },
  {
    petId: 'c02',
    message: {
      'zh-CN': '大橘偷偷踩扁了一只彩纸盒，又滚回袜子里。',
      'es-CL': 'El gatito naranja escondió una cintita brillante en la bota.',
    },
  },
  {
    petId: 'g05',
    message: {
      'zh-CN': '萨摩耶留了一团像雪球一样的软毛和小星星纸屑。',
      'es-CL': 'El samoyedo dejó papelitos como copos de nieve.',
    },
  },
  {
    petId: 'c05',
    message: {
      'zh-CN': '黑猫趁夜深放进一枚发光的小书签，脚步声都没留下。',
      'es-CL': 'El gato negro deslizó un marcapáginas estrellado sin hacer ruido.',
    },
  },
];

export const SANTA_EVE_MESSAGES: Record<'cn' | 'cl', BilingualText> = {
  cn: {
    'zh-CN': '圣诞老人路过上海冬夜的窗台，悄悄放下了一袋暖呼呼的星星与松香。',
    'es-CL': 'Papá Noel pasó por la ventana fría de Shanghái y dejó aroma a pino y estrellitas.',
  },
  cl: {
    'zh-CN': '圣诞老人踩着圣地亚哥的夏日星光走过，留下了冰凉的蓝花楹花瓣与晚安。',
    'es-CL': 'Viejito Pascuero pasó bajo el cielo tibio de Santiago y dejó pétalos de jacarandá.',
  },
};

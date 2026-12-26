import type { BilingualText, FestiveRecipeId, MugDrinkId } from '@/types/game';

export interface FestiveRecipeDefinition {
  id: FestiveRecipeId;
  code: string;
  assetId: string;
  name: BilingualText;
  description: BilingualText;
  kind: 'snack' | 'hot_drink' | 'cold_drink' | 'dessert' | 'feast';
  materialCost: number;
  canServeInMug: MugDrinkId | null;
  isDualDinner: boolean;
}

export const FESTIVE_RECIPE_LIST: FestiveRecipeDefinition[] = [
  {
    id: 'x01',
    code: 'X01',
    assetId: 'x01_ginger',
    name: { 'zh-CN': '圣诞姜饼人', 'es-CL': 'Hombrecito de jengibre' },
    description: {
      'zh-CN': '肉桂与蜂蜜香气的脆脆小饼干，首次烤制会引来柯基偷看。',
      'es-CL': 'Galleta crocante de canela y miel; atrae al corgi curioso.',
    },
    kind: 'snack',
    materialCost: 1,
    canServeInMug: null,
    isDualDinner: false,
  },
  {
    id: 'x02',
    code: 'X02',
    assetId: 'x02_cocoa',
    name: { 'zh-CN': '棉花糖热巧克力', 'es-CL': 'Chocolate caliente con malvaviscos' },
    description: {
      'zh-CN': '飘着软云棉花糖的浓热可可，也可以直接倒进双人马克杯送给 TA。',
      'es-CL': 'Cacao espeso con malvaviscos; se puede servir en el par de tazones.',
    },
    kind: 'hot_drink',
    materialCost: 1,
    canServeInMug: 'hot_cocoa',
    isDualDinner: false,
  },
  {
    id: 'x03',
    code: 'X03',
    assetId: 'x03_cake',
    name: { 'zh-CN': '草莓圣诞小蛋糕', 'es-CL': 'Tortita navideña de frutilla' },
    description: {
      'zh-CN': '奶油蓬松、酸甜清新的双人份节日小蛋糕。',
      'es-CL': 'Bizcocho liviano con crema y frutillas frescas.',
    },
    kind: 'dessert',
    materialCost: 1,
    canServeInMug: null,
    isDualDinner: false,
  },
  {
    id: 'x04',
    code: 'X04',
    assetId: 'x04_pan',
    name: { 'zh-CN': '智利 Pan de Pascua', 'es-CL': 'Pan de Pascua' },
    description: {
      'zh-CN': '圣地亚哥圣诞节的香料果干蛋糕，每一口都暖洋洋。',
      'es-CL': 'Clásico pan de Pascua chileno con frutos secos y especias.',
    },
    kind: 'dessert',
    materialCost: 1,
    canServeInMug: null,
    isDualDinner: false,
  },
  {
    id: 'x05',
    code: 'X05',
    assetId: 'x05_berry',
    name: { 'zh-CN': '夏日莓果冰饮', 'es-CL': 'Bebida helada de berries' },
    description: {
      'zh-CN': '给南半球夏夜准备的冰爽莓果饮，可倒进双人马克杯，也能寄一场蓝花楹。',
      'es-CL': 'Refrescante bebida de berries para el verano; sirve en los tazones.',
    },
    kind: 'cold_drink',
    materialCost: 1,
    canServeInMug: 'iced_berry_tea',
    isDualDinner: false,
  },
  {
    id: 'x06',
    code: 'X06',
    assetId: 'x06_dinner',
    name: { 'zh-CN': '双半球圣诞大餐', 'es-CL': 'Cena navideña entre dos hemisferios' },
    description: {
      'zh-CN': '独立双人席位：一方准备主菜，另一方配甜点与饮料，错峰各享用一次。',
      'es-CL': 'Mesa compartida: una persona prepara el plato fuerte y la otra el postre y bebida.',
    },
    kind: 'feast',
    materialCost: 1,
    canServeInMug: null,
    isDualDinner: true,
  },
];

export const FESTIVE_RECIPES: Record<FestiveRecipeId, FestiveRecipeDefinition> = Object.fromEntries(
  FESTIVE_RECIPE_LIST.map((r) => [r.id, r])
) as Record<FestiveRecipeId, FestiveRecipeDefinition>;

export const FESTIVE_RECIPE_IDS: FestiveRecipeId[] = FESTIVE_RECIPE_LIST.map((r) => r.id);

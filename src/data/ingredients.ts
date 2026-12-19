import type { BilingualText, IngredientId } from '@/types/game';

export type IngredientSource = 'cn_basket' | 'cl_basket' | 'rare_herb' | 'rare_pet';

export interface IngredientDefinition {
  id: IngredientId;
  source: IngredientSource;
  name: BilingualText;
  originHint: BilingualText;
}

export interface PantryStaple {
  id: string;
  name: BilingualText;
}

/** Unlimited kitchen staples — auto-supplied in recipes, never depleted */
export const PANTRY_STAPLES: PantryStaple[] = [
  { id: 'rice', name: { 'zh-CN': '大米', 'es-CL': 'Arroz' } },
  { id: 'flour', name: { 'zh-CN': '面粉', 'es-CL': 'Harina' } },
  { id: 'egg', name: { 'zh-CN': '鸡蛋', 'es-CL': 'Huevo' } },
  { id: 'milk', name: { 'zh-CN': '牛奶', 'es-CL': 'Leche' } },
  { id: 'bread', name: { 'zh-CN': '吐司 / 面包', 'es-CL': 'Pan / Tostada' } },
  { id: 'seasoning', name: { 'zh-CN': '基础油盐糖', 'es-CL': 'Aceite, sal y azúcar' } },
];

export const INGREDIENTS: Record<IngredientId, IngredientDefinition> = {
  // China Morning Basket (6)
  ing_cn_veggie: {
    id: 'ing_cn_veggie',
    source: 'cn_basket',
    name: { 'zh-CN': '时令青菜', 'es-CL': 'Verdura verde fresca' },
    originHint: { 'zh-CN': '来自中国清晨补给篮', 'es-CL': 'Canasta matutina de China' },
  },
  ing_cn_tofu: {
    id: 'ing_cn_tofu',
    source: 'cn_basket',
    name: { 'zh-CN': '鲜嫩豆腐', 'es-CL': 'Tofu suave' },
    originHint: { 'zh-CN': '来自中国清晨补给篮', 'es-CL': 'Canasta matutina de China' },
  },
  ing_cn_shrimp: {
    id: 'ing_cn_shrimp',
    source: 'cn_basket',
    name: { 'zh-CN': '鲜活大虾', 'es-CL': 'Camarones frescos' },
    originHint: { 'zh-CN': '来自中国清晨补给篮', 'es-CL': 'Canasta matutina de China' },
  },
  ing_cn_pork: {
    id: 'ing_cn_pork',
    source: 'cn_basket',
    name: { 'zh-CN': '小排骨 / 肉馅', 'es-CL': 'Costillitas / Carne picada' },
    originHint: { 'zh-CN': '来自中国清晨补给篮', 'es-CL': 'Canasta matutina de China' },
  },
  ing_cn_redbean: {
    id: 'ing_cn_redbean',
    source: 'cn_basket',
    name: { 'zh-CN': '蜜红豆', 'es-CL': 'Poroto rojo dulce' },
    originHint: { 'zh-CN': '来自中国清晨补给篮', 'es-CL': 'Canasta matutina de China' },
  },
  ing_cn_matcha: {
    id: 'ing_cn_matcha',
    source: 'cn_basket',
    name: { 'zh-CN': '宇治抹茶粉', 'es-CL': 'Polvo de Matcha Uji' },
    originHint: { 'zh-CN': '来自中国清晨补给篮（专留给喜欢抹茶的 TA）', 'es-CL': 'Canasta matutina de China (favorito de matcha)' },
  },

  // Chile Morning Basket (6)
  ing_cl_avocado: {
    id: 'ing_cl_avocado',
    source: 'cl_basket',
    name: { 'zh-CN': '智利牛油果（Palta）', 'es-CL': 'Palta chilena' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },
  ing_cl_salmon: {
    id: 'ing_cl_salmon',
    source: 'cl_basket',
    name: { 'zh-CN': '冰海三文鱼', 'es-CL': 'Salmón del sur' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },
  ing_cl_tomato: {
    id: 'ing_cl_tomato',
    source: 'cl_basket',
    name: { 'zh-CN': '阳光番茄', 'es-CL': 'Tomates soleados' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },
  ing_cl_corn: {
    id: 'ing_cl_corn',
    source: 'cl_basket',
    name: { 'zh-CN': '甜玉米', 'es-CL': 'Choclo dulce' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },
  ing_cl_cheese: {
    id: 'ing_cl_cheese',
    source: 'cl_basket',
    name: { 'zh-CN': '拉丝芝士', 'es-CL': 'Queso fundido' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },
  ing_cl_berry: {
    id: 'ing_cl_berry',
    source: 'cl_basket',
    name: { 'zh-CN': '新鲜浆果', 'es-CL': 'Berries frescos' },
    originHint: { 'zh-CN': '来自智利清晨补给篮', 'es-CL': 'Canasta matutina de Chile' },
  },

  // Rare extras (4)
  ing_sp_herb: {
    id: 'ing_sp_herb',
    source: 'rare_herb',
    name: { 'zh-CN': '窗台香草', 'es-CL': 'Hierbas de la ventana' },
    originHint: {
      'zh-CN': '点击厨房窗台的小盆栽定期收获',
      'es-CL': 'Coséchalas en las macetas de la ventana de la cocina',
    },
  },
  ing_sp_driedfish: {
    id: 'ing_sp_driedfish',
    source: 'rare_pet',
    name: { 'zh-CN': '小鱼干', 'es-CL': 'Pescaditos secos' },
    originHint: {
      'zh-CN': '喂饱开心的猫咪们偶尔遛弯叼回的回礼',
      'es-CL': 'Regalito que traen los gatitos contentos al volver de pasear',
    },
  },
  ing_sp_mushroom: {
    id: 'ing_sp_mushroom',
    source: 'rare_pet',
    name: { 'zh-CN': '野生蘑菇', 'es-CL': 'Hongos silvestres' },
    originHint: {
      'zh-CN': '喂饱开心的狗狗和猫咪偶尔叼回地毯的回礼',
      'es-CL': 'Regalito que las mascotas contentas traen de sus paseos',
    },
  },
  ing_sp_honey: {
    id: 'ing_sp_honey',
    source: 'rare_pet',
    name: { 'zh-CN': '蜂蜜小罐', 'es-CL': 'Frasquito de miel' },
    originHint: {
      'zh-CN': '吃饱开心的宠物偶尔带回家的甜蜜回礼',
      'es-CL': 'Regalito dulce que traen las mascotas bien cuidadas',
    },
  },
};

export const CN_BASKET_INGREDIENTS: IngredientId[] = [
  'ing_cn_veggie',
  'ing_cn_tofu',
  'ing_cn_shrimp',
  'ing_cn_pork',
  'ing_cn_redbean',
  'ing_cn_matcha',
];

export const CL_BASKET_INGREDIENTS: IngredientId[] = [
  'ing_cl_avocado',
  'ing_cl_salmon',
  'ing_cl_tomato',
  'ing_cl_corn',
  'ing_cl_cheese',
  'ing_cl_berry',
];

export const RARE_PET_INGREDIENTS: IngredientId[] = [
  'ing_sp_driedfish',
  'ing_sp_mushroom',
  'ing_sp_honey',
];

export const ALL_INGREDIENT_IDS: IngredientId[] = Object.keys(INGREDIENTS) as IngredientId[];

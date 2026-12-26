import type { BilingualText, MemoryId } from '@/types/game';

export interface MemoryDefinition {
  id: MemoryId;
  assetId: string;
  title: BilingualText;
  triggerHint: BilingualText;
  story: BilingualText;
  /** Optional visitor pet illustration — never unlocks the pet in normal progression. */
  visitorPetId: string | null;
}

export const MEMORY_LIST: MemoryDefinition[] = [
  {
    id: 'memory_g01',
    assetId: 'memory_g01',
    title: { 'zh-CN': '小金叼礼物', 'es-CL': 'El golden con su regalo' },
    triggerHint: { 'zh-CN': '首次送出秘密礼盒', 'es-CL': 'Envía el primer regalo secreto' },
    story: {
      'zh-CN': '系好丝带的礼盒刚放进树下，小金就兴冲冲地帮忙守在旁边。',
      'es-CL': 'Apenas dejaste la caja bajo el árbol, el golden se ofreció a cuidarla.',
    },
    visitorPetId: 'g01',
  },
  {
    id: 'memory_c02',
    assetId: 'memory_c02',
    title: { 'zh-CN': '橘猫钻礼盒', 'es-CL': 'Gatito naranja en la caja' },
    triggerHint: { 'zh-CN': '首次拆开秘密礼盒', 'es-CL': 'Abre el primer regalo secreto' },
    story: {
      'zh-CN': '礼物才刚取出来，空礼盒就已经长出了一只圆滚滚的橘猫。',
      'es-CL': 'Apenas sacaste el regalo, el gatito naranja se mudó a la caja vacía.',
    },
    visitorPetId: 'c02',
  },
  {
    id: 'memory_g05',
    assetId: 'memory_g05',
    title: { 'zh-CN': '萨摩耶树下打盹', 'es-CL': 'Samoyedo durmiendo bajo el árbol' },
    triggerHint: { 'zh-CN': '点亮圣诞树后解锁', 'es-CL': 'Se desbloquea al encender el árbol' },
    story: {
      'zh-CN': '树上的暖灯刚亮起来，像云朵一样的访客萨摩耶就在树裙边安心打盹。',
      'es-CL': 'Con el árbol encendido, un samoyedo visitante se quedó dormido junto a la falda.',
    },
    visitorPetId: 'g05',
  },
  {
    id: 'memory_g04',
    assetId: 'memory_g04',
    title: { 'zh-CN': '柯基偷看姜饼', 'es-CL': 'Corgi mirando la galleta' },
    triggerHint: { 'zh-CN': '首次制作 X01 姜饼人', 'es-CL': 'Prepara la primera galleta de jengibre' },
    story: {
      'zh-CN': '肉桂香刚飘出烤箱，一只短腿访客柯基就趴在桌沿上眨眼睛。',
      'es-CL': 'El olor a canela hizo aparecer a un corgi curioso al borde de la mesa.',
    },
    visitorPetId: 'g04',
  },
  {
    id: 'memory_c05',
    assetId: 'memory_c05',
    title: { 'zh-CN': '黑猫与星灯', 'es-CL': 'Gato negro y la lámpara estrella' },
    triggerHint: { 'zh-CN': '夜间点亮月亮灯或星灯', 'es-CL': 'Enciende la lámpara lunar de noche' },
    story: {
      'zh-CN': '深夜里一盏小小的月亮灯亮着，访客黑猫静静蹲在暖光边守夜。',
      'es-CL': 'En plena noche, un gato negro visitante se sentó junto a la luz tibia.',
    },
    visitorPetId: 'c05',
  },
  {
    id: 'memory_family',
    assetId: 'memory_family',
    title: { 'zh-CN': '双半球全家福', 'es-CL': 'Retrato familiar completo' },
    triggerHint: {
      'zh-CN': '点亮圣诞树并完成一局《圣诞接礼物》',
      'es-CL': 'Enciende el árbol y completa una partida de Atrapa los regalos',
    },
    story: {
      'zh-CN': '十二位毛茸茸的伙伴排排坐好，留住了这一年跨越冬夏的合照。',
      'es-CL': 'Los doce amigos posaron juntos para guardar nuestro primer invierno y verano.',
    },
    visitorPetId: null,
  },
  {
    id: 'memory_light',
    assetId: 'memory_light',
    title: { 'zh-CN': '点亮纪念', 'es-CL': 'Noche de luces encendidas' },
    triggerHint: { 'zh-CN': '挂满 20 颗星并点亮圣诞树', 'es-CL': 'Cuelga 20 estrellas y enciende el árbol' },
    story: {
      'zh-CN': '二十颗从早晚日常里攒下的小星星，终于在树顶汇成了同一束光。',
      'es-CL': 'Veinte estrellas reunidas entre los dos encendieron la copa del árbol.',
    },
    visitorPetId: null,
  },
  {
    id: 'memory_feast',
    assetId: 'memory_feast',
    title: { 'zh-CN': '双人晚餐纪念', 'es-CL': 'Nuestra cena de Navidad' },
    triggerHint: { 'zh-CN': '双方都享用 X06 双半球圣诞大餐', 'es-CL': 'Ambos disfrutan la cena compartida X06' },
    story: {
      'zh-CN': '一边是冬日热气，一边是夏夜微风，我们在同一张餐桌上干杯。',
      'es-CL': 'Vapor de invierno y brisa de verano se encontraron en la misma mesa.',
    },
    visitorPetId: null,
  },
];

export const MEMORIES: Record<MemoryId, MemoryDefinition> = Object.fromEntries(
  MEMORY_LIST.map((m) => [m.id, m])
) as Record<MemoryId, MemoryDefinition>;

export const MEMORY_IDS: MemoryId[] = MEMORY_LIST.map((m) => m.id);

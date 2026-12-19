import type { BilingualText, StampId } from '@/types/game';

export interface StampDefinition {
  id: StampId;
  name: BilingualText;
  meaning: BilingualText;
}

export const STAMPS: Record<StampId, StampDefinition> = {
  stamp_flower: {
    id: 'stamp_flower',
    name: { 'zh-CN': '小红花', 'es-CL': 'Florcita de premio' },
    meaning: {
      'zh-CN': '今天辛苦啦，送你一朵乖乖小红花！',
      'es-CL': '¡Qué bien lo hiciste hoy! Una florcita para ti.',
    },
  },
  stamp_pat: {
    id: 'stamp_pat',
    name: { 'zh-CN': '摸摸头', 'es-CL': 'Cariñito en la cabeza' },
    meaning: {
      'zh-CN': '隔着半个地球轻轻摸摸头，别太累哦。',
      'es-CL': 'Un cariñito a la distancia para que descanses tranquilo.',
    },
  },
  stamp_heart: {
    id: 'stamp_heart',
    name: { 'zh-CN': '暖粉爱心', 'es-CL': 'Corazoncito tibio' },
    meaning: {
      'zh-CN': '想你啦，留一颗胖胖小爱心在这儿。',
      'es-CL': 'Pensando en ti, te dejo un corazoncito aquí.',
    },
  },
  stamp_sun: {
    id: 'stamp_sun',
    name: { 'zh-CN': '早安太阳', 'es-CL': 'Solcito de buenos días' },
    meaning: {
      'zh-CN': '早安呀，愿你今天也有好阳光和好心情。',
      'es-CL': '¡Buenos días! Que tengas un día luminoso y bonito.',
    },
  },
  stamp_moon: {
    id: 'stamp_moon',
    name: { 'zh-CN': '晚安月亮', 'es-CL': 'Lunita de buenas noches' },
    meaning: {
      'zh-CN': '晚安好梦，今晚由我来替你守着小家。',
      'es-CL': 'Buenas noches y dulces sueños, yo cuido la casa ahora.',
    },
  },
  stamp_paw: {
    id: 'stamp_paw',
    name: { 'zh-CN': '梅花爪印', 'es-CL': 'Huellita de mascota' },
    meaning: {
      'zh-CN': '猫猫狗狗们都替我盖章打卡啦。',
      'es-CL': 'Firmado con patitas por todos los peluditos de la casa.',
    },
  },
  stamp_cheers: {
    id: 'stamp_cheers',
    name: { 'zh-CN': '跨时差干杯', 'es-CL': '¡Salud a través del huso!' },
    meaning: {
      'zh-CN': '你的早茶碰我的夜宵，跨时差干杯！',
      'es-CL': 'Tu té de la mañana choca con mi cena: ¡salud!',
    },
  },
  stamp_rescue: {
    id: 'stamp_rescue',
    name: { 'zh-CN': '小家保卫勋章', 'es-CL': 'Medalla guardiana del hogar' },
    meaning: {
      'zh-CN': '谢谢你趁我忙的时候把小家照料得暖洋洋！',
      'es-CL': '¡Gracias por cuidar y salvar nuestra casita mientras estuve ocupado!',
    },
  },
};

export const STAMP_LIST: StampDefinition[] = Object.values(STAMPS);

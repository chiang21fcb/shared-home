import type { BilingualText, MilestoneId, TrinketAssetId } from '@/types/game';

export interface MilestoneDefinition {
  id: MilestoneId;
  assetId: TrinketAssetId;
  shelfSlot: number;
  title: BilingualText;
  unlockCondition: BilingualText;
  story: BilingualText;
}

export const MILESTONES: Record<MilestoneId, MilestoneDefinition> = {
  first_relay: {
    id: 'first_relay',
    assetId: 'trinket_mini_pot',
    shelfSlot: 0,
    title: { 'zh-CN': '迷你珐琅小砂锅', 'es-CL': 'Mini ollita enlozada' },
    unlockCondition: {
      'zh-CN': '首次合作完成一道双人接力慢炖料理',
      'es-CL': 'Completen juntos su primera receta en relevo',
    },
    story: {
      'zh-CN': '一人入锅、一人揭盖，记念你们跨越南北半球合煮的第一顿热乎大餐。',
      'es-CL': 'Uno encendió el fuego y el otro destapó la olla: recuerdo de su primera gran comida compartida.',
    },
  },
  first_rescue: {
    id: 'first_rescue',
    assetId: 'trinket_mini_broom',
    shelfSlot: 1,
    title: { 'zh-CN': '红丝带迷你小扫帚', 'es-CL': 'Mini escobita con lazo rojo' },
    unlockCondition: {
      'zh-CN': '首次在对方忙碌时完成「队友救场」',
      'es-CL': 'Completa el primer rescate del hogar mientras la otra persona descansa',
    },
    story: {
      'zh-CN': '扫走小毛球、给香草浇上水，写着“今日小家由我保卫成功 ✓”的温暖纪念。',
      'es-CL': 'Barrió las pelusitas y regó las hierbas: el dulce recuerdo de cuidarse el hogar mutuamente.',
    },
  },
  full_month_or_season: {
    id: 'full_month_or_season',
    assetId: 'trinket_sun_moon',
    shelfSlot: 2,
    title: { 'zh-CN': '日月依偎木质摆件', 'es-CL': 'Adorno de Sol y Luna' },
    unlockCondition: {
      'zh-CN': '共居满 30 天，或共同见证一次南北半球换季',
      'es-CL': 'Cumplan 30 días compartiendo la casa o vivan juntos un cambio de estación',
    },
    story: {
      'zh-CN': '太阳与弯月轻轻靠在一起——你迎来晨光时，正好是我枕着星光入眠的时刻。',
      'es-CL': 'El sol y la luna acurrucados: cuando despiertas al sol, al otro lado brillan las estrellas.',
    },
  },
  first_both_online: {
    id: 'first_both_online',
    assetId: 'trinket_star_globe',
    shelfSlot: 3,
    title: { 'zh-CN': '双星迷你玻璃雪球', 'es-CL': 'Esfera de cristal con dos estrellas' },
    unlockCondition: {
      'zh-CN': '两人难得在 2～3 分钟内同时推门回到小家',
      'es-CL': 'Coincidan entrando a la casa en un intervalo de 2 a 3 minutos',
    },
    story: {
      'zh-CN': '玻璃雪球里亮着两颗悄悄靠近的小星星，纪念落地灯突然变暖的那一刻。',
      'es-CL': 'Dos estrellitas brillando juntas en cristal: recuerdo del instante en que la lámpara se entibió.',
    },
  },
};

export const MILESTONE_LIST: MilestoneDefinition[] = Object.values(MILESTONES);

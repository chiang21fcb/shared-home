import type { BilingualText, PlayerId, RoomSnapshot } from '@/types/game';

export type TutorialStep8Phase =
  | 'open_pack'
  | 'inspect_good'
  | 'try_place'
  | 'send_warmth'
  | 'done';

export interface TutorialStep8Substep {
  phase: Exclude<TutorialStep8Phase, 'done'>;
  title: BilingualText;
  hint: BilingualText;
}

export const TUTORIAL_STEP_COUNT = 8;

/**
 * V2.2 Step 8 replaces pet dressing with home goods:
 * open welcome pack -> inspect home good -> try place in 1F -> send a goodnight light or warm drink.
 * Skipping or deferring placement is always permitted and replaying never double-consumes packs.
 */
export const TUTORIAL_STEP_8_SUBSTEPS: TutorialStep8Substep[] = [
  {
    phase: 'open_pack',
    title: {
      'zh-CN': '拆开你的迎新卡包',
      'es-CL': 'Abre tu sobre de bienvenida',
    },
    hint: {
      'zh-CN': '如果已经拆过，会直接带你去看拿到的好物。',
      'es-CL': 'Si ya lo abriste, te llevamos directo a tu objeto.',
    },
  },
  {
    phase: 'inspect_good',
    title: {
      'zh-CN': '看看这份小家好物',
      'es-CL': 'Mira tu nuevo objeto del hogar',
    },
    hint: {
      'zh-CN': '库存两人共享，随时都能放进房间或收好。',
      'es-CL': 'Ambos comparten la repisa; pueden ponerlo o guardarlo cuando quieran.',
    },
  },
  {
    phase: 'try_place',
    title: {
      'zh-CN': '试着摆进 1F 小家',
      'es-CL': 'Pruébalo en el primer piso',
    },
    hint: {
      'zh-CN': '点选一个固定小位置即可摆放，也可以稍后再摆。',
      'es-CL': 'Elige un rincón fijo sin arrastrar, o déjalo para después.',
    },
  },
  {
    phase: 'send_warmth',
    title: {
      'zh-CN': '留一盏晚安灯或一杯饮品',
      'es-CL': 'Deja una luz de buenas noches o una bebida',
    },
    hint: {
      'zh-CN': '点亮月亮灯留一句话，或者用双人马克杯泡一杯给 TA。',
      'es-CL': 'Enciende la lámpara lunar o sirve un tazón tibio para ti.',
    },
  },
];

export const TUTORIAL_STEP_TITLES: Record<number, BilingualText> = {
  1: { 'zh-CN': '认识家里的第一位伙伴', 'es-CL': 'Saluda al primer amigo de la casa' },
  2: { 'zh-CN': '收下玄关清晨篮', 'es-CL': 'Guarda la canasta de la mañana' },
  3: { 'zh-CN': '看看共享冰箱', 'es-CL': 'Echa un vistazo al refri' },
  4: { 'zh-CN': '做一道拿手热菜', 'es-CL': 'Cocina un plato calientito' },
  5: { 'zh-CN': '给 TA 留一张便利贴', 'es-CL': 'Deja una notita para la otra persona' },
  6: { 'zh-CN': '把刚出锅的菜盖上餐罩', 'es-CL': 'Cubre el plato recién hecho' },
  7: { 'zh-CN': '照看窗台香草与接力锅', 'es-CL': 'Cuida las hierbas y la olla en relevo' },
  8: { 'zh-CN': '拆迎新包、摆好物、留一份心意', 'es-CL': 'Abre tu sobre, ubica el objeto y deja un detalle' },
};

/** Derives the player's current step-8 substep from real room state (never consumes resources). */
export function resolveTutorialStep8Phase(
  snapshot: RoomSnapshot,
  actor: PlayerId
): TutorialStep8Phase {
  const welcomePack = snapshot.packs.find(
    (p) => p.kind === 'welcome' && (p.recipient === actor || p.originalRecipient === actor)
  );
  if (welcomePack && welcomePack.status === 'unopened' && welcomePack.recipient === actor) {
    return 'open_pack';
  }
  const hasAnyOwnedGood = snapshot.series.cards.some(
    (card) => card.ownedAt !== null && card.cardId.startsWith('home_')
  );
  if (!hasAnyOwnedGood) {
    return 'inspect_good';
  }
  const placedAnyGood = Object.values(snapshot.goods.slots).some(
    (slot) => slot.goodId !== null && slot.goodId.startsWith('home_')
  );
  if (!placedAnyGood) {
    return 'try_place';
  }
  const leftWarmth =
    (snapshot.goods.moonLamp.isOn && snapshot.goods.moonLamp.noteAuthor === actor) ||
    Object.values(snapshot.goods.mugPair).some((mug) => mug !== null && mug.sentBy === actor);
  if (!leftWarmth) {
    return 'send_warmth';
  }
  return 'done';
}

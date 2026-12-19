import { getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { INGREDIENTS } from '@/data/ingredients';
import { getPetDisplayName } from '@/game/pets/petEngine';
import type {
  IngredientId,
  Locale,
  PetId,
  PlayerId,
  RecipeId,
  RoomEvent,
  RoomEventType,
  RoomSnapshot,
  StampId,
} from '@/types/game';

export interface DiaryReport {
  narratorPetId: PetId;
  narratorName: string;
  /** True when built from genuine unread partner events; false when showing calm everyday ambient pet lines */
  hasPartnerEvents: boolean;
  lines: string[];
  featuredEvents: RoomEvent[];
  latestEventId: string | null;
}

const EVENT_PRIORITY: Partial<Record<RoomEventType, number>> = {
  leave_meal: 100,
  finish_relay: 95,
  start_relay: 90,
  rescue_home: 88,
  pet_arrived: 82,
  write_note: 76,
  send_stamp: 72,
  pet_gift: 66,
  help_collect_basket: 62,
  pet_renamed: 54,
  unlock_milestone: 50,
  both_online: 46,
  feed_pet: 40,
  cook_meal: 35,
};

/**
 * Selects strictly unread events performed by the PARTNER after viewer's lastReadEventId,
 * deduplicates, ranks by emotional priority, and picks at most 2 vivid moments.
 */
export function selectUnreadPartnerEvents(
  snapshot: RoomSnapshot,
  viewerId: PlayerId
): RoomEvent[] {
  const partnerId = getPartnerId(viewerId);
  const lastReadId = snapshot.members[viewerId]?.lastReadEventId;

  let startIndex = 0;
  if (lastReadId) {
    const idx = snapshot.events.findIndex((e) => e.id === lastReadId);
    if (idx !== -1) {
      startIndex = idx + 1;
    }
  }

  const unread = snapshot.events
    .slice(startIndex)
    .filter((e) => e.actor === partnerId && (EVENT_PRIORITY[e.type] ?? 0) > 0);

  if (unread.length === 0) return [];

  // Deduplicate by (type + key subject) keeping the newest occurrence
  const dedupMap = new Map<string, RoomEvent>();
  for (const ev of unread) {
    const subKey =
      (ev.data.recipeId as string) ||
      (ev.data.petId as string) ||
      (ev.data.stampId as string) ||
      (ev.data.episodeId as string) ||
      'generic';
    dedupMap.set(`${ev.type}:${subKey}`, ev);
  }

  const ranked = [...dedupMap.values()].sort((a, b) => {
    const pa = EVENT_PRIORITY[a.type] ?? 0;
    const pb = EVENT_PRIORITY[b.type] ?? 0;
    if (pb !== pa) return pb - pa;
    return b.createdAt - a.createdAt;
  });

  return ranked.slice(0, 2);
}

function chooseNarratorPet(snapshot: RoomSnapshot, events: RoomEvent[]): PetId {
  const unlocked = (id: PetId) => snapshot.pets[id]?.unlockedAt !== null && !snapshot.pets[id]?.isAway;

  const first = events[0];
  if (first) {
    if (first.type === 'leave_meal') {
      const rId = first.data.recipeId as RecipeId | undefined;
      if (rId && RECIPES[rId]?.ingredients.includes('ing_cn_matcha') && unlocked('c01')) {
        return 'c01';
      }
      if (unlocked('g01')) return 'g01';
    }
    if (first.type === 'write_note' || first.type === 'send_stamp') {
      if (unlocked('c03')) return 'c03';
    }
    if (first.type === 'rescue_home' && unlocked('g06')) return 'g06';
    if ((first.type === 'start_relay' || first.type === 'finish_relay') && unlocked('c06')) return 'c06';
    if (first.type === 'cook_meal' && unlocked('c02')) return 'c02';
  }

  const fallbacks: PetId[] = ['g01', 'c03', 'c01', 'c02', 'g06', 'g05'];
  return fallbacks.find(unlocked) ?? 'g01';
}

function renderEventLines(
  ev: RoomEvent,
  narrator: PetId,
  snapshot: RoomSnapshot,
  locale: Locale
): string[] {
  const isEs = locale === 'es-CL';
  const dishName = (id?: unknown) =>
    typeof id === 'string' && RECIPES[id as RecipeId]
      ? RECIPES[id as RecipeId].name[locale]
      : isEs
        ? 'algo rico'
        : '一道热菜';

  const stampName = (id?: unknown) =>
    typeof id === 'string' && STAMPS[id as StampId]
      ? STAMPS[id as StampId].name[locale]
      : isEs
        ? 'un sticker'
        : '一枚印章';

  switch (ev.type) {
    case 'leave_meal': {
      const dish = dishName(ev.data.recipeId);
      if (narrator === 'c01') {
        return isEs
          ? [
              `Mientras dormías, el olor a ${dish} llenó la cocina.`,
              'Me dijeron que lo guardaron bajo la campana solo para ti… yo solo me senté a olerlo un ratito.',
            ]
          : [
              `你睡着的时候，厨房里飘出了「${dish}」的香气。`,
              'TA 说这是盖好餐罩专程留给你的……我只是坐在旁边闻了一会儿。',
            ];
      }
      return isEs
        ? [
            '¡Mientras descansabas, pasó por casa a verte!',
            `Te dejó «${dish}» tibiecito bajo la campana y me pidió cuidarlo. ¡Te juro que no probé ni un mordisco!`,
          ]
        : [
            '你睡着以后，TA 悄悄回来过这个家哦。',
            `给你留了一份「${dish}」盖在餐罩下，还让我帮忙看着——我真的一口都没偷吃！`,
          ];
    }
    case 'start_relay': {
      const dish = dishName(ev.data.recipeId);
      return isEs
        ? [
            `La ollita verde está burbujeando suavecito con «${dish}».`,
            'Lo dejaron preparado a fuego lento esperando que tú abras la tapa al despertar.',
          ]
        : [
            `厨房的慢炖锅正在咕嘟咕嘟响，TA 备好了「${dish}」。`,
            '现在正温柔保温着，就等你推门来揭盖完成双人接力啦！',
          ];
    }
    case 'finish_relay': {
      const dish = dishName(ev.data.recipeId);
      return isEs
        ? [
            `¡Al fin destaparon la olla de «${dish}» que dejaste lista!`,
            'Toda la casa se llenó de olor rico y hasta movimos la cola felices.',
          ]
        : [
            `你准备的那锅「${dish}」，已经被 TA 开心揭盖出锅啦！`,
            '热腾腾的香气飘满了整层一楼，屋里大家都在摇尾巴打呼噜。',
          ];
    }
    case 'rescue_home': {
      return isEs
        ? [
            'Como estuviste con días ocupados, pasó silenciosamente a ordenar toda la casita.',
            'Barrió las pelusitas, regó las hierbas y pegó en el refri: «¡Hoy cuidé nuestra casita con éxito! ✓».',
          ]
        : [
            '趁你这两天忙不过来，TA 悄悄回来把小家整理得亮堂堂的。',
            '毛球扫走了、香草也喝饱了水，还在冰箱上贴了一张「今日小家由我保卫成功 ✓」等你回盖小红花！',
          ];
    }
    case 'write_note': {
      const noteType = ev.data.noteType as string;
      if (noteType === 'collar') {
        const petId = ev.data.petId as PetId | undefined;
        const pName = petId ? getPetDisplayName(petId, snapshot, locale) : '';
        return isEs
          ? [`¡Atención! Dejaron un papelito secreto atado en el collar de ${pName}.`, 'Tócalo para leer qué dice.']
          : [`报告！TA 悄悄往 ${pName} 的项圈上系了一张小纸条！`, '快去摸摸它看看写了什么吧。'];
      }
      return isEs
        ? ['¡Reporte desde el refri! Pegaron una notita nueva para ti en la puerta.', 'Yo ya la revisé con mucho cuidado, pasa a leerla.']
        : ['报告！TA 又往冰箱门上贴了新便利贴！', '我趴在旁边认真检查过啦，快去掀开看看吧。'];
    }
    case 'send_stamp': {
      const st = stampName(ev.data.stampId);
      return isEs
        ? [`¡Dejaron un sticker de «${st}» brillando en la puerta del refri!`]
        : [`报告！冰箱上新多了一枚「${st}」心情贴纸，暖呼呼的！`];
    }
    case 'help_collect_basket': {
      return isEs
        ? ['Como tenías la canasta en la entrada, la entró por ti al refri para que no se perdiera nada.']
        : ['看你还没来得及收门口的清晨篮，TA 顺手帮你搬进共享冰箱收好啦。'];
    }
    case 'pet_arrived': {
      const pName = ev.data.petId ? getPetDisplayName(ev.data.petId as PetId, snapshot, locale) : '';
      return isEs
        ? [`¡Tenemos visita nueva en casa! ${pName} llegó atraído por el calorcito de la cocina.`]
        : [`好消息！新朋友 ${pName} 闻着饭香推门走进我们的小家啦。`];
    }
    case 'pet_gift': {
      const pName = ev.data.petId ? getPetDisplayName(ev.data.petId as PetId, snapshot, locale) : '';
      const ingId = ev.data.ingredientId as IngredientId | undefined;
      const itemLabel = ingId && INGREDIENTS[ingId] ? INGREDIENTS[ingId].name[locale] : '';
      return isEs
        ? [`${pName} volvió feliz de su paseo y dejó ${itemLabel || 'un regalito'} guardado en casa.`]
        : [`${pName} 吃饱出门转了一圈，开心地叼回了一份${itemLabel || '小礼物'}放在屋里！`];
    }
    case 'pet_renamed': {
      const newName = String(ev.data.newName ?? '');
      return isEs
        ? [`¡Ahora uno de nuestros peluditos tiene nuevo apodo compartido: «${newName}»!`]
        : [`TA 给屋里的小伙伴起了新名字，现在大家都要叫它「${newName}」啦！`];
    }
    case 'unlock_milestone': {
      return isEs
        ? ['¡Brilló una nueva reliquia compartida en la vitrina de madera!']
        : ['展示柜里悄悄多了一件属于你们俩的新纪念信物，闪闪发光呢。'];
    }
    case 'both_online': {
      return isEs
        ? ['La lámpara de pie se entibió un grado extra cuando los dos coincidieron en casa.']
        : ['落地灯突然变暖了一档——你们俩难得在同一时刻推门回家了。'];
    }
    case 'cook_meal': {
      const dish = dishName(ev.data.recipeId);
      return isEs
        ? [`Estuvo cocinando «${dish}» en la cocina y dejó toda la casa oliendo riquísimo.`]
        : [`TA 在小厨房里忙活了一阵，端出了热腾腾的「${dish}」，满屋都是香味。`];
    }
    case 'feed_pet': {
      const pName = ev.data.petId ? getPetDisplayName(ev.data.petId as PetId, snapshot, locale) : '';
      return isEs
        ? [`Le sirvió comida rica a ${pName || 'los peluditos'} y se quedaron moviendo la cola felices.`]
        : [`TA 回来给${pName || '小家伙们'}加了餐，大家吃得心满意足。`];
    }
    default: {
      return isEs
        ? ['Estuvo por la casa cuidando cada rinconcito mientras descansabas.']
        : ['你不在的时候，TA 回来悄悄照看了小家，屋里一直暖融融的。'];
    }
  }
}

/**
 * Generates 2~3 cozy pet-voice sentences strictly from real unread partner events.
 * When zero unread partner events exist, clearly returns a calm pet ambient line
 * WITHOUT fabricating any partner action.
 */
export function buildPetDiaryReport(
  snapshot: RoomSnapshot,
  viewerId: PlayerId,
  locale: Locale
): DiaryReport {
  const featured = selectUnreadPartnerEvents(snapshot, viewerId);
  const narratorPetId = chooseNarratorPet(snapshot, featured);
  const narratorName = getPetDisplayName(narratorPetId, snapshot, locale);
  const latestEventId =
    snapshot.events.length > 0 ? snapshot.events[snapshot.events.length - 1].id : null;

  if (featured.length === 0) {
    const calmLines =
      locale === 'es-CL'
        ? [
            'La casita está tranquila y calentita hoy.',
            'Estuve cuidando la alfombra mientras esperaba que volvieras a saludar.',
          ]
        : [
            '屋里今天安安静静、暖融融的。',
            '我一直守在地毯旁打盹，等你们谁先推门回来摸摸我。',
          ];
    return {
      narratorPetId,
      narratorName,
      hasPartnerEvents: false,
      lines: calmLines,
      featuredEvents: [],
      latestEventId,
    };
  }

  const lines: string[] = [];
  for (const ev of featured) {
    const evLines = renderEventLines(ev, narratorPetId, snapshot, locale);
    for (const l of evLines) {
      if (lines.length < 3 && !lines.includes(l)) lines.push(l);
    }
  }

  return {
    narratorPetId,
    narratorName,
    hasPartnerEvents: true,
    lines,
    featuredEvents: featured,
    latestEventId,
  };
}

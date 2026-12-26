import { RECIPES, RECIPE_LIST } from '@/data/recipes';
import { PET_IDS } from '@/data/pets';
import { getWeeklyExchangeCount, MAX_WEEKLY_EXCHANGES } from '@/game/v2/stampCard';
import type {
  BilingualText,
  PlayerId,
  RoomEventType,
  RoomSnapshot,
  WishSlot,
} from '@/types/game';

interface WishTemplate {
  id: string;
  title: BilingualText;
  hint: BilingualText;
  actionHint: WishSlot['actionHint'];
}

const TEMPLATES: Record<string, WishTemplate> = {
  write_note: {
    id: 'write_note',
    title: { 'zh-CN': '在冰箱上给 TA 留张便利贴', 'es-CL': 'Dejar una notita en el refri para ti' },
    hint: { 'zh-CN': '一句话或者一枚贴纸都算数。', 'es-CL': 'Una frase corta o un sticker bastan.' },
    actionHint: 'fridge',
  },
  feed_pet: {
    id: 'feed_pet',
    title: { 'zh-CN': '喂屋里的猫狗朋友吃一顿', 'es-CL': 'Dar de comer a una mascota de la casa' },
    hint: { 'zh-CN': '做一道菜，端给已经到来的小家伙。', 'es-CL': 'Cocina algo rico y sírvelo a quien ya vive aquí.' },
    actionHint: 'kitchen',
  },
  cook_hot: {
    id: 'cook_hot',
    title: { 'zh-CN': '为小家做一道热菜', 'es-CL': 'Cocinar un plato calientito para la casa' },
    hint: { 'zh-CN': '不赶时间，挑今天想做的那道就好。', 'es-CL': 'Sin apuro: elige el plato que te nazca hoy.' },
    actionHint: 'kitchen',
  },
  cook_new: {
    id: 'cook_new',
    title: { 'zh-CN': '点亮一道还没做过的料理', 'es-CL': 'Encender una receta que aún no cocinan' },
    hint: { 'zh-CN': '图鉴里还有等待被发现的香味。', 'es-CL': 'Todavía hay sabores por descubrir en el recetario.' },
    actionHint: 'kitchen',
  },
  collect_basket: {
    id: 'collect_basket',
    title: { 'zh-CN': '把玄关的清晨篮收进冰箱', 'es-CL': 'Guardar la canasta de la mañana en el refri' },
    hint: { 'zh-CN': '当地 06:00 后的第一篮，慢慢来。', 'es-CL': 'La canasta que llegó después de las 06:00, con calma.' },
    actionHint: 'basket',
  },
  help_basket: {
    id: 'help_basket',
    title: { 'zh-CN': '顺手帮 TA 收一次清晨篮', 'es-CL': 'Ayudar a guardar la canasta del otro lado' },
    hint: { 'zh-CN': 'TA 忙的时候，篮子在玄关等你。', 'es-CL': 'Si está ocupado, su canasta te espera en la entrada.' },
    actionHint: 'basket',
  },
  open_pack: {
    id: 'open_pack',
    title: { 'zh-CN': '拆开一封属于你的卡包', 'es-CL': 'Abrir un sobre que te espera' },
    hint: { 'zh-CN': '第一弹 16 张，慢慢收集。', 'es-CL': 'Serie 1 tiene 16 láminas para coleccionar sin apuro.' },
    actionHint: 'mailbox',
  },
  gift_pack: {
    id: 'gift_pack',
    title: { 'zh-CN': '系上丝带，给 TA 留一包', 'es-CL': 'Atar un lazo y dejar un sobre para ti' },
    hint: { 'zh-CN': '可以再夹一张只有拆开才看得到的悄悄话卡。', 'es-CL': 'Puedes esconder una tarjeta que solo se lee al abrir.' },
    actionHint: 'mailbox',
  },
  exchange_leftover: {
    id: 'exchange_leftover',
    title: { 'zh-CN': '用两份余料换一枚同心章', 'es-CL': 'Canjear dos ingredientes por un sello' },
    hint: { 'zh-CN': '本周的点心盒还有空位。', 'es-CL': 'La cajita de esta semana todavía tiene espacio.' },
    actionHint: 'fridge',
  },
  care_home: {
    id: 'care_home',
    title: { 'zh-CN': '照看一次窗台香草或小毛球', 'es-CL': 'Cuidar las hierbas o una pelusita' },
    hint: { 'zh-CN': '一点小事，家里就会重新暖起来。', 'es-CL': 'Un gesto pequeño vuelve a entibiar la casa.' },
    actionHint: 'fridge',
  },
  start_relay: {
    id: 'start_relay',
    title: { 'zh-CN': '备料启动一次接力锅', 'es-CL': 'Preparar una olla en relevo' },
    hint: { 'zh-CN': '不用等，交给另一端的 TA 慢慢揭盖。', 'es-CL': 'No hace falta esperar: la otra persona la destapará.' },
    actionHint: 'relay',
  },
  finish_relay: {
    id: 'finish_relay',
    title: { 'zh-CN': '亲手揭开一锅接力料理', 'es-CL': 'Destapar una olla en relevo' },
    hint: { 'zh-CN': '只有对方能揭盖，永远不怕烧糊。', 'es-CL': 'Solo la otra persona la destapa y nunca se quema.' },
    actionHint: 'relay',
  },
};

function anyUnlockedPet(snapshot: RoomSnapshot): boolean {
  return PET_IDS.some((petId) => snapshot.pets[petId]?.unlockedAt !== null);
}

function candidateIds(snapshot: RoomSnapshot, actor: PlayerId, exclude: Set<string>): string[] {
  const ids: string[] = [];
  const add = (id: string) => {
    if (!exclude.has(id) && !ids.includes(id)) ids.push(id);
  };
  const hasUnopenedMine = snapshot.packs.some(
    (pack) => pack.status === 'unopened' && pack.location === 'mailbox' && pack.recipient === actor
  );
  const hasMineBasket = snapshot.baskets.some((b) => b.owner === actor && b.claimedAt === null);
  const hasPartnerBasket = snapshot.baskets.some((b) => b.owner !== actor && b.claimedAt === null);
  const totalIngredients = Object.values(snapshot.inventory ?? {}).reduce((sum, qty) => sum + (qty ?? 0), 0);
  const careIssue =
    snapshot.care.herbStatus === 'thirsty' ||
    snapshot.care.dustBunnies.length > 0 ||
    snapshot.care.pawNoteActive;

  if (hasMineBasket) add('collect_basket');
  if (hasUnopenedMine) add('open_pack');
  if (hasPartnerBasket) add('help_basket');
  if (hasUnopenedMine) add('gift_pack');
  if (totalIngredients >= 2 && getWeeklyExchangeCount(snapshot, snapshot.updatedAt) < MAX_WEEKLY_EXCHANGES) {
    add('exchange_leftover');
  }
  if (careIssue) add('care_home');
  if (anyUnlockedPet(snapshot)) add('feed_pet');
  if (RECIPE_LIST.some((r) => !snapshot.recipes[r.id])) add('cook_new');
  add('cook_hot');
  if (!snapshot.relayPot) add('start_relay');
  if (snapshot.relayPot && snapshot.relayPot.status !== 'collected') add('finish_relay');
  add('write_note');
  return ids;
}

function makeWish(templateId: string, nowMs: number): WishSlot {
  const def = TEMPLATES[templateId] ?? TEMPLATES.write_note;
  return {
    id: `wish_${templateId}_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    templateId: def.id,
    title: def.title,
    hint: def.hint,
    actionHint: def.actionHint,
    createdAt: nowMs,
    completedAt: null,
    completedBy: null,
  };
}

/** Fills any empty wish slot using only currently available 1F systems, never future floors. */
export function createInitialWishes(snapshot: RoomSnapshot, actor: PlayerId, nowMs: number): WishSlot[] {
  const active = new Set<string>();
  const result: WishSlot[] = [];
  const candidates = candidateIds(snapshot, actor, active);
  for (const id of candidates) {
    if (result.length >= 3) break;
    if (active.has(id)) continue;
    active.add(id);
    result.push(makeWish(id, nowMs));
  }
  const fallback = ['cook_hot', 'write_note', 'collect_basket'];
  for (const id of fallback) {
    if (result.length >= 3) break;
    if (active.has(id)) continue;
    active.add(id);
    result.push(makeWish(id, nowMs));
  }
  return result;
}

function wishMatchesEvent(
  wish: WishSlot,
  type: RoomEventType,
  data: Record<string, unknown>
): boolean {
  switch (wish.templateId) {
    case 'write_note':
      return type === 'write_note';
    case 'feed_pet':
      return type === 'feed_pet';
    case 'cook_hot':
      return (
        type === 'cook_meal' &&
        typeof data.recipeId === 'string' &&
        Boolean(RECIPES[data.recipeId as keyof typeof RECIPES]?.isHotDish)
      );
    case 'cook_new':
      return type === 'cook_meal' && data.isFirstDiscovery === true;
    case 'collect_basket':
      return type === 'collect_basket';
    case 'help_basket':
      return type === 'help_collect_basket';
    case 'open_pack':
      return type === 'open_pack';
    case 'gift_pack':
      return type === 'gift_pack';
    case 'exchange_leftover':
      return type === 'exchange_stamp';
    case 'care_home':
      return (
        type === 'clean_dust' ||
        type === 'water_herbs' ||
        type === 'harvest_herbs' ||
        type === 'rescue_home'
      );
    case 'start_relay':
      return type === 'start_relay';
    case 'finish_relay':
      return type === 'finish_relay';
    default:
      return false;
  }
}

/**
 * Completes matching wish slots and replaces ONLY those slots with new achievable wishes.
 * Wishes themselves never mint stamps or duplicate loop rewards; the underlying action is the
 * single source of any stamp/loop reward.
 */
export function evaluateWishesForEvent(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  type: RoomEventType,
  data: Record<string, unknown>,
  nowMs: number
): number {
  if (!Array.isArray(snapshot.wishes)) return 0;
  let completedCount = 0;
  for (let i = 0; i < snapshot.wishes.length; i++) {
    const wish = snapshot.wishes[i];
    if (!wish || !wishMatchesEvent(wish, type, data)) continue;
    snapshot.stats.totalWishesCompleted += 1;
    const activeOthers = new Set(
      snapshot.wishes.filter((_, idx) => idx !== i).map((w) => w.templateId)
    );
    activeOthers.add(wish.templateId);
    const candidates = candidateIds(snapshot, actor, activeOthers);
    const nextTemplate = candidates[0] ?? 'write_note';
    snapshot.wishes[i] = makeWish(nextTemplate, nowMs);
    completedCount += 1;
  }
  return completedCount;
}

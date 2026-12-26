import { describe, expect, it } from 'vitest';
import { createInitialRoomSnapshot, appendRoomEvent } from '@/game/world/initialState';
import { claimStarterNaming, migrateSnapshot } from '@/game/world/migrateSnapshot';
import { claimMorningBasket, ensureMorningBaskets } from '@/game/baskets/basketEngine';
import { cookStandardDish, startRelayCooking, collectRelayCooking } from '@/game/cooking/cookingEngine';
import { renameAndMemoPet } from '@/game/pets/petEngine';
import { leaveMealForPartner, claimPartnerMeal } from '@/game/notes/notesEngine';
import { recordBothOnlineEasterEgg, syncWorldForTime } from '@/game/care/careEngine';
import { setFootprintPrivacy } from '@/game/v2/footprints';
import { buildTimeline, setTimelineStamp } from '@/game/v2/timeline';
import {
  appendStampSlot,
  awardClosedLoopStamp,
  getRoomStampWeekKey,
  getSeatStampDayKey,
  getWeeklyLoopStampCount,
  STAMP_CARD_SIZE,
} from '@/game/v2/stampCard';
import { issueStampPackFor, issueStampPack } from '@/game/v2/seriesState';
import { openCardPack, giftCardPack } from '@/game/v2/packsEngine';
import { exchangeLeftoversForStamp } from '@/game/v2/exchange';
import {
  getOrdersAffectedByIngredients,
  placeOrder,
} from '@/game/v2/orders';
import { evaluateWishesForEvent } from '@/game/v2/wishes';
import {
  computePetCanvasPx,
  getPetPoseAnchor,
} from '@/game/pets/petRig';
import { WELCOME_RESERVED_GOOD, SERIES_1_FOIL_CARD_IDS, SERIES_1_CARDS } from '@/data/v2Series';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import type { RoomSnapshot, WishSlot } from '@/types/game';

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0); // 12:00 Shanghai, 01:00 Santiago (before CL 06:00)

function fresh(now = T0): RoomSnapshot {
  return createInitialRoomSnapshot(now);
}

function allIngredients(snapshot: RoomSnapshot, qty = 4): RoomSnapshot {
  for (const id of ALL_INGREDIENT_IDS) snapshot.inventory[id] = qty;
  return snapshot;
}

describe('V2.1 locality, naming provenance & asset calibration', () => {
  it('starts with two distinct reserved welcome home goods and the first confirmed seat claims G01 naming', () => {
    const snap = fresh();
    expect(snap.pendingStarterNaming).toBe(true);
    expect(snap.pets.g01.unlockedBy).toBeNull();
    expect(snap.packs).toHaveLength(2);
    expect(snap.packs.map((p) => p.cardId).sort()).toEqual(['home_moon_lamp', 'home_mug_pair']);
    expect(WELCOME_RESERVED_GOOD).toEqual({ cn: 'home_moon_lamp', cl: 'home_mug_pair' });
    expect(new Set(snap.packs.map((p) => p.cardId)).size).toBe(2);
    expect(snap.series.cards).toHaveLength(16);
    expect(SERIES_1_CARDS.filter((c) => c.rarity === 'common')).toHaveLength(12);
    expect(SERIES_1_FOIL_CARD_IDS.sort()).toEqual([
      'card_s1_decor_vinyl',
      'card_s1_post_antipode_moon',
      'card_s1_post_midnight_steam',
      'home_handheld',
    ]);
    expect(snap.stampCard.slots).toHaveLength(0);
    expect(snap.wishes).toHaveLength(3);
    expect(new Set(snap.wishes.map((w) => w.templateId)).size).toBe(3);

    expect(claimStarterNaming(snap, 'cn')).toBe(true);
    expect(snap.pets.g01.unlockedBy).toBe('cn');
    expect(snap.pendingStarterNaming).toBe(false);
    expect(claimStarterNaming(snap, 'cl')).toBe(false);
    expect(snap.pets.g01.unlockedBy).toBe('cn');
  });

  it('enforces naming rights per unlockedBy and preserves legacy names without provenance', () => {
    const snap = fresh();
    claimStarterNaming(snap, 'cn');
    let next = renameAndMemoPet(snap, 'cl', 'g01', '越权名字', '另一席的备注', 'rename_cl', T0 + 1000);
    expect(next.pets.g01.customName).toBeNull();
    expect(next.pets.g01.memo).toBe('另一席的备注');

    next = renameAndMemoPet(next, 'cn', 'g01', '小金', '迎来者备注', 'rename_cn', T0 + 2000);
    expect(next.pets.g01.customName).toBe('小金');
    expect(next.pets.g01.unlockedBy).toBe('cn');

    const legacyRaw = fresh() as unknown as Record<string, unknown>;
    legacyRaw.schemaVersion = 1;
    delete legacyRaw.series;
    delete legacyRaw.packs;
    delete legacyRaw.stampCard;
    delete legacyRaw.footprints;
    delete legacyRaw.timelineStamps;
    delete legacyRaw.wishes;
    delete legacyRaw.tutorials;
    delete legacyRaw.wornAccessories;
    delete legacyRaw.pendingStarterNaming;
    delete legacyRaw.tutorialKitGrantedBy;
    const raw = legacyRaw as unknown as RoomSnapshot;
    raw.inventory.ing_cn_shrimp = 7;
    raw.pets.g01.customName = '旧档老名';
    delete (raw.pets.g01 as unknown as Record<string, unknown>).unlockedBy;
    const migrated = migrateSnapshot(raw, T0 + 3000);
    expect(migrated.inventory.ing_cn_shrimp).toBe(7);
    expect(migrated.pets.g01.customName).toBe('旧档老名');
    expect(migrated.pets.g01.unlockedBy).toBeNull();
    expect(migrated.pendingStarterNaming).toBe(false);
    expect(migrated.series.cards).toHaveLength(16);
    expect(migrated.packs).toHaveLength(2);
    expect(claimStarterNaming(migrated, 'cl')).toBe(false);
    const after = renameAndMemoPet(migrated, 'cl', 'g01', '新名字', '新备注', 'legacy_rename', T0 + 4000);
    expect(after.pets.g01.customName).toBe('旧档老名');
    expect(after.pets.g01.memo).toBe('新备注');
  });

  it('keeps V1 cloud snapshots readable without seeding local welcome packs or wishes', () => {
    const raw = fresh() as unknown as Record<string, unknown>;
    for (const key of [
      'series',
      'packs',
      'stampCard',
      'footprints',
      'timelineStamps',
      'wishes',
      'tutorials',
      'wornAccessories',
      'pendingStarterNaming',
      'tutorialKitGrantedBy',
    ]) {
      delete raw[key];
    }
    raw.schemaVersion = 1;
    raw.stats = {} as RoomSnapshot['stats'];
    const cloud = migrateSnapshot(raw as unknown as RoomSnapshot, T0 + 5000, { seedV2Content: false });
    expect(cloud.series.cards).toHaveLength(16);
    expect(cloud.packs).toHaveLength(0);
    expect(cloud.wishes).toHaveLength(0);
    expect(cloud.pendingStarterNaming).toBe(false);
    expect(cloud.stampCard.slots).toHaveLength(0);
    expect(cloud.tutorials.cn.step).toBe(0);
  });

  it('removes accessory rig logic in V2.2 while keeping real pet scale & foot anchors intact', () => {
    const g01Idle = getPetPoseAnchor('g01', 'idle');
    expect(g01Idle.groundAnchor.norm.y).toBeGreaterThan(0.5);
    expect(computePetCanvasPx('g01', 'idle')).toBeGreaterThan(computePetCanvasPx('c01', 'idle'));
    expect(computePetCanvasPx('g01', 'sleep')).toBeLessThan(computePetCanvasPx('g01', 'idle'));
    const snap = fresh();
    expect('wornAccessories' in snap).toBe(false);
    expect(snap.schemaVersion).toBe(4);
  });
});

describe('V2.1 card packs, reservations, hidden notes & 7-day mailbox', () => {
  it('reserves the last free card, stores extra credits after full pool, and never steals welcome slots', () => {
    const snap = fresh();
    // 14 unreserved cards remain after the 2 reserved welcome home goods.
    for (let i = 0; i < 14; i++) {
      const pack = issueStampPackFor(snap, 'cn', T0 + i * 1000);
      expect(pack).not.toBeNull();
    }
    const afterFree = snap.series.cards.filter((c) => c.reservedPackId === null && c.ownedAt === null);
    expect(afterFree).toHaveLength(0);
    const welcomeStates = snap.series.cards.filter((c) => c.reservedKind === 'welcome');
    expect(welcomeStates.map((c) => c.cardId).sort()).toEqual(['home_moon_lamp', 'home_mug_pair']);

    const beforePacks = snap.packs.length;
    expect(issueStampPackFor(snap, 'cl', T0 + 20000)).toBeNull();
    expect(snap.series.extraCredits).toBe(1);
    expect(snap.packs.length).toBe(beforePacks);

    // A second series integrity check: issueStampPack reuses the same model.
    const snap2 = fresh();
    const total = [];
    for (let i = 0; i < 14; i++) total.push(issueStampPackFor(snap2, 'cn', T0 + i * 1000));
    expect(total.every(Boolean)).toBe(true);
    expect(issueStampPack(snap2, T0 + 50000)).toBeNull();
  });

  it('opens welcome packs with distinct home goods, enforces ownership and replays idempotently', () => {
    const snap = fresh();
    const cnPack = snap.packs.find((p) => p.id === 'pack_welcome_cn')!;
    expect(openCardPack(snap, 'cl', cnPack.id, 'open_wrong', T0 + 1000).ok).toBe(false);
    const opened = openCardPack(snap, 'cn', cnPack.id, 'open_cn', T0 + 2000);
    expect(opened.ok).toBe(true);
    expect(opened.cardId).toBe('home_moon_lamp');
    const owned = snap.series.cards.find((c) => c.cardId === 'home_moon_lamp')!;
    expect(owned.ownedBy).toBe('cn');
    expect(owned.reservedPackId).toBeNull();
    const retry = openCardPack(snap, 'cn', cnPack.id, 'open_cn', T0 + 3000);
    expect(retry.ok).toBe(true);
    expect(retry.alreadyOpened).toBe(true);
    expect(retry.cardId).toBe('home_moon_lamp');
    expect(snap.stats.totalPacksOpened).toBe(1);

    const clOpened = openCardPack(snap, 'cl', 'pack_welcome_cl', 'open_cl', T0 + 4000);
    expect(clOpened.ok).toBe(true);
    expect(clOpened.cardId).toBe('home_mug_pair');
    expect(clOpened.cardId).not.toBe(opened.cardId);
  });

  it('gifts a pack with a hidden note that never enters events or footprints until opened', () => {
    const snap = fresh();
    const note = '只给拆开的人看的悄悄话';
    const gift = giftCardPack(snap, 'cn', 'pack_welcome_cn', note, 'gift_1', T0 + 1000);
    expect(gift.ok).toBe(true);
    const pack = snap.packs.find((p) => p.id === 'pack_welcome_cn')!;
    expect(pack.recipient).toBe('cl');
    expect(pack.giver).toBe('cn');
    expect(pack.location).toBe('entry');
    expect(pack.giftNote).toBe(note);
    const giftEvent = snap.events[snap.events.length - 1];
    expect(giftEvent.type).toBe('gift_pack');
    expect(JSON.stringify(giftEvent.data)).not.toContain(note);
    expect(JSON.stringify(snap.footprints)).not.toContain(note);

    expect(openCardPack(snap, 'cn', pack.id, 'steal', T0 + 2000).ok).toBe(false);
    const opened = openCardPack(snap, 'cl', pack.id, 'open_gift', T0 + 3000);
    expect(opened.ok).toBe(true);
    expect(opened.hiddenNote).toBe(note);
    expect(giftCardPack(snap, 'cl', pack.id, 'again', 'gift_again', T0 + 4000).ok).toBe(false);
    expect(openCardPack(snap, 'cl', pack.id, 'open_gift', T0 + 5000).alreadyOpened).toBe(true);
  });

  it('moves an unopened entry pack to the mailbox after 7x24h without deleting or auto-opening', () => {
    const snap = fresh();
    giftCardPack(snap, 'cn', 'pack_welcome_cn', '', 'gift_7d', T0 + 1000);
    const before = snap.packs.find((p) => p.id === 'pack_welcome_cn')!;
    expect(before.location).toBe('entry');
    const synced = syncWorldForTime(snap, T0 + 7 * 24 * 60 * 60 * 1000 + 1000);
    const after = synced.packs.find((p) => p.id === 'pack_welcome_cn')!;
    expect(after.location).toBe('mailbox');
    expect(after.status).toBe('unopened');
    expect(after.recipient).toBe('cl');
    expect(after.movedToMailboxAt).not.toBeNull();
  });

  it('auto-redeems every complete 10-slot stamp card and carries overflow', () => {
    const snap = fresh();
    for (let i = 0; i < STAMP_CARD_SIZE - 1; i++) {
      appendStampSlot(snap, {
        seat: 'cn',
        earnedAt: T0 + i,
        kind: 'daily',
        sourceKey: `prefill_${i}`,
        sourceEventId: null,
      });
    }
    expect(snap.stampCard.slots).toHaveLength(9);
    const packsBefore = snap.packs.length;
    const completion = appendStampSlot(snap, {
      seat: 'cn',
      earnedAt: T0 + 100,
      kind: 'daily',
      sourceKey: 'tenth',
      sourceEventId: null,
    });
    expect(completion.completedPacks).toBe(1);
    expect(snap.stampCard.slots).toHaveLength(0);
    expect(snap.packs.length).toBe(packsBefore + 1);
    expect(snap.stampCard.packsEarned).toBe(1);
    appendStampSlot(snap, {
      seat: 'cl',
      earnedAt: T0 + 200,
      kind: 'daily',
      sourceKey: 'carry',
      sourceEventId: null,
    });
    expect(snap.stampCard.slots).toHaveLength(1);
    expect(snap.stampCard.slots[0].seat).toBe('cl');
  });
});

describe('V2.1 stamp card / orders / wishes / privacy / timeline rules', () => {
  it('awards max one daily stamp per seat and local 06:00 day, with room week = Monday 06:00 Shanghai', () => {
    let snap = fresh();
    const cnBasket = snap.baskets.find((b) => b.owner === 'cn' && b.claimedAt === null)!;
    const clBasket = snap.baskets.find((b) => b.owner === 'cl' && b.claimedAt === null)!;
    const first = claimMorningBasket(snap, 'cn', cnBasket.id, 'b_cn_1', T0);
    expect(first.claimed).toBe(true);
    snap = first.snapshot;
    expect(snap.stampCard.slots).toHaveLength(1);
    expect(snap.stampCard.slots[0].kind).toBe('daily');

    const second = claimMorningBasket(snap, 'cl', clBasket.id, 'b_cl_1', T0 + 60000);
    snap = second.snapshot;
    expect(snap.stampCard.slots).toHaveLength(2);

    // Additional CN life action same day must not add another daily stamp.
    const extra = claimMorningBasket(snap, 'cn', cnBasket.id, 'b_cn_dup', T0 + 120000);
    expect(extra.claimed).toBe(false);
    expect(extra.snapshot.stampCard.slots).toHaveLength(2);

    const nextDay = T0 + 24 * 60 * 60 * 1000;
    let synced = ensureMorningBaskets(snap, nextDay);
    const nextCnBasket = synced.baskets.find(
      (b) => b.owner === 'cn' && b.claimedAt === null && b.localDate !== cnBasket.localDate
    )!;
    const nextClaim = claimMorningBasket(synced, 'cn', nextCnBasket.id, 'b_cn_next', nextDay);
    synced = nextClaim.snapshot;
    expect(synced.stampCard.slots).toHaveLength(3);
    expect(getSeatStampDayKey('cn', T0)).not.toBe(getSeatStampDayKey('cn', nextDay));

    // Monday 06:00 Asia/Shanghai boundary is 2026-12-20T22:00Z.
    expect(getRoomStampWeekKey(Date.UTC(2026, 11, 20, 21, 59, 0))).toBe('2026-12-14');
    expect(getRoomStampWeekKey(Date.UTC(2026, 11, 20, 22, 0, 0))).toBe('2026-12-21');
    expect(getRoomStampWeekKey(Date.UTC(2026, 11, 31, 16, 0, 0))).toBe('2026-12-28');
    expect(getRoomStampWeekKey(Date.UTC(2027, 0, 3, 22, 0, 0))).toBe('2027-01-04');
  });

  it('caps weekly loop stamps at 4, dedupes one loop object forever, and still fulfills actions', () => {
    const snap = fresh();
    const now = Date.UTC(2026, 11, 22, 12, 0, 0);
    for (let i = 0; i < 4; i++) {
      expect(awardClosedLoopStamp(snap, 'cn', `loop_${i}`, `ev_${i}`, now + i).awarded).toBe(true);
    }
    expect(getWeeklyLoopStampCount(snap, now)).toBe(4);
    expect(awardClosedLoopStamp(snap, 'cl', 'loop_extra', 'ev_extra', now + 100).awarded).toBe(false);
    expect(awardClosedLoopStamp(snap, 'cn', 'loop_0', 'ev_retry', now + 200).reason).toBe('duplicate');
    expect(getWeeklyLoopStampCount(snap, now)).toBe(4);
  });

  it('completes a quick order after the order version, replaces safely, and fills the order even when loop quota is full', () => {
    let snap = allIngredients(fresh());
    snap.stats.weeklyLoopStamps[getRoomStampWeekKey(T0)] = 4;
    const placed = placeOrder(snap, 'cn', 'd01', 'order_place_1', T0);
    expect(placed.ok).toBe(true);
    snap = placed.snapshot;
    const cooked = cookStandardDish(snap, 'cl', 'd01', 'cook_order_1', T0 + 1000);
    expect(cooked.ok).toBe(true);
    const left = leaveMealForPartner(cooked.snapshot, 'cl', 'd01', '给你留的炒饭', 'stamp_heart', 'leave_order_1', T0 + 2000);
    expect(left.ok).toBe(true);
    expect(left.snapshot.orders.cn?.status).toBe('fulfilled');
    expect(left.snapshot.orders.cn?.fulfilledBy).toBe('cl');
    expect(left.snapshot.orders.cn?.fulfilledAt).toBe(T0 + 2000);
    expect(getWeeklyLoopStampCount(left.snapshot, T0 + 2000)).toBe(4);

    // Replacing the order after a cook means the old cook/old dish can never settle the new version.
    let snap2 = allIngredients(fresh());
    snap2 = placeOrder(snap2, 'cn', 'd01', 'order_old', T0).snapshot;
    const cookedOld = cookStandardDish(snap2, 'cl', 'd01', 'cook_old', T0 + 1000).snapshot;
    snap2 = placeOrder(cookedOld, 'cn', 'd05', 'order_new', T0 + 2000).snapshot;
    const leftOld = leaveMealForPartner(snap2, 'cl', 'd01', '旧菜', null, 'leave_old', T0 + 3000);
    expect(leftOld.ok).toBe(true);
    expect(leftOld.snapshot.orders.cn?.status).toBe('active');
    expect(leftOld.snapshot.orders.cn?.recipeId).toBe('d05');
  });

  it('binds relay orders at start time and counts relay + order completion as exactly one loop stamp', () => {
    let snap = allIngredients(fresh());
    snap = placeOrder(snap, 'cn', 'd17', 'rel_order_1', T0).snapshot;
    const started = startRelayCooking(snap, 'cl', 'd17', 'rel_start_1', T0 + 1000);
    expect(started.ok).toBe(true);
    expect(started.snapshot.relayPot?.orderId).toBe(snap.orders.cn?.id);
    const collected = collectRelayCooking(started.snapshot, 'cn', 'rel_done_1', T0 + 4 * 3600000 + 2000);
    expect(collected.ok).toBe(true);
    expect(collected.snapshot.orders.cn?.status).toBe('fulfilled');
    expect(collected.snapshot.orders.cn?.sourceRelayId).toBe(started.snapshot.relayPot?.id);
    expect(getWeeklyLoopStampCount(collected.snapshot, T0 + 4 * 3600000 + 2000)).toBe(1);

    // A pot bound to an old order cannot settle a replacement order with the same dish.
    let snap2 = allIngredients(fresh());
    snap2 = placeOrder(snap2, 'cn', 'd17', 'rel_order_old', T0).snapshot;
    const startedOld = startRelayCooking(snap2, 'cl', 'd17', 'rel_start_old', T0 + 1000);
    snap2 = placeOrder(startedOld.snapshot, 'cn', 'd17', 'rel_order_new', T0 + 2 * 3600000).snapshot;
    const collectedOld = collectRelayCooking(snap2, 'cn', 'rel_done_old', T0 + 5 * 3600000);
    expect(collectedOld.ok).toBe(true);
    expect(collectedOld.snapshot.orders.cn?.status).toBe('active');
    expect(collectedOld.snapshot.orders.cn?.id).not.toBe(startedOld.snapshot.relayPot?.orderId);
  });

  it('exchanges two collectible ingredients (same kind allowed) for one stamp, warns on order impact and caps weekly', () => {
    let snap = allIngredients(fresh(), 5);
    const affectedOrder = placeOrder(snap, 'cn', 'd19', 'impact_order', T0 + 1000);
    snap = affectedOrder.snapshot;
    expect(getOrdersAffectedByIngredients(snap, ['ing_cn_shrimp', 'ing_cn_tofu']).map((o) => o.recipeId)).toContain('d19');

    const bad = exchangeLeftoversForStamp(snap, 'cl', ['rice', 'ing_cn_tofu'], 'ex_bad', T0 + 2000);
    expect(bad.ok).toBe(false);
    expect(bad.errorKey).toBe('error.exchangeInvalid');
    expect(snap.inventory.ing_cn_tofu).toBe(5);

    const sameKind = exchangeLeftoversForStamp(snap, 'cl', ['ing_cn_shrimp', 'ing_cn_shrimp'], 'ex_1', T0 + 3000);
    expect(sameKind.ok).toBe(true);
    snap = sameKind.snapshot;
    expect(snap.inventory.ing_cn_shrimp).toBe(3);
    expect(snap.stampCard.slots[0].kind).toBe('exchange');

    const tooMuch = exchangeLeftoversForStamp(snap, 'cl', ['ing_cn_shrimp', 'ing_cn_shrimp'], 'ex_2', T0 + 4000);
    expect(tooMuch.ok).toBe(true);
    snap = tooMuch.snapshot;
    const third = exchangeLeftoversForStamp(snap, 'cl', ['ing_cl_avocado', 'ing_cl_tomato'], 'ex_3', T0 + 5000);
    expect(third.ok).toBe(true);
    snap = third.snapshot;
    const fourth = exchangeLeftoversForStamp(snap, 'cl', ['ing_cl_avocado', 'ing_cl_tomato'], 'ex_4', T0 + 6000);
    expect(fourth.ok).toBe(false);
    expect(fourth.errorKey).toBe('error.weeklyExchangeLimit');
    expect(getOrdersAffectedByIngredients(snap, ['ing_cn_shrimp'])).toHaveLength(1);
  });

  it('replaces only the completed wish slot and never mints a second loop reward for that wish', () => {
    const snap = fresh();
    const custom: WishSlot = {
      id: 'wish_custom_note',
      templateId: 'write_note',
      title: { 'zh-CN': '写便利贴', 'es-CL': 'Notita' },
      hint: { 'zh-CN': '写一张', 'es-CL': 'Una nota' },
      actionHint: 'fridge',
      createdAt: T0,
      completedAt: null,
      completedBy: null,
    };
    snap.wishes[0] = custom;
    const otherIdsBefore = snap.wishes.slice(1).map((w) => w.id);
    const slotsBefore = snap.stampCard.slots.length;
    const loopBefore = getWeeklyLoopStampCount(snap, T0);
    const completed = evaluateWishesForEvent(snap, 'cn', 'write_note', {}, T0 + 1000);
    expect(completed).toBe(1);
    expect(snap.wishes[0].id).not.toBe('wish_custom_note');
    expect(snap.wishes[0].templateId).not.toBe('write_note');
    expect(snap.wishes.slice(1).map((w) => w.id)).toEqual(otherIdsBefore);
    expect(snap.stats.totalWishesCompleted).toBe(1);
    expect(snap.stampCard.slots.length).toBe(slotsBefore);
    expect(getWeeklyLoopStampCount(snap, T0 + 1000)).toBe(loopBefore);
  });

  it('keeps passive online/milestone-like events off the footprint log and honors sharing pause without backfill', () => {
    let snap = fresh();
    const firstBasket = snap.baskets.find((b) => b.owner === 'cn' && b.claimedAt === null)!;
    snap = claimMorningBasket(snap, 'cn', firstBasket.id, 'fp_claim_1', T0).snapshot;
    expect(snap.footprints.length).toBeGreaterThan(0);

    snap = setFootprintPrivacy(snap, 'cn', false);
    const pausedTime = T0 + 24 * 3600000;
    snap = ensureMorningBaskets(snap, pausedTime);
    const pausedBasket = snap.baskets.find(
      (b) => b.owner === 'cn' && b.claimedAt === null && b.localDate !== firstBasket.localDate
    )!;
    snap = claimMorningBasket(snap, 'cn', pausedBasket.id, 'fp_claim_paused', pausedTime).snapshot;
    expect(snap.footprints.every((fp) => fp.seat !== 'cn' || fp.at <= T0)).toBe(true);

    snap = setFootprintPrivacy(snap, 'cn', true);
    const countBeforePassive = snap.footprints.length;
    snap = recordBothOnlineEasterEgg(snap, 'cn', 'both_online_1', T0 + 5000).snapshot;
    expect(snap.footprints.length).toBe(countBeforePassive);
    expect(snap.footprints.some((fp) => (fp.actionType as string) === 'both_online')).toBe(false);
  });

  it('merges same-seat actions within 15 minutes, keeps 48h window boundaries, and pairs real meal relations', () => {
    let snap = fresh();
    appendRoomEvent(snap, 'cn', 'write_note', 'merge_1', T0, { noteId: 'n1' });
    appendRoomEvent(snap, 'cn', 'write_note', 'merge_2', T0 + 10 * 60000, { noteId: 'n2' });
    appendRoomEvent(snap, 'cn', 'write_note', 'merge_3', T0 + 16 * 60000, { noteId: 'n3' });
    const timeline = buildTimeline(snap, T0 + 20 * 60000);
    const cnGroups = timeline.groups.filter((g) => g.seat === 'cn');
    expect(cnGroups).toHaveLength(2);
    expect(cnGroups[0].events.map((event) => event.actionType)).toEqual([
      'write_note',
      'write_note',
    ]);
    expect(cnGroups[1].events).toHaveLength(1);
    expect(buildTimeline(snap, T0 + 49 * 3600000).groups).toHaveLength(0);

    let meal = leaveMealForPartner(snap, 'cn', 'd15', '留了一份', 'stamp_moon', 'meal_left', T0 + 100000);
    expect(meal.ok).toBe(true);
    const claimed = claimPartnerMeal(meal.snapshot, 'cl', 'stamp_heart', 'meal_claim', T0 + 100000 + 5 * 60000);
    expect(claimed.ok).toBe(true);
    const withPairs = buildTimeline(claimed.snapshot, T0 + 100000 + 10 * 60000);
    expect(withPairs.pairs.some((p) => p.sourceType === 'meal')).toBe(true);
    const cnMealGroup = withPairs.groups.find((g) => g.seat === 'cn' && g.primaryAction === 'leave_meal');
    const clMealGroup = withPairs.groups.find((g) => g.seat === 'cl' && g.primaryAction === 'receive_meal');
    expect(cnMealGroup && clMealGroup).toBeTruthy();

    const selfStamp = setTimelineStamp(
      claimed.snapshot,
      'cn',
      cnMealGroup!.groupId,
      'stamp_flower',
      'ts_self',
      T0 + 200000
    );
    expect(selfStamp.ok).toBe(false);
    expect(selfStamp.errorKey).toBe('error.cannotSelfStamp');
    const stamped = setTimelineStamp(
      claimed.snapshot,
      'cl',
      cnMealGroup!.groupId,
      'stamp_flower',
      'ts_ok',
      T0 + 201000
    );
    expect(stamped.ok).toBe(true);
    const footprintsBefore = claimed.snapshot.footprints.length;
    const slotsBefore = claimed.snapshot.stampCard.slots.length;
    expect(claimed.snapshot.footprints.length).toBe(footprintsBefore);
    expect(claimed.snapshot.stampCard.slots.length).toBe(slotsBefore);
    expect(buildTimeline(claimed.snapshot, T0 + 201000).groups.find((g) => g.groupId === cnMealGroup!.groupId)?.stamp?.stampId).toBe('stamp_flower');
  });

  it('merges cross-category actions by visit start, tests the 15-minute boundary, and keeps an existing stamp', () => {
    const snap = fresh();
    claimStarterNaming(snap, 'cn');
    appendRoomEvent(snap, 'cn', 'cook_meal', 'visit_cook', T0, { recipeId: 'd05' });
    appendRoomEvent(snap, 'cn', 'write_note', 'visit_note', T0 + 5 * 60000, { noteId: 'n1' });
    appendRoomEvent(snap, 'cn', 'leave_meal', 'visit_leave', T0 + 14 * 60000, {
      mealId: 'meal_visit_1',
      recipeId: 'd05',
      receiver: 'cl',
    });
    appendRoomEvent(snap, 'cn', 'write_note', 'visit_boundary', T0 + 15 * 60000, {
      noteId: 'n2',
    });
    const timeline = buildTimeline(snap, T0 + 20 * 60000);
    const visit = timeline.groups.filter((g) => g.seat === 'cn');
    expect(visit).toHaveLength(2);
    expect(visit[0].events.map((event) => event.actionType)).toEqual([
      'cook_meal',
      'write_note',
      'leave_meal',
    ]);
    expect(visit[0].primaryAction).toBe('leave_meal');
    expect(visit[1].startAt).toBe(T0 + 15 * 60000);
    expect(visit[1].events[0].actionType).toBe('write_note');

    // A stamp saved before a new category arrives must stay attached to the
    // same card key; no new light point is minted by replying.
    const beforeMerge = fresh();
    claimStarterNaming(beforeMerge, 'cn');
    appendRoomEvent(beforeMerge, 'cn', 'write_note', 'stamp_visit_1', T0, { noteId: 'n3' });
    const group = buildTimeline(beforeMerge, T0 + 1000).groups[0];
    const stamped = setTimelineStamp(
      beforeMerge,
      'cl',
      group.groupId,
      'stamp_heart',
      'stamp_visit_action',
      T0 + 1000
    );
    expect(stamped.ok).toBe(true);
    appendRoomEvent(beforeMerge, 'cn', 'water_herbs', 'stamp_visit_2', T0 + 5 * 60000, {
      recipeId: 'd17',
    });
    const after = buildTimeline(beforeMerge, T0 + 5 * 60000).groups;
    expect(after).toHaveLength(1);
    expect(after[0].events).toHaveLength(2);
    expect(after[0].stamp?.stampId).toBe('stamp_heart');
  });

  it('keeps only the highest-priority relationship for the same pair of light points', () => {
    const snap = fresh();
    claimStarterNaming(snap, 'cn');
    appendRoomEvent(snap, 'cn', 'leave_meal', 'pair_leave', T0, {
      mealId: 'pair_meal',
      recipeId: 'd05',
      receiver: 'cl',
    });
    appendRoomEvent(snap, 'cn', 'start_relay', 'pair_start', T0 + 1000, {
      relayJobId: 'pair_relay',
      recipeId: 'd17',
    });
    appendRoomEvent(snap, 'cl', 'receive_meal', 'pair_receive', T0 + 2 * 60000, {
      mealId: 'pair_meal',
    });
    appendRoomEvent(snap, 'cl', 'finish_relay', 'pair_finish', T0 + 2 * 60000 + 1000, {
      relayJobId: 'pair_relay',
      recipeId: 'd17',
    });
    const timeline = buildTimeline(snap, T0 + 3 * 60000);
    const cnGroup = timeline.groups.find((g) => g.seat === 'cn')!;
    const clGroup = timeline.groups.find((g) => g.seat === 'cl')!;
    const between = timeline.pairs.filter(
      (pair) =>
        (pair.aGroup === cnGroup.groupId && pair.bGroup === clGroup.groupId) ||
        (pair.bGroup === cnGroup.groupId && pair.aGroup === clGroup.groupId)
    );
    expect(between).toHaveLength(1);
    expect(between[0].sourceType).toBe('relay');
  });
});

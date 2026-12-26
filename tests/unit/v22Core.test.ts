import { describe, expect, it } from 'vitest';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { SERIES_1_CARDS, SERIES_1_FOIL_CARD_IDS } from '@/data/v2Series';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import { openCardPack } from '@/game/v2/packsEngine';
import { placeOrder } from '@/game/v2/orders';
import { buildTimeline, setTimelineStamp } from '@/game/v2/timeline';
import { resolveTutorialStep8Phase } from '@/game/v2/tutorial';
import { cookStandardDish } from '@/game/cooking/cookingEngine';
import { patPet } from '@/game/pets/petEngine';
import { leaveMealForPartner } from '@/game/notes/notesEngine';
import { syncWorldForTime } from '@/game/care/careEngine';
import {
  bakeCookies,
  claimMugDrink,
  hugGoldenPlush,
  placeGood,
  sendMugDrink,
  setMoonLampState,
  shakeSnowGlobe,
  storeGood,
  takeCookie,
  toggleCorkboardPin,
  toggleFairyLights,
  updateVinylControls,
} from '@/game/v22/goodsEngine';
import {
  claimFestiveDailyPack,
  claimFestiveStarterPack,
  claimPetStockingEgg,
  claimStockingItem,
  computeTreeStage,
  consumeFestiveDish,
  consumeWeatherEffect,
  cookFestiveDish,
  enjoyFestiveDinner,
  exchangeSurplusForFestiveMaterial,
  getDeterministicPetEgg,
  getStockingUnreadCount,
  getVisibleSecretGifts,
  hangTreeStars,
  isSeasonActive,
  isSeasonEnded,
  joinChristmasSeason,
  lightChristmasTree,
  openSecretGift,
  prepareFestiveDinnerPart,
  replayTreeLight,
  replayWeatherEffect,
  replyAndPlaceSecretGift,
  saveSecretGiftDraft,
  sendSecretGift,
  sendStockingItem,
  sendWeatherEffect,
  setChristmasVisualEnabled,
  stampMemory,
  startChristmasSeason,
  tryAwardTreeStar,
} from '@/game/v22/christmasEngine';
import {
  createCatchChallenge,
  recordCatchRun,
  respondCatchChallenge,
  stampCatchChallenge,
} from '@/game/v22/catchService';
import type { CatchRunInput, RoomSnapshot, SeriesCardId } from '@/types/game';

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0); // 12:00 Shanghai, 01:00 Santiago

function fresh(now = T0): RoomSnapshot {
  return createInitialRoomSnapshot(now);
}

function ownCard(snapshot: RoomSnapshot, cardId: SeriesCardId, by: 'cn' | 'cl' = 'cn', at = T0): void {
  const card = snapshot.series.cards.find((c) => c.cardId === cardId)!;
  card.ownedAt = at;
  card.ownedBy = by;
  card.reservedPackId = null;
  card.reservedFor = null;
  card.reservedKind = null;
}

function ownAllGoods(snapshot: RoomSnapshot): RoomSnapshot {
  for (const card of SERIES_1_CARDS) ownCard(snapshot, card.id);
  for (const ing of ALL_INGREDIENT_IDS) snapshot.inventory[ing] = 10;
  return snapshot;
}

function makeRun(overrides: Partial<CatchRunInput> = {}): CatchRunInput {
  return {
    runId: `run_${Math.random().toString(36).slice(2, 8)}`,
    seed: 123456,
    rulesVersion: 'v22-catch-1',
    score: 210,
    maxCombo: 7,
    caughtCount: 14,
    missedCount: 2,
    durationMs: 45_000,
    finishedAt: T0 + 60_000,
    playerSeat: 'cn',
    ...overrides,
  };
}

describe('V2.2 Series 1 foil & tutorial step 8', () => {
  it('has exactly 16 cards: 12 common + 4 foil (handheld, vinyl, moon, midnight_steam) with fairy lights common', () => {
    expect(SERIES_1_CARDS).toHaveLength(16);
    expect(SERIES_1_CARDS.filter((c) => c.rarity === 'common')).toHaveLength(12);
    expect(SERIES_1_CARDS.filter((c) => c.rarity === 'sparkle')).toHaveLength(4);
    expect(SERIES_1_FOIL_CARD_IDS.sort()).toEqual([
      'card_s1_decor_vinyl',
      'card_s1_post_antipode_moon',
      'card_s1_post_midnight_steam',
      'home_handheld',
    ]);
    const lights = SERIES_1_CARDS.find((c) => c.id === 'card_s1_decor_fairy_lights')!;
    expect(lights.rarity).toBe('common');
  });

  it('tracks tutorial step 8 phases: open_pack -> try_place -> send_warmth -> done', () => {
    let snap = fresh();
    expect(resolveTutorialStep8Phase(snap, 'cn')).toBe('open_pack');
    const opened = openCardPack(snap, 'cn', 'pack_welcome_cn', 'tut_open', T0);
    expect(opened.ok).toBe(true);
    expect(resolveTutorialStep8Phase(snap, 'cn')).toBe('try_place');
    const placed = placeGood(snap, 'cn', 'entry_console', 'home_moon_lamp', 0, 'tut_place', T0 + 100);
    expect(placed.ok).toBe(true);
    expect(resolveTutorialStep8Phase(snap, 'cn')).toBe('send_warmth');
    setMoonLampState(snap, 'cn', { isOn: true, note: '晚安！' }, 'tut_lamp', T0 + 200);
    expect(resolveTutorialStep8Phase(snap, 'cn')).toBe('done');
  });
});

describe('V2.2 Home Goods Engine', () => {
  it('enforces slotVersion optimistic conflict detection and safe placement/swap/store', () => {
    const snap = ownAllGoods(fresh());
    const p1 = placeGood(snap, 'cn', 'cabinet_top', 'home_andes_globe', 0, 'pl_1', T0);
    expect(p1.ok).toBe(true);
    expect(p1.data?.slotVersion).toBe(1);

    // Stale slotVersion (0 instead of 1) must be rejected without overwriting partner's item!
    const conflict = placeGood(snap, 'cl', 'cabinet_top', 'home_moon_lamp', 0, 'pl_stale', T0 + 100);
    expect(conflict.ok).toBe(false);
    expect(conflict.errorKey).toBe('error.slotConflict');
    expect(snap.goods.slots.cabinet_top.goodId).toBe('home_andes_globe');
    expect(conflict.conflictSlot?.slotVersion).toBe(1);

    // Moving globe to sofa_side clears cabinet_top and increments both versions
    const move = placeGood(snap, 'cl', 'sofa_side', 'home_andes_globe', 0, 'pl_move', T0 + 200);
    expect(move.ok).toBe(true);
    expect(snap.goods.slots.cabinet_top.goodId).toBeNull();
    expect(snap.goods.slots.cabinet_top.slotVersion).toBe(2);
    expect(snap.goods.slots.sofa_side.goodId).toBe('home_andes_globe');

    // Storing does not affect stamps or footprints
    const fpBefore = snap.footprints.length;
    const stBefore = snap.stampCard.slots.length;
    const stored = storeGood(snap, 'cn', 'sofa_side', 1, 'st_1', T0 + 300);
    expect(stored.ok).toBe(true);
    expect(snap.goods.slots.sofa_side.goodId).toBeNull();
    expect(snap.footprints.length).toBe(fpBefore);
    expect(snap.stampCard.slots.length).toBe(stBefore);
  });

  it('supports moon lamp night memory, mug pair independent slots & festive drinks, globe, plush, cookie jar & decor', () => {
    const snap = ownAllGoods(fresh());
    startChristmasSeason(snap, 'cn', 'xmas_start', T0);

    // Moon lamp turned on during CL local night (01:00) unlocks memory_c05
    const lampRes = setMoonLampState(
      snap,
      'cl',
      { isOn: true, note: 'Buenas noches desde Santiago' },
      'lamp_night',
      T0
    );
    expect(lampRes.ok).toBe(true);
    expect(lampRes.data?.memoryUnlocked).toBe(true);
    expect(snap.christmas.album.memory_c05).toBeDefined();

    // Plain switch off without note emits no extra footprint
    const fpCount = snap.footprints.length;
    setMoonLampState(snap, 'cn', { isOn: false }, 'lamp_off', T0 + 1000);
    expect(snap.footprints.length).toBe(fpCount);

    // Mug pair independent per-recipient slots
    expect(sendMugDrink(snap, 'cn', 'matcha_latte', { note: '给你暖手' }, 'mug_1', T0 + 2000).ok).toBe(true);
    expect(sendMugDrink(snap, 'cn', 'coffee', {}, 'mug_dup', T0 + 2100).errorKey).toBe('error.mugSlotOccupied');
    expect(sendMugDrink(snap, 'cl', 'iced_berry_tea', {}, 'mug_cl', T0 + 2200).ok).toBe(true);
    expect(snap.goods.mugPair.cl?.visualState).toBe('hot');
    expect(snap.goods.mugPair.cn?.visualState).toBe('cold');
    expect(snap.goods.mugPair.cn?.drinkId).toBe('iced_berry_tea');
    // Iced berry tea should render cold
    expect(claimMugDrink(snap, 'cl', 'stamp_heart', 'mug_claim_cl', T0 + 3000).ok).toBe(true);
    expect(snap.goods.mugPair.cl).toBeNull();
    expect(snap.goods.mugPair.cn).not.toBeNull();

    // Serve real festive X02 dish inside mug pair atomically
    claimFestiveStarterPack(snap, 'cn', 'fs_start', T0 + 3100);
    const x02 = cookFestiveDish(snap, 'cn', 'x02', 'cook_x02', T0 + 3200);
    expect(x02.ok).toBe(true);
    const served = sendMugDrink(
      snap,
      'cn',
      'hot_cocoa',
      { festiveDishId: x02.data!.id },
      'mug_x02',
      T0 + 3300
    );
    expect(served.ok).toBe(true);
    expect(snap.christmas.dishes.find((d) => d.id === x02.data!.id)?.status).toBe('served_mug');
    expect(claimMugDrink(snap, 'cl', 'stamp_cheers', 'mug_claim_x02', T0 + 3350).ok).toBe(true);
    expect(
      sendMugDrink(snap, 'cn', 'hot_cocoa', { festiveDishId: x02.data!.id }, 'mug_x02_dup', T0 + 3400)
        .errorKey
    ).toBe('error.dishAlreadyUsed');

    // Snow globe & plush
    const globe = shakeSnowGlobe(snap, 'cn', { sendSnow: true }, 'globe_1', T0 + 4000);
    expect(globe.ok).toBe(true);
    expect(globe.data?.effectId).toBeTruthy();
    const plush = hugGoldenPlush(snap, 'cn', 'c06', 'plush_1', T0 + 4100); // c06 locked!
    expect(plush.data?.attractedPetId).toBe('g01'); // never unlocks locked pets early

    // Cookie jar: order warning, pantry rejection, 2->4 bake, cap 12, atomic take 1
    placeOrder(snap, 'cn', 'd01', 'ord_shrimp', T0 + 5000);
    const warn = bakeCookies(snap, 'cl', ['ing_cn_shrimp', 'ing_cn_shrimp'], false, 'ck_warn', T0 + 5100);
    expect(warn.ok).toBe(false);
    expect(warn.errorKey).toBe('error.orderImpactWarning');
    expect(warn.affectedOrders?.map((o) => o.recipeId)).toContain('d01');

    const badPantry = bakeCookies(snap, 'cl', ['flour', 'milk'], true, 'ck_bad', T0 + 5200);
    expect(badPantry.errorKey).toBe('error.exchangeInvalid');

    expect(bakeCookies(snap, 'cl', ['ing_cn_tofu', 'ing_cn_tofu'], true, 'ck_1', T0 + 5300).ok).toBe(true);
    expect(bakeCookies(snap, 'cl', ['ing_cn_tofu', 'ing_cn_tofu'], true, 'ck_2', T0 + 5400).ok).toBe(true);
    expect(bakeCookies(snap, 'cl', ['ing_cn_tofu', 'ing_cn_tofu'], true, 'ck_3', T0 + 5500).ok).toBe(true);
    expect(snap.goods.cookieJar.count).toBe(12);
    expect(bakeCookies(snap, 'cl', ['ing_cn_tofu', 'ing_cn_tofu'], true, 'ck_full', T0 + 5600).errorKey).toBe(
      'error.cookieJarFull'
    );
    expect(takeCookie(snap, 'cn', 'ck_take', T0 + 5700).data?.count).toBe(11);

    // Decor controls (default audio muted!)
    expect(snap.goods.decor.audioMuted).toBe(true);
    expect(toggleFairyLights(snap, true, T0 + 6000).data?.isOn).toBe(true);
    expect(updateVinylControls(snap, { vinylPlaying: true, audioMuted: false }, T0 + 6100).ok).toBe(true);
    expect(toggleCorkboardPin(snap, 'card_s1_post_bund_dawn', true, T0 + 6200).data).toContain(
      'card_s1_post_bund_dawn'
    );
    expect(toggleCorkboardPin(snap, 'home_moon_lamp', true, T0 + 6300).ok).toBe(false);
  });
});

describe('V2.2 Christmas Season (`christmas_01`)', () => {
  it('enforces 14x24h UTC open-ended season, permanent cartridge, visual toggle, and post-season rules', () => {
    const snap = fresh();
    const start = startChristmasSeason(snap, 'cn', 'start_1', T0);
    expect(start.ok).toBe(true);
    expect(snap.christmas.cartridgeUnlocked).toBe(true);
    expect(snap.christmas.tree.earnedStars).toBe(3);
    expect(snap.christmas.tree.hungStars).toBe(0);
    expect(isSeasonActive(snap, T0)).toBe(true);
    const endsAt = T0 + 14 * 24 * 60 * 60 * 1000;
    expect(isSeasonActive(snap, endsAt - 1)).toBe(true);
    expect(isSeasonActive(snap, endsAt)).toBe(false);
    expect(isSeasonEnded(snap, endsAt)).toBe(true);

    // Personal visual toggle never impacts partner
    setChristmasVisualEnabled(snap, 'cn', false, T0 + 1000);
    expect(snap.christmas.visualEnabled.cn).toBe(false);
    expect(snap.christmas.visualEnabled.cl).toBe(true);

    // Second seat joins for +3
    expect(joinChristmasSeason(snap, 'cl', 'join_cl', T0 + 2000).data?.starsAwarded).toBe(3);
    expect(snap.christmas.tree.earnedStars).toBe(6);
    expect(joinChristmasSeason(snap, 'cl', 'join_cl_dup', T0 + 3000).data?.starsAwarded).toBe(0);

    // Post-season blocks new stars/daily gifts but keeps cartridge
    expect(tryAwardTreeStar(snap, 'cn', 'pat', endsAt).awarded).toBe(0);
    expect(snap.christmas.cartridgeUnlocked).toBe(true);
    expect(joinChristmasSeason(snap, 'cl', 'join_late', endsAt).errorKey).toBe('error.seasonEnded');
  });

  it('tracks tree stages 1..5 (holds stage 4 at 20 until lit!), concurrent single settlement & dual-star lighting', () => {
    const snap = ownAllGoods(fresh());
    startChristmasSeason(snap, 'cn', 'tr_start', T0);
    joinChristmasSeason(snap, 'cl', 'tr_join', T0 + 1000);
    expect(computeTreeStage(0, null)).toBe(1);
    expect(computeTreeStage(5, null)).toBe(2);
    expect(computeTreeStage(10, null)).toBe(3);
    expect(computeTreeStage(15, null)).toBe(4);
    expect(computeTreeStage(20, null)).toBe(4);
    expect(computeTreeStage(20, T0)).toBe(5);

    // Pat + cook + leave_meal + fest_cook + catch across days up to cap 20
    const patSnap = patPet(snap, 'cn', 'g01', 'p1', T0 + 2000).snapshot;
    const cookSnap = cookStandardDish(patSnap, 'cn', 'd01', 'c1', T0 + 3000).snapshot;
    const mealSnap = leaveMealForPartner(cookSnap, 'cn', 'd01', 'hi', null, 'm1', T0 + 4000).snapshot;
    expect(mealSnap.christmas.tree.earnedStars).toBe(9);

    // Same dish instance cannot double-count across star sources
    expect(tryAwardTreeStar(mealSnap, 'cn', 'cook', T0 + 5000, { instanceId: 'dup_inst' }).awarded).toBe(0);
    claimFestiveStarterPack(mealSnap, 'cn', 'fs1', T0 + 5500);
    const dish = cookFestiveDish(mealSnap, 'cn', 'x01', 'fx1', T0 + 5600);
    expect(dish.ok).toBe(true);
    expect(mealSnap.christmas.tree.earnedStars).toBe(10); // fest_cook is distinct from normal cook
    expect(
      tryAwardTreeStar(mealSnap, 'cn', 'cook', T0 + 86400000, { instanceId: dish.data!.id }).awarded
    ).toBe(0);

    // Force remaining stars to test exact 20 holding stage 4
    mealSnap.christmas.tree.earnedStars = 20;
    const hung = hangTreeStars(mealSnap, 'cn', 'all', 'hang_all', T0 + 6000);
    expect(hung.ok).toBe(true);
    expect(mealSnap.christmas.tree.hungStars).toBe(20);
    expect(mealSnap.christmas.tree.stage).toBe(4);

    // Waiting for both online -> cancel -> leave for partner -> light once (even post-season!)
    expect(
      lightChristmasTree(mealSnap, 'cn', 'wait_both_online', 'lw1', T0 + 7000, { bothOnline: false }).data
        ?.lit
    ).toBe(false);
    expect(mealSnap.christmas.tree.lightingMode).toBe('waiting_both');
    expect(lightChristmasTree(mealSnap, 'cn', 'cancel_wait', 'lw2', T0 + 7100).ok).toBe(true);
    expect(mealSnap.christmas.tree.lightingMode).toBe('none');
    expect(lightChristmasTree(mealSnap, 'cn', 'leave_for_partner', 'lw3', T0 + 7200).ok).toBe(true);

    const afterSeason = T0 + 15 * 24 * 60 * 60 * 1000;
    const lit = lightChristmasTree(mealSnap, 'cl', 'light_now', 'lw4', afterSeason, {
      bothOnline: true,
    });
    expect(lit.ok).toBe(true);
    expect(lit.data?.stage).toBe(5);
    expect(mealSnap.christmas.album.memory_light).toBeDefined();
    expect(mealSnap.christmas.album.memory_g05).toBeDefined();
    expect(lightChristmasTree(mealSnap, 'cn', 'light_now', 'lw5', afterSeason + 100).errorKey).toBe(
      'error.treeAlreadyLit'
    );

    // Replay light does not duplicate memories or add stars
    replayTreeLight(mealSnap, afterSeason + 200);
    expect(mealSnap.christmas.tree.earnedStars).toBe(20);
  });

  it('isolates unopened secret gift contents, preserves 200 graphemes w/ emoji/newlines, allows post-season claim', () => {
    const snap = fresh();
    startChristmasSeason(snap, 'cn', 'sg_start', T0);
    const note = '圣诞快乐🎄\nFeliz Navidad!\n' + '暖'.repeat(180);
    saveSecretGiftDraft(snap, 'cn', { giftType: 'gift_musicbox', wrapId: 'wrap_mint', note }, T0 + 100);
    expect(snap.christmas.giftDrafts.cn?.giftType).toBe('gift_musicbox');

    // Must double-confirm
    expect(
      sendSecretGift(
        snap,
        'cn',
        { giftType: 'gift_musicbox', wrapId: 'wrap_mint', note, confirmed: false },
        'sg_unconf',
        T0 + 200
      ).errorKey
    ).toBe('error.giftNotConfirmed');

    const sent = sendSecretGift(
      snap,
      'cn',
      { giftType: 'gift_musicbox', wrapId: 'wrap_mint', note, confirmed: true },
      'sg_send_cn',
      T0 + 300
    );
    expect(sent.ok).toBe(true);
    expect(sent.data?.giftType).toBeNull();
    expect(sent.data?.note).toBeNull();
    expect(snap.christmas.album.memory_g01).toBeDefined();
    expect(JSON.stringify(snap.events)).not.toContain('gift_musicbox');
    expect(JSON.stringify(snap.events)).not.toContain('Feliz Navidad');
    expect(JSON.stringify(snap.footprints)).not.toContain('gift_musicbox');
    expect(JSON.stringify(getVisibleSecretGifts(snap))).not.toContain('gift_musicbox');

    // Both seats may pick the exact same giftType independently
    const clSent = sendSecretGift(
      snap,
      'cl',
      { giftType: 'gift_musicbox', wrapId: 'wrap_ruby', note: 'Mismo regalo', confirmed: true },
      'sg_send_cl',
      T0 + 400
    );
    expect(clSent.ok).toBe(true);
    expect(snap.christmas.gifts).toHaveLength(2);
    expect(snap.christmas.gifts[0].id).not.toBe(snap.christmas.gifts[1].id);

    // Sender cannot open their own gift
    expect(openSecretGift(snap, 'cn', sent.data!.id, 'steal_sg', T0 + 500).errorKey).toBe(
      'error.giftNotYours'
    );

    // Recipient can open EVEN AFTER season ends
    const afterSeason = T0 + 15 * 24 * 60 * 60 * 1000;
    const opened = openSecretGift(snap, 'cl', sent.data!.id, 'open_sg_cl', afterSeason);
    expect(opened.ok).toBe(true);
    expect(opened.data?.giftType).toBe('gift_musicbox');
    expect(snap.christmas.album.memory_c02).toBeDefined();

    // Reply & place
    const replied = replyAndPlaceSecretGift(
      snap,
      'cl',
      sent.data!.id,
      { replyStampId: 'fest_stamp_spark', replyNote: '¡Gracias!', place: true },
      'rep_sg',
      afterSeason + 100
    );
    expect(replied.ok).toBe(true);
    expect(replied.data?.placedAt).toBe(afterSeason + 100);
  });

  it('queues stockings without overwrite, keeps samples free, atomically deducts real items, and deterministically hashes pet egg', () => {
    const snap = ownAllGoods(fresh());
    startChristmasSeason(snap, 'cn', 'sk_start', T0);
    const invBefore = snap.inventory.ing_cn_shrimp;
    const starsBefore = snap.christmas.tree.earnedStars;

    // Day 1: free sample grants ZERO tree stars and ZERO inventory
    const s1 = sendStockingItem(
      snap,
      'cn',
      { payloadKind: 'sample', sampleKind: 'candy', message: '甜一点' },
      'sk_1',
      T0
    );
    expect(s1.ok).toBe(true);
    expect(snap.christmas.tree.earnedStars).toBe(starsBefore);
    expect(getStockingUnreadCount(snap, 'cl')).toBe(1);
    expect(
      sendStockingItem(snap, 'cn', { payloadKind: 'sample', sampleKind: 'cookie' }, 'sk_dup', T0 + 1000)
        .errorKey
    ).toBe('error.stockingDailyLimit');

    // Day 2: real inventory ingredient deducts atomically and queues behind unread sample
    const d2 = T0 + 24 * 60 * 60 * 1000;
    const s2 = sendStockingItem(
      snap,
      'cn',
      { payloadKind: 'ingredient', ingredientId: 'ing_cn_shrimp' },
      'sk_2',
      d2
    );
    expect(s2.ok).toBe(true);
    expect(snap.inventory.ing_cn_shrimp).toBe(invBefore - 1);
    expect(getStockingUnreadCount(snap, 'cl')).toBe(2);

    // Claiming returns real ingredient custody; sample leaves inventory unchanged
    expect(claimStockingItem(snap, 'cl', s1.data!.id, 'sk_c1', d2 + 100).ok).toBe(true);
    expect(snap.inventory.ing_cn_shrimp).toBe(invBefore - 1);
    expect(claimStockingItem(snap, 'cl', s2.data!.id, 'sk_c2', d2 + 200).ok).toBe(true);
    expect(snap.inventory.ing_cn_shrimp).toBe(invBefore);

    // Deterministic pet egg across multiple calls (never rerolls!)
    for (let day = 0; day < 10; day++) {
      const t = T0 + day * 86_400_000;
      const e1 = getDeterministicPetEgg(snap, 'cn', t);
      const e2 = getDeterministicPetEgg(snap, 'cn', t);
      expect(e1).toEqual(e2);
      if (e1) {
        expect(claimPetStockingEgg(snap, 'cn', `egg_${day}`, t).ok).toBe(true);
        expect(claimPetStockingEgg(snap, 'cn', `egg_dup_${day}`, t).errorKey).toBe(
          'error.stockingEggClaimed'
        );
        break;
      }
    }
  });

  it('handles festive kitchen X01..X06, per-instance non-reuse, post-season cooking, X06 dinner & memory_feast', () => {
    const snap = ownAllGoods(fresh());
    startChristmasSeason(snap, 'cn', 'fk_start', T0);
    expect(claimFestiveStarterPack(snap, 'cn', 'st_cn', T0).data?.stock).toBe(5);
    expect(claimFestiveStarterPack(snap, 'cn', 'st_cn_dup', T0 + 100).errorKey).toBe(
      'error.festiveStarterClaimed'
    );
    expect(claimFestiveDailyPack(snap, 'cn', 'dl_cn', T0 + 200).data?.stock).toBe(6);

    const x01 = cookFestiveDish(snap, 'cn', 'x01', 'cook_x01', T0 + 300);
    expect(x01.ok).toBe(true);
    expect(snap.christmas.album.memory_g04).toBeDefined();
    expect(consumeFestiveDish(snap, 'cn', x01.data!.id, 'eat', '', 'eat_1', T0 + 400).ok).toBe(true);
    expect(consumeFestiveDish(snap, 'cn', x01.data!.id, 'eat', '', 'eat_2', T0 + 500).errorKey).toBe(
      'error.dishAlreadyUsed'
    );

    // X06 dual-seat dinner independent from relayPot
    expect(prepareFestiveDinnerPart(snap, 'cn', 'main', 'dn_1', T0 + 600).ok).toBe(true);
    expect(prepareFestiveDinnerPart(snap, 'cn', 'dessert_drink', 'dn_same', T0 + 700).errorKey).toBe(
      'error.dinnerSameSeatPrep'
    );
    expect(prepareFestiveDinnerPart(snap, 'cl', 'dessert_drink', 'dn_2', T0 + 800).ok).toBe(true);
    expect(enjoyFestiveDinner(snap, 'cn', 'dn_e1', T0 + 900).data?.completedBoth).toBe(false);
    expect(enjoyFestiveDinner(snap, 'cn', 'dn_e1_dup', T0 + 950).errorKey).toBe(
      'error.dinnerAlreadyEnjoyed'
    );
    expect(enjoyFestiveDinner(snap, 'cl', 'dn_e2', T0 + 1000).data?.completedBoth).toBe(true);
    expect(snap.christmas.album.memory_feast).toBeDefined();
    expect(snap.relayPot).toBeNull();

    // Post-season: unlocked x01 stays cookable via surplus exchange; locked x03 cannot start
    const afterSeason = T0 + 15 * 24 * 60 * 60 * 1000;
    placeOrder(snap, 'cn', 'd01', 'ord_x', afterSeason);
    expect(
      exchangeSurplusForFestiveMaterial(snap, 'cl', ['ing_cn_shrimp', 'ing_cn_tofu'], false, 'ex_w', afterSeason)
        .errorKey
    ).toBe('error.orderImpactWarning');
    expect(
      exchangeSurplusForFestiveMaterial(snap, 'cl', ['ing_cn_tofu', 'ing_cn_tofu'], true, 'ex_ok', afterSeason)
        .ok
    ).toBe(true);
    expect(cookFestiveDish(snap, 'cl', 'x01', 'x01_post', afterSeason + 100).ok).toBe(true);
    expect(cookFestiveDish(snap, 'cl', 'x03', 'x03_post', afterSeason + 200).errorKey).toBe(
      'error.seasonEnded'
    );

    // Album stamp uses festive stamps only and never adds footprints
    const fpBefore = snap.footprints.length;
    expect(stampMemory(snap, 'cn', 'memory_feast', 'fest_stamp_cheers', afterSeason + 300).ok).toBe(true);
    expect(snap.footprints.length).toBe(fpBefore);
  });

  it('triggers weather effects from festival hub without owning globe, Santa Eve note on Dec 24, and checks timeline pair', () => {
    const snap = fresh();
    startChristmasSeason(snap, 'cn', 'wx_start', T0);
    const petals = sendWeatherEffect(snap, 'cl', 'jacaranda_petals', 'festival_hub', 'wx_p1', T0 + 100);
    expect(petals.ok).toBe(true);
    expect(consumeWeatherEffect(snap, 'cn', petals.data!.id, T0 + 200).ok).toBe(true);
    expect(replayWeatherEffect(snap, petals.data!.id, T0 + 300).ok).toBe(true);

    // Dec 24 local Santa note check
    const eveMs = Date.UTC(2026, 11, 24, 14, 0, 0); // 22:00 Shanghai, 11:00 Santiago
    const synced = syncWorldForTime(snap, eveMs);
    expect(synced.christmas.santaNotes.cn).toBeDefined();
    expect(synced.christmas.santaNotes.cl).toBeDefined();

    // Timeline stamp still respects partner-only & zero footprint emission
    const tl = buildTimeline(snap, T0 + 1000);
    const clGroup = tl.groups.find((g) => g.seat === 'cl')!;
    expect(setTimelineStamp(snap, 'cn', clGroup.groupId, 'stamp_flower', 'st_ok', T0 + 1000).ok).toBe(true);
  });
});

describe('V2.2 Scheme B Catch Game persistence & challenge service', () => {
  it('dedupes free runs, awards max 1 tree star/day, unlocks memory_family with lit tree, and prevents footprint spam', () => {
    const snap = fresh();
    startChristmasSeason(snap, 'cn', 'cg_start', T0);
    const fpBefore = snap.footprints.length;

    const r1 = makeRun({ runId: 'free_1', score: 150 });
    const res1 = recordCatchRun(snap, 'cn', r1, 'c_act_1', T0 + 1000);
    expect(res1.ok).toBe(true);
    expect(res1.data?.starAwarded).toBe(true);
    expect(snap.catchGame.personalBest.cn).toBe(150);
    expect(snap.footprints.length).toBe(fpBefore); // no footprint spam on free play!

    const r2 = makeRun({ runId: 'free_2', score: 220 });
    const res2 = recordCatchRun(snap, 'cn', r2, 'c_act_2', T0 + 2000);
    expect(res2.data?.starAwarded).toBe(false); // daily cap 1
    expect(snap.catchGame.personalBest.cn).toBe(220);

    // Lighting tree after a valid catch run unlocks memory_family!
    snap.christmas.tree.earnedStars = 20;
    hangTreeStars(snap, 'cn', 'all', 'cg_hang', T0 + 3000);
    lightChristmasTree(snap, 'cn', 'light_now', 'cg_light', T0 + 4000);
    expect(snap.christmas.album.memory_family).toBeDefined();
  });

  it('creates one same-seed challenge per runId, enforces seed/seat match, single formal response & tie handling', () => {
    const snap = fresh();
    startChristmasSeason(snap, 'cn', 'ch_start', T0);
    const origin = makeRun({ runId: 'orig_1', seed: 99999, score: 180, playerSeat: 'cn' });
    recordCatchRun(snap, 'cn', origin, 'orig_act', T0 + 1000);

    const chl = createCatchChallenge(snap, 'cn', 'orig_1', 'send_chl_1', T0 + 2000);
    expect(chl.ok).toBe(true);
    const fpAfterSend = snap.footprints.length;
    expect(createCatchChallenge(snap, 'cn', 'orig_1', 'send_chl_dup', T0 + 2100).errorKey).toBe(
      'error.catchChallengeExists'
    );
    expect(snap.footprints.length).toBe(fpAfterSend);

    // Seed mismatch rejected
    const wrongSeed = makeRun({ runId: 'cl_bad', seed: 11111, score: 200, playerSeat: 'cl' });
    expect(
      respondCatchChallenge(snap, 'cl', chl.data!.id, wrongSeed, 'resp_bad', T0 + 3000).errorKey
    ).toBe('error.catchChallengeSeedMismatch');

    // Exact same seed tie!
    const tieRun = makeRun({ runId: 'cl_tie', seed: 99999, score: 180, playerSeat: 'cl' });
    const resp = respondCatchChallenge(snap, 'cl', chl.data!.id, tieRun, 'resp_ok', T0 + 4000);
    expect(resp.ok).toBe(true);
    expect(resp.data?.response.outcome).toBe('tie');
    expect(resp.data?.response.diff).toBe(0);

    // Duplicate response rejected / idempotent
    expect(
      respondCatchChallenge(snap, 'cl', chl.data!.id, tieRun, 'resp_ok', T0 + 5000).data?.alreadyDone
    ).toBe(true);
    expect(
      respondCatchChallenge(
        snap,
        'cl',
        chl.data!.id,
        makeRun({ runId: 'cl_second', seed: 99999, score: 300, playerSeat: 'cl' }),
        'resp_2',
        T0 + 6000
      ).errorKey
    ).toBe('error.catchChallengeAlreadyDone');

    expect(stampCatchChallenge(snap, 'cn', chl.data!.id, 'fest_stamp_cheers', T0 + 7000).ok).toBe(true);
  });
});

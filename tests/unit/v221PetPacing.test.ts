import { describe, expect, it } from 'vitest';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { createInitialRoomSnapshot, appendRoomEvent } from '@/game/world/initialState';
import { claimStarterNaming, upgradeSnapshotCopy } from '@/game/world/migrateSnapshot';
import { cookStandardDish, startRelayCooking, collectRelayCooking } from '@/game/cooking/cookingEngine';
import { leaveMealForPartner, claimPartnerMeal } from '@/game/notes/notesEngine';
import { syncWorldForTime } from '@/game/care/careEngine';
import { patPet, renameAndMemoPet } from '@/game/pets/petEngine';
import {
  acknowledgePetMilestones,
  computePetConditionProgress,
  countAdoptedPets,
  evaluateAllCandidates,
  getGrowthBand,
  getLateNightKey,
  getPetGrowthArchive,
  interactWithVisitor,
  syncPetPacing,
  welcomeVisitorPet,
} from '@/game/pets/petPacingEngine';
import { placeOrder } from '@/game/v2/orders';
import { setFootprintPrivacy } from '@/game/v2/footprints';
import { startChristmasSeason, hangTreeStars, lightChristmasTree } from '@/game/v22/christmasEngine';
import { hugGoldenPlush } from '@/game/v22/goodsEngine';
import { SERIES_1_CARDS } from '@/data/v2Series';
import type { PetId, RoomSnapshot } from '@/types/game';

const H = 60 * 60 * 1000;
const D = 24 * H;
const T0 = Date.UTC(2026, 11, 20, 4, 0, 0); // 12:00 Shanghai, 01:00 Santiago

function freshConfirmed(now = T0, seat: 'cn' | 'cl' = 'cn'): RoomSnapshot {
  const s = createInitialRoomSnapshot(now);
  claimStarterNaming(s, seat, now);
  return s;
}

function stockAll(s: RoomSnapshot, qty = 20): RoomSnapshot {
  for (const id of ALL_INGREDIENT_IDS) s.inventory[id] = qty;
  return s;
}

describe('V2.2.1 Pet Pacing Boundaries & Invariants', () => {
  it('starts cooldown strictly on first seat confirmation (not snapshot creation) and never leaves sole G01 away', () => {
    const raw = createInitialRoomSnapshot(T0);
    expect(raw.petPacing.lastAdoptionAt).toBeNull();
    expect(raw.pets.g01.bond).toBe(15);
    raw.petPacing.candidates.c03 = { petId: 'c03', metAt: T0, metBy: 'cn' };
    raw.pets.g01.bond = 25;
    syncPetPacing(raw, T0 + 10 * D);
    expect(raw.petPacing.activeVisitor).toBeNull();

    // Sole resident G01 never goes sunbathing away even after 72h+ without care
    const after72 = syncWorldForTime(raw, T0 + 80 * H);
    expect(after72.pets.g01.isAway).toBe(false);

    // Confirming seat starts cooldown clock
    claimStarterNaming(raw, 'cl', T0 + 1000);
    expect(raw.petPacing.lastAdoptionAt).toBe(T0 + 1000);
    expect(raw.pets.g01.unlockedBy).toBe('cl');
  });

  it('proves the strict Day 73 hard lower bound when all 12 conditions are pre-met', () => {
    const s = freshConfirmed(T0, 'cn');
    // Pre-satisfy ALL 11 candidates + bond gates from Day 0
    const nonStarters: PetId[] = ['c03', 'c02', 'c01', 'g02', 'c04', 'c05', 'g03', 'g04', 'c06', 'g05', 'g06'];
    nonStarters.forEach((pid, idx) => {
      s.petPacing.candidates[pid] = { petId: pid, metAt: T0 + idx * 100, metBy: idx % 2 === 0 ? 'cn' : 'cl' };
    });
    // Seed 5 pets' bond threshold later via adopting; initially G01 >= 60
    s.pets.g01.bond = 65;

    const arrivalDays: number[] = [1];
    let now = T0;
    const expectedIntervalsHours = [48, 96, 96, 96, 168, 168, 168, 168, 240, 240, 240];

    for (let i = 0; i < expectedIntervalsHours.length; i++) {
      const ivH = expectedIntervalsHours[i];
      const nextT = now + ivH * H;

      // Ensure 1ms before T cannot welcome even if visitor is already visiting with both interactions
      syncPetPacing(s, nextT - 36 * H);
      expect(s.petPacing.activeVisitor).not.toBeNull();
      const vPet = s.petPacing.activeVisitor!.petId;
      expect(s.petPacing.activeVisitor!.stage).toBe('trace');

      // 24h after trace -> visiting
      syncPetPacing(s, nextT - 12 * H);
      expect(s.petPacing.activeVisitor!.stage).toBe('visiting');
      interactWithVisitor(s, 'cn', vPet, 'greet', `ig_cn_${i}`, nextT - 12 * H + 10);
      interactWithVisitor(s, 'cl', vPet, 'offer_water', `ig_cl_${i}`, nextT - 12 * H + 20);

      // -1ms before T: STILL NOT readyToWelcome!
      syncPetPacing(s, nextT - 1);
      expect(s.petPacing.activeVisitor!.stage).toBe('visiting');
      expect(welcomeVisitorPet(s, 'cn', vPet, `wel_early_${i}`, nextT - 1).ok).toBe(false);

      // At exact T: readyToWelcome & welcome succeeds
      syncPetPacing(s, nextT);
      expect(s.petPacing.activeVisitor!.stage).toBe('ready_to_welcome');
      const welcomed = welcomeVisitorPet(s, 'cl', vPet, `wel_ok_${i}`, nextT);
      expect(welcomed.ok).toBe(true);
      // Verify naming right stayed locked to attractedBy, NOT stolen by clicker 'cl'!
      expect(s.pets[vPet].unlockedBy).toBe(s.petPacing.pastVisitors[vPet]!.attractedBy);
      expect(s.pets[vPet].welcomedBy).toBe('cl');
      expect(s.pets[vPet].bond).toBe(0);

      // Keep bond gate healthy for tier 2 (3>=20) and tier 3 (5>=60)
      if (countAdoptedPets(s) <= 5) s.pets[vPet].bond = 65;

      now = nextT;
      arrivalDays.push(Math.round((now - T0) / D) + 1);
    }

    expect(countAdoptedPets(s)).toBe(12);
    expect(arrivalDays).toEqual([1, 3, 7, 11, 15, 22, 29, 36, 43, 53, 63, 73]);
  });

  it('enforces tier bond gates at 4->5 (3 pets >= 20) and 8->9 (5 pets >= 60)', () => {
    const s = freshConfirmed(T0, 'cn');
    for (const pid of ['c01', 'c02', 'c03', 'g02'] as PetId[]) {
      s.pets[pid].unlockedAt = T0;
      s.pets[pid].bond = 10;
    }
    s.pets.g01.bond = 25;
    s.petPacing.lastAdoptionAt = T0;
    s.petPacing.totalAdopted = 5;
    s.petPacing.candidates.c04 = { petId: 'c04', metAt: T0, metBy: 'cn' };

    syncPetPacing(s, T0 + 200 * H);
    expect(s.petPacing.activeVisitor).toBeNull(); // Only 1 pet >= 20, needs 3!

    s.pets.c01.bond = 20;
    s.pets.c02.bond = 20;
    syncPetPacing(s, T0 + 200 * H + 1000);
    expect(s.petPacing.activeVisitor?.petId).toBe('c04');

    // Tier 3 gate: 9 adopted needs 5 pets >= 60
    const s2 = freshConfirmed(T0, 'cn');
    for (const pid of ['c01', 'c02', 'c03', 'g02', 'c04', 'c05', 'g03', 'g04'] as PetId[]) {
      s2.pets[pid].unlockedAt = T0;
      s2.pets[pid].bond = 60;
    }
    s2.pets.g01.bond = 59;
    s2.pets.c01.bond = 59;
    s2.pets.c02.bond = 59;
    s2.pets.c03.bond = 59;
    s2.pets.g02.bond = 59;
    // Currently only 4 pets >= 60 (c04, c05, g03, g04)
    s2.petPacing.lastAdoptionAt = T0;
    s2.petPacing.totalAdopted = 9;
    s2.petPacing.candidates.c06 = { petId: 'c06', metAt: T0, metBy: 'cn' };
    syncPetPacing(s2, T0 + 300 * H);
    expect(s2.petPacing.activeVisitor).toBeNull();

    s2.pets.g01.bond = 60;
    syncPetPacing(s2, T0 + 300 * H + 1000);
    expect(s2.petPacing.activeVisitor?.petId).toBe('c06');
  });

  it('handles 30-day offline reconnect without backfilling or chaining multiple visitors', () => {
    const s = freshConfirmed(T0, 'cn');
    s.pets.g01.bond = 25;
    s.petPacing.candidates.c03 = { petId: 'c03', metAt: T0, metBy: 'cn' };
    s.petPacing.candidates.c02 = { petId: 'c02', metAt: T0 + 1000, metBy: 'cl' };

    syncPetPacing(s, T0 + 30 * D);
    expect(countAdoptedPets(s)).toBe(1);
    expect(s.petPacing.activeVisitor?.petId).toBe('c03');
    expect(s.petPacing.activeVisitor?.stage).toBe('trace'); // Starts at trace, never auto-adopts!
  });

  it('dedupes C05 late nights across midnight (23:30 / 00:30 same night), 05:00 boundary & Chile DST', () => {
    // Shanghai 2026-12-26 23:20 = 15:20Z, 2026-12-27 00:40 = 16:40Z, 2026-12-27 05:00 = 21:00Z
    expect(getLateNightKey('cn', Date.UTC(2026, 11, 26, 15, 20))).toBe('cn:2026-12-26');
    expect(getLateNightKey('cn', Date.UTC(2026, 11, 26, 16, 40))).toBe('cn:2026-12-26');
    expect(getLateNightKey('cn', Date.UTC(2026, 11, 26, 20, 59))).toBe('cn:2026-12-26');
    expect(getLateNightKey('cn', Date.UTC(2026, 11, 26, 21, 0))).toBeNull();

    // Chile spring-forward DST transition (Sep 2026): Santiago moves UTC-4 -> UTC-3 on Sep 6 00:00
    // 2026-09-05 23:30 CLT (UTC-4) = 2026-09-06T03:30Z
    expect(getLateNightKey('cl', Date.UTC(2026, 8, 6, 3, 30))).toBe('cl:2026-09-05');
    // 2026-09-06 01:30 CLST (UTC-3) = 2026-09-06T04:30Z -> still belongs to night of Sep 5!
    expect(getLateNightKey('cl', Date.UTC(2026, 8, 6, 4, 30))).toBe('cl:2026-09-05');
    // 2026-09-06 05:00 CLST (UTC-3) = 2026-09-06T08:00Z -> excluded!
    expect(getLateNightKey('cl', Date.UTC(2026, 8, 6, 8, 0))).toBeNull();
  });

  it('tracks G06 mutual help without double-counting an order tied to a meal or relay', () => {
    let s = stockAll(freshConfirmed(T0, 'cn'));
    s = placeOrder(s, 'cl', 'd01', 'o1', T0).snapshot;
    s = cookStandardDish(s, 'cn', 'd01', 'ck1', T0 + 1000).snapshot;
    const left = leaveMealForPartner(s, 'cn', 'd01', 'hi', null, 'lm1', T0 + 2000);
    s = left.snapshot;
    expect(s.orders.cl?.status).toBe('fulfilled');
    expect(s.petPacing.counters.fulfilledOrderIds).toHaveLength(1);
    expect(s.petPacing.counters.mutualHelpKeys).toHaveLength(1);

    // Partner claiming THAT same meal advances G04 but must NOT double-count G06 mutual help!
    s = claimPartnerMeal(s, 'cl', null, 'cm1', T0 + 3000).snapshot;
    expect(s.petPacing.counters.claimedLeftMealIds).toHaveLength(1);
    expect(s.petPacing.counters.mutualHelpKeys).toHaveLength(1);

    // Relay bound to an order also counts as exactly 1 mutual help
    s = placeOrder(s, 'cn', 'd17', 'o2', T0 + 4000).snapshot;
    s = startRelayCooking(s, 'cl', 'd17', 'rs1', T0 + 5000).snapshot;
    s = collectRelayCooking(s, 'cn', 'rc1', T0 + 5 * H).snapshot;
    expect(s.petPacing.counters.fulfilledOrderIds).toHaveLength(2);
    expect(s.petPacing.counters.completedRelayIds).toHaveLength(1);
    expect(s.petPacing.counters.mutualHelpKeys).toHaveLength(2);
  });

  it('supports solo visitor fallback after 24h, same-seat 2-tab dedup, stale-button protection & privacy', () => {
    const s = freshConfirmed(T0, 'cn');
    s.pets.g01.bond = 25;
    s.petPacing.candidates.c03 = { petId: 'c03', metAt: T0, metBy: 'cn' };
    syncPetPacing(s, T0 + 12 * H); // T=48h, T-36h=12h
    syncPetPacing(s, T0 + 36 * H); // visiting
    expect(s.petPacing.activeVisitor?.stage).toBe('visiting');

    // Same seat interacting twice does NOT count as both seats!
    interactWithVisitor(s, 'cn', 'c03', 'greet', 'same_1', T0 + 36 * H);
    interactWithVisitor(s, 'cn', 'c03', 'offer_water', 'same_2', T0 + 36 * H + 5000);
    syncPetPacing(s, T0 + 48 * H);
    expect(s.petPacing.activeVisitor?.stage).toBe('visiting'); // only 12h since cn's first interaction

    // After 24h since cn's first interaction AND >= T -> readyToWelcome!
    syncPetPacing(s, T0 + 60 * H);
    expect(s.petPacing.activeVisitor?.stage).toBe('ready_to_welcome');

    // Wrong/expired expectedPetId button cannot adopt another pet
    expect(welcomeVisitorPet(s, 'cl', 'c02', 'wrong_btn', T0 + 60 * H).errorKey).toBe(
      'error.visitorChanged'
    );

    // Pause sharing prevents visitor interaction footprint
    setFootprintPrivacy(s, 'cl', false);
    const fpBefore = s.footprints.length;
    interactWithVisitor(s, 'cl', 'c03', 'gentle_pat', 'priv_int', T0 + 60 * H + 100);
    expect(s.footprints.length).toBe(fpBefore);

    // Double welcome race: first wins, second gets visitorAlreadyWelcomed
    const w1 = welcomeVisitorPet(s, 'cl', 'c03', 'race_1', T0 + 60 * H + 200);
    const w2 = welcomeVisitorPet(s, 'cn', 'c03', 'race_2', T0 + 60 * H + 250);
    expect(w1.ok).toBe(true);
    expect(w2.ok).toBe(false);
    expect(w2.errorKey).toBe('error.visitorAlreadyWelcomed');
    // Naming owner stayed locked to cn (attractedBy), welcomedBy is cl!
    expect(s.pets.c03.unlockedBy).toBe('cn');
    expect(s.pets.c03.welcomedBy).toBe('cl');

    // Naming rights check
    const attempted = renameAndMemoPet(s, 'cl', 'c03', '抢名字', 'hi', 'rn_cl', T0 + 60 * H + 300);
    expect(attempted.pets.c03.customName).toBeNull();
    const valid = renameAndMemoPet(attempted, 'cn', 'c03', '芝麻', '好乖', 'rn_cn', T0 + 60 * H + 400);
    expect(valid.pets.c03.customName).toBe('芝麻');
  });

  it('truncates shared +8 daily bond cap cleanly, awards single keepsake at 99->100, and keeps Christmas star working at bond 100', () => {
    let s = stockAll(freshConfirmed(T0, 'cn'));
    startChristmasSeason(s, 'cn', 'xm_s', T0);
    s.pets.g01.bond = 99;

    const p1 = patPet(s, 'cn', 'g01', 'p_99_100', T0 + 1000);
    expect(p1.bondGain).toBe(1);
    expect(p1.keepsakeUnlocked).toBe(true);
    expect(p1.snapshot.pets.g01.bond).toBe(100);
    expect(p1.snapshot.collectibles.filter((c) => c.id === 'pet_gift_g01')).toHaveLength(1);

    // Repeating pat on bond 100 next day awards 0 bond, NO duplicate keepsake, YES Christmas tree star!
    const nextDay = T0 + D;
    const starsBefore = p1.snapshot.christmas.tree.earnedStars;
    const p2 = patPet(p1.snapshot, 'cn', 'g01', 'p_max_next', nextDay);
    expect(p2.bondGain).toBe(0);
    expect(p2.capReason).toBe('max_bond');
    expect(p2.keepsakeUnlocked).toBe(false);
    expect(p2.snapshot.christmas.tree.earnedStars).toBe(starsBefore + 1);

    // Growth bands & archive milestones
    expect(getGrowthBand(0).id).toBe('newcomer');
    expect(getGrowthBand(20).id).toBe('familiar');
    expect(getGrowthBand(40).id).toBe('fond');
    expect(getGrowthBand(60).id).toBe('close');
    expect(getGrowthBand(80).id).toBe('family');
    expect(getGrowthBand(100).id).toBe('forever');

    const arch = getPetGrowthArchive(p2.snapshot, 'g01', T0 + 10 * D);
    syncPetPacing(p2.snapshot, T0 + 10 * D);
    expect(p2.snapshot.petPacing.milestones.some((m) => m.key === 'g01:day7')).toBe(true);
    expect(p2.snapshot.petPacing.milestones.some((m) => m.key === 'g01:max_bond')).toBe(true);
    expect(acknowledgePetMilestones(p2.snapshot, 'ack_1', T0 + 10 * D)).toBe(true);
    expect(p2.snapshot.petPacing.pendingMilestoneNoticeKeys).toHaveLength(0);
    expect(arch.adopted).toBe(true);
  });

  it('prevents Christmas portraits, plush attraction, and lighting the tree from unlocking normal pets early', () => {
    const s = freshConfirmed(T0, 'cn');
    for (const card of SERIES_1_CARDS) {
      const c = s.series.cards.find((x) => x.cardId === card.id)!;
      c.ownedAt = T0;
      c.ownedBy = 'cn';
    }
    startChristmasSeason(s, 'cn', 'xm1', T0);
    s.christmas.tree.earnedStars = 20;
    hangTreeStars(s, 'cn', 'all', 'xh', T0 + 1000);
    lightChristmasTree(s, 'cn', 'light_now', 'xl', T0 + 2000);
    expect(s.christmas.album.memory_g05).toBeDefined();
    expect(s.pets.g05.unlockedAt).toBeNull(); // Visitor portrait never unlocks Samoyed!

    const plush = hugGoldenPlush(s, 'cn', 'c06', 'pl_1', T0 + 3000);
    expect(plush.data?.attractedPetId).toBe('g01');
    expect(s.pets.c06.unlockedAt).toBeNull();
  });

  it('migrates V2.2 saves idempotently to schemaVersion 4 without re-locking pets or double-counting', () => {
    const raw = createInitialRoomSnapshot(T0);
    raw.schemaVersion = 3;
    raw.pets.c01.unlockedAt = T0 + 1000;
    raw.pets.c01.unlockedBy = 'cn';
    raw.pets.c01.customName = '小暹';
    raw.pets.c01.bond = 55;
    raw.recipes.d01 = { recipeId: 'd01', unlockedAt: T0, unlockedBy: 'cn', cookCount: 2 };
    raw.recipes.d02 = { recipeId: 'd02', unlockedAt: T0, unlockedBy: 'cn', cookCount: 1 };
    const withoutPacing = { ...raw } as unknown as Record<string, unknown>;
    delete withoutPacing.petPacing;

    const first = upgradeSnapshotCopy(withoutPacing, T0 + 5000);
    expect(first.ok).toBe(true);
    const snap = first.snapshot!;
    expect(snap.schemaVersion).toBe(4);
    expect(snap.pets.c01.unlockedAt).toBe(T0 + 1000);
    expect(snap.pets.c01.customName).toBe('小暹');
    expect(snap.pets.c01.bond).toBe(55);
    expect(snap.petPacing.totalAdopted).toBe(2);
    expect(snap.petPacing.counters.hotDishCount).toBe(3);
    expect(snap.petPacing.counters.dailyCnRecipes.sort()).toEqual(['d01', 'd02']);
    expect(snap.petPacing.counters.dachshundDishCount).toBe(1);

    // Repeat upgrade is 100% idempotent (zero double-counting!)
    const second = upgradeSnapshotCopy(snap, T0 + 6000);
    expect(second.ok).toBe(true);
    expect(second.snapshot!.petPacing.counters.hotDishCount).toBe(3);
    expect(second.snapshot!.petPacing.totalAdopted).toBe(2);
    expect(computePetConditionProgress(second.snapshot!, 'c01').current).toBe(2);

    // Full 12-pet legacy save keeps visitor loop stopped
    for (const pid of Object.keys(snap.pets) as PetId[]) {
      snap.pets[pid].unlockedAt = T0;
    }
    syncPetPacing(snap, T0 + 10 * D);
    expect(snap.petPacing.activeVisitor).toBeNull();
    expect(snap.petPacing.totalAdopted).toBe(12);
    // Cleanly keep unused import helper referenced
    appendRoomEvent(snap, 'cn', 'enter_home', 'e_noop', T0 + 10 * D);
    evaluateAllCandidates(snap, 'cn', T0 + 10 * D);
  });
});

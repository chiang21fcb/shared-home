import { describe, expect, it } from 'vitest';
import { PET_PACING_CONFIG } from '@/data/config';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { RECIPES, RECIPE_IDS } from '@/data/recipes';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import { claimStarterNaming } from '@/game/world/migrateSnapshot';
import {
  canCookRecipe,
  collectRelayCooking,
  cookStandardDish,
  matchRecipeByIngredients,
  startRelayCooking,
  syncRelayPotStatus,
} from '@/game/cooking/cookingEngine';
import { feedPetWithDish, patPet } from '@/game/pets/petEngine';
import { computePetConditionProgress } from '@/game/pets/petPacingEngine';
import { leaveMealForPartner } from '@/game/notes/notesEngine';

describe('20 Recipes, Relay Slow Cooker & V2.2.1 Cumulative Pet Pacing', () => {
  it('defines all 20 recipes including 4-ingredient D19 and matches every ingredient set', () => {
    expect(RECIPE_IDS.length).toBe(20);
    expect(RECIPES.d19.ingredients).toEqual([
      'ing_cn_shrimp',
      'ing_cn_tofu',
      'ing_cl_salmon',
      'ing_sp_driedfish',
    ]);

    for (const id of RECIPE_IDS) {
      const def = RECIPES[id];
      const reversed = [...def.ingredients].reverse();
      expect(matchRecipeByIngredients(reversed, def.isRelay)).toBe(id);
    }
  });

  it('deducts ingredients atomically, never creates negative inventory, and NEVER unlocks 3 cats on a single D01', () => {
    const now = Date.UTC(2026, 11, 20, 4, 0, 0);
    const snap = createInitialRoomSnapshot(now);
    claimStarterNaming(snap, 'cn', now);
    expect(canCookRecipe(snap.inventory, 'd15')).toBe(false);
    const fail = cookStandardDish(snap, 'cn', 'd15', 'act_fail', now);
    expect(fail.ok).toBe(false);
    expect(fail.snapshot.inventory.ing_cn_matcha).toBe(0);

    // D01 needs shrimp (starter has 1)
    const ok = cookStandardDish(snap, 'cn', 'd01', 'act_d01', now);
    expect(ok.ok).toBe(true);
    expect(ok.isFirstDiscovery).toBe(true);
    expect(ok.snapshot.inventory.ing_cn_shrimp).toBe(0);
    expect(ok.snapshot.recipes.d01?.cookCount).toBe(1);
    expect(ok.newlyUnlockedPets).toHaveLength(0);

    // V2.2.1: zero immediate adoptions from cooking D01! Only cumulative progress advances.
    expect(ok.snapshot.pets.c01.unlockedAt).toBeNull();
    expect(ok.snapshot.pets.c02.unlockedAt).toBeNull();
    expect(ok.snapshot.pets.c03.unlockedAt).toBeNull();
    expect(computePetConditionProgress(ok.snapshot, 'c01').current).toBe(1);
    expect(computePetConditionProgress(ok.snapshot, 'c02').current).toBe(1);
    expect(ok.snapshot.petPacing.counters.hotDishCount).toBe(1);
    expect(ok.snapshot.petPacing.counters.dailyCnRecipes).toEqual(['d01']);
  });

  it('enforces relay slow cooker rules: never burns, no self-collect, no double collect, and accumulates progress instead of instant C06/G05 unlocks', () => {
    const t0 = Date.UTC(2026, 11, 20, 4, 0, 0);
    const snap = createInitialRoomSnapshot(t0);
    claimStarterNaming(snap, 'cn', t0);
    for (const id of ALL_INGREDIENT_IDS) snap.inventory[id] = 3;

    const started = startRelayCooking(snap, 'cn', 'd17', 'act_rel_start', t0);
    expect(started.ok).toBe(true);
    expect(started.snapshot.relayPot?.status).toBe('cooking');

    const busy = startRelayCooking(started.snapshot, 'cl', 'd18', 'act_rel_busy', t0 + 1000);
    expect(busy.ok).toBe(false);

    const early = collectRelayCooking(started.snapshot, 'cl', 'act_rel_early', t0 + 60 * 60 * 1000);
    expect(early.ok).toBe(false);

    // After 48 hours: transitions cleanly to warming (NEVER burns or expires!)
    const tLater = t0 + 48 * 60 * 60 * 1000;
    const warming = syncRelayPotStatus(started.snapshot, tLater);
    expect(warming.relayPot?.status).toBe('warming');

    // Initiator CN CANNOT collect own relay
    const selfCollect = collectRelayCooking(warming, 'cn', 'act_rel_self', tLater);
    expect(selfCollect.ok).toBe(false);
    expect(selfCollect.errorKey).toBe('error.cannotSelfCollect');

    // Partner CL collects cleanly -> unlocks first_relay milestone, advances C06/G05/G06 counters, ZERO instant pet unlocks!
    const done = collectRelayCooking(warming, 'cl', 'act_rel_done', tLater);
    expect(done.ok).toBe(true);
    expect(done.flavorTone).toBe('waited');
    expect(done.milestoneUnlocked).toBe(true);
    expect(done.snapshot.collectibles.some((c) => c.id === 'first_relay')).toBe(true);
    expect(done.newlyUnlockedPets).toHaveLength(0);
    expect(done.snapshot.pets.c06.unlockedAt).toBeNull();
    expect(done.snapshot.pets.g05.unlockedAt).toBeNull();
    expect(done.snapshot.petPacing.counters.completedRelayIds).toHaveLength(1);
    expect(done.snapshot.petPacing.counters.completedRelayD17Count).toBe(1);
    expect(done.snapshot.petPacing.counters.mutualHelpKeys).toHaveLength(1);

    const dup = collectRelayCooking(done.snapshot, 'cl', 'act_rel_dup', tLater + 1000);
    expect(dup.ok).toBe(false);
    expect(done.snapshot.stats.totalRelaysCompleted).toBe(1);
  });

  it('tracks late-night meal progress for C05 without immediate unlock and enforces V2.2.1 bond caps + turn bonus + pity gift', () => {
    // 23:30 Shanghai = 15:30 UTC
    const lateNightCn = Date.UTC(2026, 11, 20, 15, 30, 0);
    let snap = createInitialRoomSnapshot(lateNightCn);
    claimStarterNaming(snap, 'cn', lateNightCn);
    expect(snap.pets.g01.bond).toBe(PET_PACING_CONFIG.starterBond);

    const left = leaveMealForPartner(snap, 'cn', 'd15', '晚安呀', 'stamp_moon', 'act_late_meal', lateNightCn);
    expect(left.ok).toBe(true);
    expect(left.snapshot.pets.c05.unlockedAt).toBeNull();
    expect(left.snapshot.petPacing.counters.lateNightKeys).toEqual(['cn:2026-12-20']);
    snap = left.snapshot;

    // Patting cap: max 2 effective pats * +1 = +2 per seat per day!
    for (let i = 0; i < 10; i++) {
      snap = patPet(snap, 'cn', 'g01', `pat_${i}`, lateNightCn + i * 1000).snapshot;
    }
    expect(snap.pets.g01.bond).toBe(
      PET_PACING_CONFIG.starterBond +
        PET_PACING_CONFIG.patDailyEffectiveCapPerSeat * PET_PACING_CONFIG.patBondGain
    );

    // Turn-taking feed bonus: CN feeds (+2) then CL feeds (+2 +1 alternating = +3)
    const f1 = feedPetWithDish(snap, 'cn', 'g01', 'd01', 'feed_1', lateNightCn + 20000);
    expect(f1.hadTurnBonus).toBe(false);
    expect(f1.bondGain).toBe(4); // d01 IS favorite for g01: +2 base +2 fav = +4!
    const f2 = feedPetWithDish(f1.snapshot, 'cl', 'g01', 'd01', 'feed_2', lateNightCn + 30000);
    expect(f2.hadTurnBonus).toBe(true);
    // Shared cap today is 8! Already earned: 2 (pats) + 4 (f1) = 6 -> f2 truncated to 2!
    expect(f2.bondGain).toBe(2);
    expect(f2.snapshot.pets.g01.bond).toBe(PET_PACING_CONFIG.starterBond + 8);

    // Over-cap repeat feed same day gives 0 bond, no drop, no attribution flip
    const over = feedPetWithDish(f2.snapshot, 'cn', 'g01', 'd01', 'feed_over', lateNightCn + 40000);
    expect(over.bondGain).toBe(0);
    expect(over.capReason).toBe('seat_cap');
    expect(over.droppedIngredient).toBeNull();

    // Pity counter guarantees at least 1 rare pet gift within 4 within-cap feeds
    let cur = f2.snapshot;
    let totalDropped = (f1.droppedIngredient ? 1 : 0) + (f2.droppedIngredient ? 1 : 0);
    for (let k = 0; k < 4; k++) {
      const r = feedPetWithDish(
        cur,
        k % 2 === 0 ? 'cn' : 'cl',
        'g01',
        'd01',
        `feed_pity_${k}`,
        lateNightCn + (k + 4) * 86400000
      );
      cur = r.snapshot;
      if (r.droppedIngredient) totalDropped += 1;
    }
    expect(totalDropped).toBeGreaterThanOrEqual(1);
  });
});

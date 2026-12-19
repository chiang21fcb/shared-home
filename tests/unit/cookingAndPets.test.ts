import { describe, expect, it } from 'vitest';
import { GAME_BALANCE } from '@/data/config';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { RECIPES, RECIPE_IDS } from '@/data/recipes';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import {
  canCookRecipe,
  collectRelayCooking,
  cookStandardDish,
  matchRecipeByIngredients,
  startRelayCooking,
  syncRelayPotStatus,
} from '@/game/cooking/cookingEngine';
import { feedPetWithDish, patPet } from '@/game/pets/petEngine';
import { leaveMealForPartner } from '@/game/notes/notesEngine';

describe('20 Recipes, Relay Slow Cooker & 12-Pet Progression', () => {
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

  it('deducts ingredients atomically and never creates negative inventory', () => {
    const now = Date.UTC(2026, 11, 20, 4, 0, 0);
    const snap = createInitialRoomSnapshot(now);
    // D15 needs matcha + cheese (initially 0)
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
    // Hot Chinese dish unlocks C01 (Siamese), C02 (Orange), C03 (Tuxedo)!
    expect(ok.snapshot.pets.c01.unlockedAt).not.toBeNull();
    expect(ok.snapshot.pets.c02.unlockedAt).not.toBeNull();
    expect(ok.snapshot.pets.c03.unlockedAt).not.toBeNull();
  });

  it('enforces relay slow cooker rules: never burns, initiator cannot self-collect, no double collect', () => {
    const t0 = Date.UTC(2026, 11, 20, 4, 0, 0);
    const snap = createInitialRoomSnapshot(t0);
    for (const id of ALL_INGREDIENT_IDS) snap.inventory[id] = 3;

    // CN starts D17 Cazuela relay
    const started = startRelayCooking(snap, 'cn', 'd17', 'act_rel_start', t0);
    expect(started.ok).toBe(true);
    expect(started.snapshot.relayPot?.status).toBe('cooking');

    // Cannot start a second relay pot while occupied
    const busy = startRelayCooking(started.snapshot, 'cl', 'd18', 'act_rel_busy', t0 + 1000);
    expect(busy.ok).toBe(false);

    // Early collect fails before 4h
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

    // Partner CL collects cleanly -> unlocks first_relay milestone + C06 + G05!
    const done = collectRelayCooking(warming, 'cl', 'act_rel_done', tLater);
    expect(done.ok).toBe(true);
    expect(done.flavorTone).toBe('waited');
    expect(done.milestoneUnlocked).toBe(true);
    expect(done.snapshot.collectibles.some((c) => c.id === 'first_relay')).toBe(true);
    expect(done.snapshot.pets.c06.unlockedAt).not.toBeNull();
    expect(done.snapshot.pets.g05.unlockedAt).not.toBeNull();

    // Duplicate collect MUST fail
    const dup = collectRelayCooking(done.snapshot, 'cl', 'act_rel_dup', tLater + 1000);
    expect(dup.ok).toBe(false);
    expect(done.snapshot.stats.totalRelaysCompleted).toBe(1);
  });

  it('unlocks Black Cat C05 on late-night left meal and enforces fair bond caps + turn bonus + pity gift', () => {
    // 23:30 Shanghai = 15:30 UTC
    const lateNightCn = Date.UTC(2026, 11, 20, 15, 30, 0);
    let snap = createInitialRoomSnapshot(lateNightCn);

    // Leaving meal at CN late night unlocks Black Cat C05
    const left = leaveMealForPartner(snap, 'cn', 'd15', '晚安呀', 'stamp_moon', 'act_late_meal', lateNightCn);
    expect(left.ok).toBe(true);
    expect(left.snapshot.pets.c05.unlockedAt).not.toBeNull();
    snap = left.snapshot;

    // Patting cap prevents single-player spamming to max bond
    for (let i = 0; i < 10; i++) {
      snap = patPet(snap, 'cn', 'g01', `pat_${i}`, lateNightCn + i * 1000).snapshot;
    }
    // Starter bond 10 + 3 capped pats * 2 = 16
    expect(snap.pets.g01.bond).toBe(10 + GAME_BALANCE.petDailyPatBondCap * GAME_BALANCE.petPatBondGain);

    // Turn-taking feed bonus: CN feeds then CL feeds
    const f1 = feedPetWithDish(snap, 'cn', 'g01', 'd01', 'feed_1', lateNightCn + 20000);
    expect(f1.hadTurnBonus).toBe(false);
    const f2 = feedPetWithDish(f1.snapshot, 'cl', 'g01', 'd01', 'feed_2', lateNightCn + 30000);
    expect(f2.hadTurnBonus).toBe(true);
    expect(f2.bondGain).toBeGreaterThan(f1.bondGain);

    // Pity counter guarantees at least 1 rare pet gift within 4 feeds
    let cur = f2.snapshot;
    let totalDropped = (f1.droppedIngredient ? 1 : 0) + (f2.droppedIngredient ? 1 : 0);
    for (let k = 0; k < 4; k++) {
      const r = feedPetWithDish(cur, k % 2 === 0 ? 'cn' : 'cl', 'g01', 'd01', `feed_pity_${k}`, lateNightCn + (k + 4) * 86400000);
      cur = r.snapshot;
      if (r.droppedIngredient) totalDropped += 1;
    }
    expect(totalDropped).toBeGreaterThanOrEqual(1);
  });
});

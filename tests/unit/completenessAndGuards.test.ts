import { describe, expect, it } from 'vitest';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import { leaveMealForPartner, claimPartnerMeal, postRoomNote } from '@/game/notes/notesEngine';
import { feedPetWithDish, patPet } from '@/game/pets/petEngine';
import { PETS, PET_IDS } from '@/data/pets';
import { RECIPES, RECIPE_IDS } from '@/data/recipes';
import { INGREDIENTS, ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { STAMP_LIST } from '@/data/stamps';
import { ASSET_MANIFEST, getAssetMeta, getPetPoseMeta } from '@/data/assets';
import { zhCN } from '@/i18n/zh-CN/messages';
import { esCL } from '@/i18n/es-CL/messages';

describe('Bilateral Meals, 12 Pet Keepsakes, Assets & i18n Completeness', () => {
  it('supports independent bilateral left-meal slots without overwriting an unclaimed meal', () => {
    const t0 = Date.UTC(2026, 6, 15, 12, 0, 0);
    let snap = createInitialRoomSnapshot(t0);

    // CN leaves D15 for CL
    const r1 = leaveMealForPartner(snap, 'cn', 'd15', '晚安蛋糕', 'stamp_moon', 'lm_1', t0);
    expect(r1.ok).toBe(true);
    snap = r1.snapshot;
    expect(snap.leftMeals.cl?.recipeId).toBe('d15');
    expect(snap.leftMeals.cn).toBeNull();

    // CN trying to overwrite CL's still-unclaimed meal must be rejected
    const rOverwrite = leaveMealForPartner(snap, 'cn', 'd01', '覆盖测试', null, 'lm_2', t0 + 1000);
    expect(rOverwrite.ok).toBe(false);
    expect(rOverwrite.snapshot.leftMeals.cl?.recipeId).toBe('d15');

    // Meanwhile CL CAN simultaneously leave D05 for CN!
    const r2 = leaveMealForPartner(
      snap,
      'cl',
      'd05',
      'Buen día con palta',
      'stamp_sun',
      'lm_3',
      t0 + 2000
    );
    expect(r2.ok).toBe(true);
    snap = r2.snapshot;
    expect(snap.leftMeals.cl?.recipeId).toBe('d15');
    expect(snap.leftMeals.cn?.recipeId).toBe('d05');

    // CL claims their meal & sends back a flower stamp; CN's incoming meal stays intact!
    const claimed = claimPartnerMeal(snap, 'cl', 'stamp_flower', 'cm_1', t0 + 5000);
    expect(claimed.ok).toBe(true);
    expect(claimed.snapshot.leftMeals.cl).toBeNull();
    expect(claimed.snapshot.leftMeals.cn?.recipeId).toBe('d05');
  });

  it('enforces max 80 char note safety, collar note targeting, and keeps 12 pet keepsakes unique', () => {
    const t0 = Date.UTC(2026, 6, 15, 12, 0, 0);
    let snap = createInitialRoomSnapshot(t0);

    const longText = 'A'.repeat(120);
    const res = postRoomNote(snap, 'cn', 'collar', longText, 'stamp_paw', 'g01', 'note_len', t0);
    expect(res.ok).toBe(true);
    snap = res.snapshot;
    const saved = snap.notes[snap.notes.length - 1];
    expect(saved.content.length).toBeLessThanOrEqual(80);
    expect(saved.petId).toBe('g01');

    // Verify all 12 pets have distinct keepsake titles & unique shelf slots (4..15)
    expect(PET_IDS).toHaveLength(12);
    const slots = new Set(PET_IDS.map((pid) => PETS[pid].keepsake.shelfSlot));
    const zhTitles = new Set(PET_IDS.map((pid) => PETS[pid].keepsake.title['zh-CN']));
    const esTitles = new Set(PET_IDS.map((pid) => PETS[pid].keepsake.title['es-CL']));
    expect(slots.size).toBe(12);
    expect(zhTitles.size).toBe(12);
    expect(esTitles.size).toBe(12);
  });

  it('caps daily pat bond gain to prevent rapid single-player grinding while rewarding turn-taking feeds', () => {
    const t0 = Date.UTC(2026, 6, 15, 12, 0, 0);
    let snap = createInitialRoomSnapshot(t0);
    const startBond = snap.pets.g01.bond;

    let totalPatGain = 0;
    for (let i = 0; i < 20; i++) {
      const r = patPet(snap, 'cn', 'g01', `pat_${i}`, t0 + i * 1000);
      snap = r.snapshot;
      totalPatGain += r.bondGain;
    }
    expect(totalPatGain).toBeGreaterThan(0);
    expect(totalPatGain).toBeLessThanOrEqual(12);
    expect(snap.pets.g01.bond).toBe(startBond + totalPatGain);

    // Alternating feed from CL grants turn-taking bonus!
    const f1 = feedPetWithDish(snap, 'cn', 'g01', 'd01', 'feed_1', t0 + 30000);
    const f2 = feedPetWithDish(f1.snapshot, 'cl', 'g01', 'd01', 'feed_2', t0 + 40000);
    expect(f2.hadTurnBonus).toBe(true);
    expect(f2.bondGain).toBeGreaterThan(f1.bondGain);
  });

  it('verifies manifest completeness (110 WebPs, 36 pet poses, 20 recipes, 16 ingredients, 8 stamps, full zh-CN/es-CL parity)', () => {
    expect(ASSET_MANIFEST.total).toBe(110);
    expect(ASSET_MANIFEST.assets).toHaveLength(110);
    expect(RECIPE_IDS).toHaveLength(20);
    expect(ALL_INGREDIENT_IDS).toHaveLength(16);
    expect(STAMP_LIST).toHaveLength(8);

    // Every single pet has idle, sleep, happy poses in manifest
    for (const pid of PET_IDS) {
      for (const pose of ['idle', 'sleep', 'happy'] as const) {
        const meta = getPetPoseMeta(pid, pose);
        expect(meta.width).toBe(512);
        expect(meta.height).toBe(512);
        expect(meta.visibleBoundingBox.height).toBeGreaterThan(100);
      }
    }

    // Every recipe's dish asset & ingredient assets resolve in ASSET_MANIFEST
    for (const rId of RECIPE_IDS) {
      const recipe = RECIPES[rId];
      expect(getAssetMeta(recipe.dishAssetId).path).toMatch(/\.webp$/);
      for (const ing of recipe.ingredients) {
        expect(INGREDIENTS[ing]).toBeDefined();
        expect(getAssetMeta(ing).path).toMatch(/\.webp$/);
      }
    }

    // All 8 stamps resolve in manifest with non-empty es-CL strings
    for (const st of STAMP_LIST) {
      expect(getAssetMeta(st.id).path).toMatch(/\.webp$/);
      expect(st.name['es-CL'].length).toBeGreaterThan(0);
    }

    // Exact 1:1 translation key parity between zh-CN and es-CL
    const zhKeys = Object.keys(zhCN).sort();
    const esKeys = Object.keys(esCL).sort();
    expect(esKeys).toEqual(zhKeys);
    for (const k of zhKeys) {
      expect(
        esCL[k as keyof typeof esCL].trim().length,
        `Empty es-CL translation for ${k}`
      ).toBeGreaterThan(0);
    }
  });
});

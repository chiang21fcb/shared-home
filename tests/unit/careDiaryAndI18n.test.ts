import { describe, expect, it } from 'vitest';
import { ASSET_MANIFEST } from '@/data/assets';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { zhCN } from '@/i18n/zh-CN/messages';
import { esCL } from '@/i18n/es-CL/messages';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import {
  checkRescueAfterRecall,
  cleanDustBunny,
  computeCareStage,
  syncWorldForTime,
  waterKitchenHerbs,
} from '@/game/care/careEngine';
import { cookStandardDish, startRelayCooking, collectRelayCooking } from '@/game/cooking/cookingEngine';
import { leaveMealForPartner, postRoomNote } from '@/game/notes/notesEngine';
import { buildPetDiaryReport, selectUnreadPartnerEvents } from '@/game/diary/diaryEngine';

describe('Care & Rescue, Asynchronous Pet Diary, I18n Parity & Asset Manifest Integrity', () => {
  it('progresses gently through 24h / 48h / 72h+ care stages without killing pets, recalls with hot dish, and completes teammate rescue', () => {
    const t0 = Date.UTC(2026, 11, 10, 4, 0, 0);
    let snap = createInitialRoomSnapshot(t0);
    for (const id of ALL_INGREDIENT_IDS) snap.inventory[id] = 4;

    // Seed C02 (greedy cat) as an already-adopted household resident to verify 24/48/72h+ care stages.
    // (In V2.2.1 a single D01 must NOT directly unlock C02!)
    const afterOneDish = cookStandardDish(snap, 'cn', 'd01', 'init_cook', t0).snapshot;
    expect(afterOneDish.pets.c02.unlockedAt).toBeNull();
    snap = afterOneDish;
    snap.pets.c02.unlockedAt = t0;
    snap.pets.c02.unlockedBy = 'cn';
    snap.pets.c02.bond = 10;
    snap.pets.c02.stage = 1;
    snap.petPacing.totalAdopted = 2;
    const bondBefore = snap.pets.c02.bond;

    // 25 hours unattended -> Stage 2: dust bunny + thirsty herbs (NOT away yet)
    const t25 = t0 + 25 * 3600000;
    snap = syncWorldForTime(snap, t25);
    expect(computeCareStage(snap, t25)).toBe('mild_mess');
    expect(snap.care.dustBunnies.length).toBeGreaterThanOrEqual(1);
    expect(snap.care.herbStatus).toBe('thirsty');

    // 50 hours unattended -> Stage 3: greedy pet visits neighbor + paw note on sofa
    const t50 = t0 + 50 * 3600000;
    snap = syncWorldForTime(snap, t50);
    expect(computeCareStage(snap, t50)).toBe('away_sunbathing');
    expect(snap.pets.c02.isAway).toBe(true);
    expect(snap.care.pawNoteActive).toBe(true);

    // 100 hours unattended -> NEVER kills pets or deducts bond/codex!
    const t100 = t0 + 100 * 3600000;
    snap = syncWorldForTime(snap, t100);
    expect(snap.pets.c02.unlockedAt).not.toBeNull();
    expect(snap.pets.c02.bond).toBe(bondBefore);

    // Partner CL starts rescue: cleaning dust alone does NOT wipe thirsty herbs or paw note!
    for (const dust of [...snap.care.dustBunnies]) {
      const res = cleanDustBunny(snap, 'cl', dust.id, `clean_${dust.id}`, t100 + 1000);
      snap = res.snapshot;
      expect(res.rescueTriggered).toBe(false);
    }
    expect(snap.care.herbStatus).toBe('thirsty');
    expect(snap.care.pawNoteActive).toBe(true);

    // Water herbs -> still away pet left
    const watered = waterKitchenHerbs(snap, 'cl', 'water_1', t100 + 2000);
    snap = watered.snapshot;
    expect(watered.rescueTriggered).toBe(false);

    // Cook a hot dish -> recalls away pet + finishes teammate rescue!
    const cooked = cookStandardDish(snap, 'cl', 'd05', 'recall_hot', t100 + 3000);
    expect(cooked.recalledPets).toContain('c02');
    const rescued = checkRescueAfterRecall(cooked.snapshot, 'cl', 'finish_rescue', t100 + 3500);
    expect(rescued.rescueTriggered).toBe(true);
    expect(rescued.milestoneUnlocked).toBe(true);
    expect(rescued.snapshot.care.rescueNote.active).toBe(true);
    expect(rescued.snapshot.collectibles.some((c) => c.id === 'first_rescue')).toBe(true);

    // Completing a relay advances G06 mutual-help cumulative progress (rescue + relay = 2/12)
    // and must NOT instantly unlock G06!
    const relStart = startRelayCooking(rescued.snapshot, 'cn', 'd18', 'rel_bc_s', t100 + 5000);
    const relDone = collectRelayCooking(relStart.snapshot, 'cl', 'rel_bc_e', t100 + 5 * 3600000);
    expect(relDone.snapshot.pets.g06.unlockedAt).toBeNull();
    expect(relDone.snapshot.petPacing.counters.mutualHelpKeys).toHaveLength(2);
  });

  it('builds truthful pet-voice diary strictly from unread partner events with priority, dedup, and per-player read cursor', () => {
    const t0 = Date.UTC(2026, 11, 20, 4, 0, 0);
    let snap = createInitialRoomSnapshot(t0);

    // Zero partner events -> NEVER fabricates partner action
    const emptyDiary = buildPetDiaryReport(snap, 'cn', 'zh-CN');
    expect(emptyDiary.hasPartnerEvents).toBe(false);

    // Partner CL posts two fridge notes + leaves a meal (higher priority!)
    snap = postRoomNote(snap, 'cl', 'fridge', '第一张纸条', 'stamp_flower', null, 'n1', t0 + 1000).snapshot;
    snap = postRoomNote(snap, 'cl', 'fridge', '第二张纸条', 'stamp_flower', null, 'n2', t0 + 2000).snapshot;
    snap = leaveMealForPartner(snap, 'cl', 'd15', '早安抹茶蛋糕', 'stamp_sun', 'm1', t0 + 3000).snapshot;

    const unreadForCn = selectUnreadPartnerEvents(snap, 'cn');
    expect(unreadForCn.length).toBeLessThanOrEqual(2);
    expect(unreadForCn[0].type).toBe('leave_meal');

    const diaryCn = buildPetDiaryReport(snap, 'cn', 'zh-CN');
    const diaryEs = buildPetDiaryReport(snap, 'cn', 'es-CL');
    expect(diaryCn.hasPartnerEvents).toBe(true);
    expect(diaryCn.lines.length).toBeGreaterThanOrEqual(2);
    expect(diaryCn.lines.length).toBeLessThanOrEqual(3);
    expect(diaryEs.lines.join(' ')).toContain('Tarta vasca');

    // Marking CN's read cursor clears CN's unread diary without affecting CL
    snap.members.cn.lastReadEventId = diaryCn.latestEventId;
    expect(selectUnreadPartnerEvents(snap, 'cn').length).toBe(0);
  });

  it('guarantees 100% zh-CN and es-CL translation key & placeholder parity', () => {
    const zhKeys = Object.keys(zhCN).sort();
    const esKeys = Object.keys(esCL).sort();
    expect(esKeys).toEqual(zhKeys);

    const placeholderRe = /\{[a-zA-Z0-9_]+\}/g;
    for (const key of zhKeys as Array<keyof typeof zhCN>) {
      expect(zhCN[key].trim().length).toBeGreaterThan(0);
      expect(esCL[key].trim().length).toBeGreaterThan(0);
      const zhParams = (zhCN[key].match(placeholderRe) ?? []).sort();
      const esParams = (esCL[key].match(placeholderRe) ?? []).sort();
      expect(esParams, `Placeholder mismatch for key "${key}"`).toEqual(zhParams);
    }
  });

  it('verifies V2.1 asset manifest completeness (128 + 12 assets, 36 pets with valid ground anchors & scales)', () => {
    expect(ASSET_MANIFEST.total).toBe(128);
    expect(ASSET_MANIFEST.assets.length).toBe(128);
    expect(ASSET_MANIFEST.layeredTotal).toBe(12);
    expect(ASSET_MANIFEST.layeredAssets?.length).toBe(12);
    const pets = ASSET_MANIFEST.assets.filter((a) => a.category === 'pets');
    expect(pets.length).toBe(36);
    for (const p of pets) {
      expect(p.anchorY).toBeGreaterThan(0.5);
      expect(p.anchorY).toBeLessThanOrEqual(1.0);
      expect(p.scaleGroup).toBeTruthy();
    }
    expect(ASSET_MANIFEST.assets.filter((a) => a.category === 'accessories').length).toBe(6);
    expect(ASSET_MANIFEST.assets.filter((a) => a.category === 'cards').length).toBe(10);
    expect(ASSET_MANIFEST.assets.filter((a) => a.category === 'v21').length).toBe(2);
  });
});

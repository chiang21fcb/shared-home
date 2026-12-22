import { GAME_BALANCE } from '@/data/config';
import { MILESTONES } from '@/data/achievements';
import { PETS, PET_IDS } from '@/data/pets';
import { RECIPES } from '@/data/recipes';
import { RARE_PET_INGREDIENTS } from '@/data/ingredients';
import { getLocalTimeSnapshot, getWorldTimeSnapshot } from '@/services/time/gameClock';
import type {
  IngredientId,
  Locale,
  MilestoneId,
  PetId,
  PlayerId,
  RecipeId,
  RoomSnapshot,
} from '@/types/game';
import {
  appendRoomEvent,
  cloneSnapshot,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';

export function getPetDisplayName(
  petId: PetId,
  snapshot: RoomSnapshot,
  locale: Locale
): string {
  const custom = snapshot.pets[petId]?.customName?.trim();
  if (custom) return custom;
  return PETS[petId].breedName[locale];
}

export function grantMilestoneIfNew(
  snapshot: RoomSnapshot,
  milestoneId: MilestoneId,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): boolean {
  if (snapshot.collectibles.some((c) => c.id === milestoneId)) {
    return false;
  }
  const def = MILESTONES[milestoneId];
  snapshot.collectibles.push({
    id: milestoneId,
    sourceType: 'milestone',
    sourceId: milestoneId,
    assetId: def.assetId,
    obtainedAt: nowMs,
    shelfSlot: def.shelfSlot,
    title: def.title,
    story: def.story,
  });
  appendRoomEvent(snapshot, actor, 'unlock_milestone', `${actionId}_ms_${milestoneId}`, nowMs, {
    milestoneId,
    assetId: def.assetId,
  });
  return true;
}

function grantPetKeepsakeIfReady(
  snapshot: RoomSnapshot,
  petId: PetId,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): boolean {
  const progress = snapshot.pets[petId];
  if (!progress || progress.bond < GAME_BALANCE.petMaxBond || progress.giftUnlockedAt !== null) {
    return false;
  }
  progress.stage = 2;
  progress.giftUnlockedAt = nowMs;
  const def = PETS[petId];
  const colId = `pet_gift_${petId}`;
  if (!snapshot.collectibles.some((c) => c.id === colId)) {
    snapshot.collectibles.push({
      id: colId,
      sourceType: 'pet_gift',
      sourceId: petId,
      assetId: def.keepsake.assetId,
      obtainedAt: nowMs,
      shelfSlot: def.keepsake.shelfSlot,
      title: def.keepsake.title,
      story: def.keepsake.story,
      petId,
    });
  }
  appendRoomEvent(snapshot, actor, 'pet_gift', `${actionId}_ks_${petId}`, nowMs, {
    petId,
    keepsakeId: colId,
    assetId: def.keepsake.assetId,
  });
  return true;
}

export interface PetUnlockContext {
  collectedBasket?: boolean;
  cookedRecipeId?: RecipeId;
  leftMealAtLateNight?: boolean;
  completedRelayRecipeId?: RecipeId;
  completedRescue?: boolean;
}

/**
 * Evaluates all 12 pets' 3-tier arrival rules strictly matching the product spec.
 * Mutates `snapshot` in place (called inside cloned transaction helpers).
 */
export function evaluatePetUnlocks(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  nowMs: number,
  ctx: PetUnlockContext
): PetId[] {
  const world = getWorldTimeSnapshot(actor, nowMs);
  const unlockedNow: PetId[] = [];

  const tryUnlock = (petId: PetId, cond: boolean) => {
    if (!cond) return;
    const p = snapshot.pets[petId];
    if (!p || p.unlockedAt !== null) return;
    p.unlockedAt = nowMs;
    p.stage = 1;
    p.bond = Math.max(p.bond, 5);
    unlockedNow.push(petId);
    appendRoomEvent(snapshot, actor, 'pet_arrived', `arrive_${petId}_${nowMs}`, nowMs, {
      petId,
    });
  };

  const cooked = ctx.cookedRecipeId ? RECIPES[ctx.cookedRecipeId] : null;
  const relayRecipe = ctx.completedRelayRecipeId ? RECIPES[ctx.completedRelayRecipeId] : null;

  // Tier 1: Early regulars
  // G01: starter (already unlocked)
  tryUnlock('c02', Boolean(cooked && cooked.isHotDish));
  tryUnlock(
    'c03',
    Boolean(
      ctx.collectedBasket ||
        (cooked && (cooked.category === 'daily_cn' || cooked.category === 'daily_cl'))
    )
  );
  tryUnlock(
    'c01',
    Boolean(
      cooked &&
        (cooked.category === 'daily_cn' ||
          cooked.ingredients.includes('ing_cn_matcha'))
    )
  );
  tryUnlock(
    'g02',
    Boolean(
      (cooked && (cooked.id === 'd02' || cooked.id === 'd07' || cooked.id === 'd08')) ||
        relayRecipe?.id === 'd18'
    )
  );

  // Tier 2: Flavor & timezone difference
  tryUnlock(
    'c04',
    Boolean(
      world.viewer.isDaylight &&
        cooked &&
        cooked.category === 'fusion' &&
        (cooked.ingredients.includes('ing_cl_salmon') ||
          cooked.ingredients.includes('ing_cl_avocado'))
    )
  );
  tryUnlock('c05', Boolean(ctx.leftMealAtLateNight));
  tryUnlock(
    'g03',
    Boolean(
      cooked &&
        (cooked.id === 'd11' || cooked.id === 'd09' || cooked.category === 'fusion')
    )
  );
  tryUnlock(
    'g04',
    Boolean(
      (world.cl.isDaylight || world.isSunsetConvergence) &&
        cooked &&
        cooked.category === 'fusion'
    )
  );

  // Tier 3: Dual-player bond finale
  tryUnlock('c06', snapshot.stats.totalRelaysCompleted >= 1 || Boolean(relayRecipe));
  tryUnlock(
    'g05',
    Boolean(relayRecipe && (relayRecipe.id === 'd17' || relayRecipe.id === 'd19'))
  );
  tryUnlock(
    'g06',
    snapshot.stats.totalRelaysCompleted >= 1 && snapshot.stats.totalRescuesCompleted >= 1
  );

  return unlockedNow;
}

/**
 * Selects 3~5 currently present pets on 1F (or fewer if <3 unlocked — never unlocks early!).
 * Uses a gentle 2-hour seeded rotation combined with day/night bias & recent care.
 */
export function selectActiveRoomPets(
  snapshot: RoomSnapshot,
  viewerId: PlayerId,
  nowMs: number,
  forcedPetIds?: PetId[] | null
): PetId[] {
  if (forcedPetIds && forcedPetIds.length > 0) {
    return forcedPetIds.filter((id) => !snapshot.pets[id]?.isAway).slice(0, 5);
  }

  const available = PET_IDS.filter((id) => {
    const p = snapshot.pets[id];
    return p && p.unlockedAt !== null && !p.isAway;
  });

  if (available.length <= 5) {
    return available;
  }

  const world = getWorldTimeSnapshot(viewerId, nowMs);
  const timeBucket = Math.floor(nowMs / (2 * 60 * 60 * 1000)); // gently rotates every 2 hours

  const scored = available.map((petId, idx) => {
    const def = PETS[petId];
    const prog = snapshot.pets[petId];
    let score = 10;

    // Day/night/sunset personality bias
    if (def.activityBias === 'night' && !world.viewer.isDaylight) score += 7;
    if (def.activityBias === 'day' && world.viewer.isDaylight) score += 7;
    if (def.activityBias === 'sunset' && world.isSunsetConvergence) score += 9;

    // Recently fed pet loves hanging around
    if (prog.lastFedAt && nowMs - prog.lastFedAt < 6 * 60 * 60 * 1000) score += 6;

    // Attracting dish bonus
    if (
      snapshot.attractingDish &&
      def.favoriteRecipes.includes(snapshot.attractingDish.recipeId)
    ) {
      score += 8;
    }

    // Active relay pot attracts British Blue & Samoyed
    if (snapshot.relayPot && snapshot.relayPot.status !== 'collected') {
      if (petId === 'c06' || petId === 'g05') score += 6;
    }

    // G01 loyal guardian boost
    if (petId === 'g01') score += 3;

    // Gentle deterministic rotation hash
    const rotHash = ((timeBucket * 31 + idx * 17 + petId.charCodeAt(2) * 13) % 100) / 10;
    score += rotHash;

    return { petId, score };
  });

  scored.sort((a, b) => b.score - a.score);
  // Target 4 pets normally, 5 if 7+ pets unlocked
  const targetCount = available.length >= 8 ? 5 : 4;
  return scored.slice(0, targetCount).map((s) => s.petId);
}

export interface PatPetResult {
  snapshot: RoomSnapshot;
  bondGain: number;
  keepsakeUnlocked: boolean;
}

export function patPet(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  petId: PetId,
  actionId: string,
  nowMs: number
): PatPetResult {
  const prog = snapshot.pets[petId];
  if (!prog || prog.unlockedAt === null || prog.isAway) {
    return { snapshot, bondGain: 0, keepsakeUnlocked: false };
  }

  const next = cloneSnapshot(snapshot);
  const p = next.pets[petId];
  const localDate = getLocalTimeSnapshot(actor, nowMs).localDate;
  const key = `${actor}:${localDate}`;
  const todayPats = p.dailyPatCounts[key] ?? 0;

  let bondGain = 0;
  let keepsakeUnlocked = false;
  if (todayPats < GAME_BALANCE.petDailyPatBondCap && p.bond < GAME_BALANCE.petMaxBond) {
    bondGain = GAME_BALANCE.petPatBondGain;
    p.bond = Math.min(GAME_BALANCE.petMaxBond, p.bond + bondGain);
    p.dailyPatCounts[key] = todayPats + 1;
    keepsakeUnlocked = grantPetKeepsakeIfReady(next, petId, actor, actionId, nowMs);
    next.stateVersion += 1;
    next.updatedAt = nowMs;
  }

  return { snapshot: next, bondGain, keepsakeUnlocked };
}

export interface FeedPetResult {
  snapshot: RoomSnapshot;
  bondGain: number;
  hadTurnBonus: boolean;
  isFavorite: boolean;
  droppedIngredient: IngredientId | null;
  keepsakeUnlocked: boolean;
}

export function feedPetWithDish(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  petId: PetId,
  recipeId: RecipeId,
  actionId: string,
  nowMs: number
): FeedPetResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return {
      snapshot,
      bondGain: 0,
      hadTurnBonus: false,
      isFavorite: false,
      droppedIngredient: null,
      keepsakeUnlocked: false,
    };
  }
  const prog = snapshot.pets[petId];
  if (!prog || prog.unlockedAt === null) {
    return {
      snapshot,
      bondGain: 0,
      hadTurnBonus: false,
      isFavorite: false,
      droppedIngredient: null,
      keepsakeUnlocked: false,
    };
  }

  const next = cloneSnapshot(snapshot);
  const p = next.pets[petId];
  const def = PETS[petId];
  const localDate = getLocalTimeSnapshot(actor, nowMs).localDate;
  const key = `${actor}:${localDate}`;
  const todayFeeds = p.dailyFeedCounts[key] ?? 0;

  const isFavorite = def.favoriteRecipes.includes(recipeId);
  const hadTurnBonus = p.lastCaredBy !== null && p.lastCaredBy !== actor;

  let bondGain = 0;
  if (todayFeeds < GAME_BALANCE.petFeedDailyCap) {
    bondGain =
      GAME_BALANCE.petFeedBaseBond +
      (isFavorite ? GAME_BALANCE.petFeedFavoriteBonus : 0) +
      (hadTurnBonus ? GAME_BALANCE.petTurnTakingBonus : 0);
    p.bond = Math.min(GAME_BALANCE.petMaxBond, p.bond + bondGain);
    p.dailyFeedCounts[key] = todayFeeds + 1;
  }

  p.lastFedAt = nowMs;
  p.lastCaredBy = actor;
  next.care.lastCareAt = nowMs;

  // Pet rare-item return gift with deterministic pity so no recipe is ever soft-locked
  let droppedIngredient: IngredientId | null = null;
  next.stats.petGiftPityCounter += 1;
  const pseudoRoll = ((nowMs % 997) + next.stateVersion * 73) % 100 / 100;
  if (
    next.stats.petGiftPityCounter >= GAME_BALANCE.petGiftPityThreshold ||
    pseudoRoll < GAME_BALANCE.petGiftDropChance
  ) {
    next.stats.petGiftPityCounter = 0;
    // Prefer lowest-stock rare pet ingredient, biasing slightly toward this pet's signature gift
    const lowest = [...RARE_PET_INGREDIENTS].sort(
      (a, b) => (next.inventory[a] ?? 0) - (next.inventory[b] ?? 0)
    )[0];
    droppedIngredient =
      (next.inventory[def.preferredGiftIngredient] ?? 0) <= (next.inventory[lowest] ?? 0)
        ? def.preferredGiftIngredient
        : lowest;
    next.inventory[droppedIngredient] = (next.inventory[droppedIngredient] ?? 0) + 1;
  }

  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'feed_pet', actionId, nowMs, {
    petId,
    recipeId,
    bondGain,
    hadTurnBonus,
    droppedIngredient,
  });

  if (droppedIngredient) {
    appendRoomEvent(next, actor, 'pet_gift', `${actionId}_drop`, nowMs, {
      petId,
      ingredientId: droppedIngredient,
    });
  }

  const keepsakeUnlocked = grantPetKeepsakeIfReady(next, petId, actor, actionId, nowMs);
  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    snapshot: next,
    bondGain,
    hadTurnBonus,
    isFavorite,
    droppedIngredient,
    keepsakeUnlocked,
  };
}

export function renameAndMemoPet(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  petId: PetId,
  customName: string,
  memo: string,
  actionId: string,
  nowMs: number
): RoomSnapshot {
  const prog = snapshot.pets[petId];
  if (!prog || prog.unlockedAt === null) return snapshot;

  const next = cloneSnapshot(snapshot);
  const p = next.pets[petId];
  const cleanName = Array.from(customName.trim()).slice(0, 20).join('');
  const cleanMemo = Array.from(memo.trim()).slice(0, 80).join('');

  const nameChanged = (cleanName || null) !== p.customName;
  p.customName = cleanName || null;
  p.memo = cleanMemo;
  if (nameChanged) {
    p.renamedBy = actor;
    p.renamedAt = nowMs;
    appendRoomEvent(next, actor, 'pet_renamed', actionId, nowMs, {
      petId,
      newName: cleanName,
    });
  }

  recordProcessedAction(next, actionId);
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return next;
}

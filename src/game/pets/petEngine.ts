import { GAME_BALANCE, PET_PACING_CONFIG } from '@/data/config';
import { MILESTONES } from '@/data/achievements';
import { PETS, PET_IDS } from '@/data/pets';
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
import { tryAwardTreeStar } from '@/game/v22/christmasEngine';
import {
  addSharedDailyBondEarned,
  evaluateAllCandidates,
  getSharedDailyBondEarned,
  grantPetMilestoneIfNew,
  syncPetMilestones,
} from '@/game/pets/petPacingEngine';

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
  grantPetMilestoneIfNew(snapshot, petId, 'max_bond', nowMs);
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
 * V2.2.1: Gameplay actions NEVER directly write `unlockedAt` or emit `pet_arrived`!
 * All attraction progress flows through `petPacingEngine` cumulative counters + visitor loop.
 * Kept as a thin delegate so legacy callers only evaluate candidate eligibility.
 */
export function evaluatePetUnlocks(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  nowMs: number,
  _ctx: PetUnlockContext
): PetId[] {
  evaluateAllCandidates(snapshot, actor, nowMs);
  return [];
}

/**
 * Selects 3~5 currently present adopted pets on 1F (or fewer if <3 adopted — never unlocks early
 * and never includes active visitors!).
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
  const timeBucket = Math.floor(nowMs / (2 * 60 * 60 * 1000));

  const scored = available.map((petId, idx) => {
    const def = PETS[petId];
    const prog = snapshot.pets[petId];
    let score = 10;

    // Newly welcomed family members linger visibly for their first 72h.
    if (prog.unlockedAt !== null && nowMs - prog.unlockedAt < 72 * 3600_000) score += 12;

    if (def.activityBias === 'night' && !world.viewer.isDaylight) score += 7;
    if (def.activityBias === 'day' && world.viewer.isDaylight) score += 7;
    if (def.activityBias === 'sunset' && world.isSunsetConvergence) score += 9;

    if (prog.lastFedAt && nowMs - prog.lastFedAt < 6 * 60 * 60 * 1000) score += 6;

    if (
      snapshot.attractingDish &&
      def.favoriteRecipes.includes(snapshot.attractingDish.recipeId)
    ) {
      score += 8;
    }

    if (snapshot.relayPot && snapshot.relayPot.status !== 'collected') {
      if (petId === 'c06' || petId === 'g05') score += 6;
    }

    if (petId === 'g01') score += 3;

    const rotHash = ((timeBucket * 31 + idx * 17 + petId.charCodeAt(2) * 13) % 100) / 10;
    score += rotHash;

    return { petId, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const targetCount = available.length >= 8 ? 5 : 4;
  return scored.slice(0, targetCount).map((s) => s.petId);
}

export type BondCapReason = 'seat_cap' | 'family_cap' | 'max_bond' | null;

export interface PatPetResult {
  snapshot: RoomSnapshot;
  bondGain: number;
  capReason: BondCapReason;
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
    return { snapshot, bondGain: 0, capReason: null, keepsakeUnlocked: false };
  }

  const next = cloneSnapshot(snapshot);
  const p = next.pets[petId];
  const localDate = getLocalTimeSnapshot(actor, nowMs).localDate;
  const key = `${actor}:${localDate}`;
  const todayPats = p.dailyPatCounts[key] ?? 0;
  const sharedToday = getSharedDailyBondEarned(next, petId, nowMs);

  let bondGain = 0;
  let capReason: BondCapReason = null;
  let keepsakeUnlocked = false;
  let mutated = false;

  if (p.bond >= PET_PACING_CONFIG.maxBond) {
    capReason = 'max_bond';
  } else if (todayPats >= PET_PACING_CONFIG.patDailyEffectiveCapPerSeat) {
    capReason = 'seat_cap';
  } else if (sharedToday >= PET_PACING_CONFIG.familyDailyBondCapPerPet) {
    capReason = 'family_cap';
  } else {
    const rawGain = PET_PACING_CONFIG.patBondGain;
    bondGain = Math.max(
      0,
      Math.min(
        rawGain,
        PET_PACING_CONFIG.familyDailyBondCapPerPet - sharedToday,
        PET_PACING_CONFIG.maxBond - p.bond
      )
    );
    if (bondGain > 0) {
      p.bond += bondGain;
      p.dailyPatCounts[key] = todayPats + 1;
      p.totalPats = (p.totalPats ?? 0) + 1;
      p.careSeats = Array.from(new Set([...(p.careSeats ?? []), actor]));
      addSharedDailyBondEarned(next, petId, bondGain, nowMs);
      keepsakeUnlocked = grantPetKeepsakeIfReady(next, petId, actor, actionId, nowMs);
      syncPetMilestones(next, nowMs);
      evaluateAllCandidates(next, actor, nowMs);
      mutated = true;
    }
  }

  // V2.2 Christmas tree daily +1 star for patting (even when pet is already at max bond or capped!).
  const patStar = tryAwardTreeStar(next, actor, 'pat', nowMs);
  if (patStar.awarded > 0) mutated = true;

  if (mutated) {
    next.stateVersion += 1;
    next.updatedAt = nowMs;
  }

  return { snapshot: next, bondGain, capReason, keepsakeUnlocked };
}

export interface FeedPetResult {
  snapshot: RoomSnapshot;
  bondGain: number;
  capReason: BondCapReason;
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
      capReason: null,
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
      capReason: null,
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
  const sharedToday = getSharedDailyBondEarned(next, petId, nowMs);

  const isFavorite = def.favoriteRecipes.includes(recipeId);
  const isEffectiveFeedSlot = todayFeeds < PET_PACING_CONFIG.feedDailyEffectiveCapPerSeat;
  const hadTurnBonus =
    isEffectiveFeedSlot && p.lastCaredBy !== null && p.lastCaredBy !== actor;

  let bondGain = 0;
  let capReason: BondCapReason = null;
  let droppedIngredient: IngredientId | null = null;

  if (!isEffectiveFeedSlot) {
    capReason = 'seat_cap';
  } else {
    if (p.bond >= PET_PACING_CONFIG.maxBond) {
      capReason = 'max_bond';
    } else if (sharedToday >= PET_PACING_CONFIG.familyDailyBondCapPerPet) {
      capReason = 'family_cap';
    } else {
      const rawGain =
        PET_PACING_CONFIG.feedBaseBondGain +
        (isFavorite ? PET_PACING_CONFIG.feedFavoriteBonus : 0) +
        (hadTurnBonus ? PET_PACING_CONFIG.feedAlternatingBonus : 0);
      bondGain = Math.max(
        0,
        Math.min(
          rawGain,
          PET_PACING_CONFIG.familyDailyBondCapPerPet - sharedToday,
          PET_PACING_CONFIG.maxBond - p.bond
        )
      );
      if (bondGain > 0) {
        p.bond += bondGain;
        addSharedDailyBondEarned(next, petId, bondGain, nowMs);
        // Only effective bond-granting feeds may switch alternating feeder attribution!
        p.lastCaredBy = actor;
      }
    }

    p.dailyFeedCounts[key] = todayFeeds + 1;
    p.totalFeeds = (p.totalFeeds ?? 0) + 1;
    p.careSeats = Array.from(new Set([...(p.careSeats ?? []), actor]));

    // Rare-ingredient return gift + pity runs ONLY on non-duplicate within-cap feeds
    // (continues even at bond 100 so D19 dried fish is never soft-locked!).
    next.stats.petGiftPityCounter += 1;
    const pseudoRoll = (((nowMs % 997) + next.stateVersion * 73) % 100) / 100;
    if (
      next.stats.petGiftPityCounter >= GAME_BALANCE.petGiftPityThreshold ||
      pseudoRoll < GAME_BALANCE.petGiftDropChance
    ) {
      next.stats.petGiftPityCounter = 0;
      const lowest = [...RARE_PET_INGREDIENTS].sort(
        (a, b) => (next.inventory[a] ?? 0) - (next.inventory[b] ?? 0)
      )[0];
      droppedIngredient =
        (next.inventory[def.preferredGiftIngredient] ?? 0) <= (next.inventory[lowest] ?? 0)
          ? def.preferredGiftIngredient
          : lowest;
      next.inventory[droppedIngredient] = (next.inventory[droppedIngredient] ?? 0) + 1;
    }
  }

  p.lastFedAt = nowMs;
  next.care.lastCareAt = nowMs;

  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'feed_pet', actionId, nowMs, {
    petId,
    recipeId,
    bondGain,
    hadTurnBonus: bondGain > 0 ? hadTurnBonus : false,
    droppedIngredient,
  });

  if (droppedIngredient) {
    appendRoomEvent(next, actor, 'pet_gift', `${actionId}_drop`, nowMs, {
      petId,
      ingredientId: droppedIngredient,
    });
  }

  const keepsakeUnlocked = grantPetKeepsakeIfReady(next, petId, actor, actionId, nowMs);
  syncPetMilestones(next, nowMs);
  evaluateAllCandidates(next, actor, nowMs);
  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    snapshot: next,
    bondGain,
    capReason,
    hadTurnBonus: bondGain > 0 ? hadTurnBonus : false,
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

  const canName = p.unlockedBy === actor;
  if (canName) {
    const nameChanged = (cleanName || null) !== p.customName;
    p.customName = cleanName || null;
    if (nameChanged) {
      p.renamedBy = actor;
      p.renamedAt = nowMs;
      appendRoomEvent(next, actor, 'pet_renamed', actionId, nowMs, {
        petId,
        newName: cleanName,
      });
    }
  }
  p.memo = cleanMemo;

  recordProcessedAction(next, actionId);
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return next;
}

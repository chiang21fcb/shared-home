import { GAME_BALANCE } from '@/data/config';
import { RECIPES, RECIPE_LIST } from '@/data/recipes';
import type {
  IngredientId,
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
import { evaluatePetUnlocks, grantMilestoneIfNew } from '@/game/pets/petEngine';
import {
  recordPacingDishCooked,
  recordPacingRelayCompleted,
} from '@/game/pets/petPacingEngine';
import {
  bindOrderToRelayStart,
  fulfillRelayOrderOnCollect,
} from '@/game/v2/orders';
import { awardClosedLoopStamp } from '@/game/v2/stampCard';
import { tryAwardTreeStar } from '@/game/v22/christmasEngine';

export function canCookRecipe(
  inventory: Record<IngredientId, number>,
  recipeId: RecipeId
): boolean {
  const recipe = RECIPES[recipeId];
  if (!recipe) return false;
  return recipe.ingredients.every((ingId) => (inventory[ingId] ?? 0) >= 1);
}

export function getMissingIngredients(
  inventory: Record<IngredientId, number>,
  recipeId: RecipeId
): IngredientId[] {
  const recipe = RECIPES[recipeId];
  if (!recipe) return [];
  return recipe.ingredients.filter((ingId) => (inventory[ingId] ?? 0) < 1);
}

/** Order-independent exact match supporting 1 to 4 ingredients (including D19's 4 ingredients). */
export function matchRecipeByIngredients(
  selected: IngredientId[],
  relayOnly?: boolean
): RecipeId | null {
  const uniqSorted = [...new Set(selected)].sort();
  if (uniqSorted.length === 0) return null;

  for (const r of RECIPE_LIST) {
    if (relayOnly !== undefined && r.isRelay !== relayOnly) continue;
    if (r.ingredients.length !== uniqSorted.length) continue;
    const reqSorted = [...r.ingredients].sort();
    if (reqSorted.every((id, i) => id === uniqSorted[i])) {
      return r.id;
    }
  }
  return null;
}

export interface CookDishResult {
  ok: boolean;
  errorKey?: 'error.notEnoughIngredients';
  snapshot: RoomSnapshot;
  isFirstDiscovery: boolean;
  newlyUnlockedPets: PetId[];
  recalledPets: PetId[];
}

export function cookStandardDish(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  actionId: string,
  nowMs: number
): CookDishResult {
  const recipe = RECIPES[recipeId];
  if (!recipe || recipe.isRelay) {
    return {
      ok: false,
      errorKey: 'error.notEnoughIngredients',
      snapshot,
      isFirstDiscovery: false,
      newlyUnlockedPets: [],
      recalledPets: [],
    };
  }
  if (hasProcessedAction(snapshot, actionId)) {
    return {
      ok: true,
      snapshot,
      isFirstDiscovery: false,
      newlyUnlockedPets: [],
      recalledPets: [],
    };
  }
  if (!canCookRecipe(snapshot.inventory, recipeId)) {
    return {
      ok: false,
      errorKey: 'error.notEnoughIngredients',
      snapshot,
      isFirstDiscovery: false,
      newlyUnlockedPets: [],
      recalledPets: [],
    };
  }

  const next = cloneSnapshot(snapshot);
  for (const ingId of recipe.ingredients) {
    next.inventory[ingId] = Math.max(0, (next.inventory[ingId] ?? 0) - 1);
  }

  const prevUnlock = next.recipes[recipeId];
  const isFirstDiscovery = !prevUnlock;
  next.recipes[recipeId] = {
    recipeId,
    unlockedAt: prevUnlock?.unlockedAt ?? nowMs,
    unlockedBy: prevUnlock?.unlockedBy ?? actor,
    cookCount: (prevUnlock?.cookCount ?? 0) + 1,
  };

  recordProcessedAction(next, actionId);
  const cookEvent = appendRoomEvent(next, actor, 'cook_meal', actionId, nowMs, {
    recipeId,
    isFirstDiscovery,
  });
  tryAwardTreeStar(next, actor, 'cook', nowMs, { instanceId: cookEvent.id });
  recordPacingDishCooked(next, actor, recipeId, nowMs);

  // Cooking a hot dish recalls any sunbathing away pets right away!
  const recalledPets: PetId[] = [];
  if (recipe.isHotDish) {
    for (const p of Object.values(next.pets)) {
      if (p.isAway) {
        p.isAway = false;
        p.awaySince = null;
        recalledPets.push(p.petId);
      }
    }
    if (recalledPets.length > 0) {
      next.care.pawNoteActive = false;
      next.care.lastCareAt = nowMs;
      next.care.lastCareFootprintId = `fp_${cookEvent.id}`;
    }
  }

  const newlyUnlockedPets = evaluatePetUnlocks(next, actor, nowMs, {
    cookedRecipeId: recipeId,
  });

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    ok: true,
    snapshot: next,
    isFirstDiscovery,
    newlyUnlockedPets,
    recalledPets,
  };
}

export function placeAttractingDish(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  nowMs: number
): RoomSnapshot {
  const next = cloneSnapshot(snapshot);
  next.attractingDish = { recipeId, placedBy: actor, placedAt: nowMs };
  // Hot dish placed out also recalls away pets!
  if (RECIPES[recipeId]?.isHotDish) {
    for (const p of Object.values(next.pets)) {
      if (p.isAway) {
        p.isAway = false;
        p.awaySince = null;
      }
    }
    next.care.pawNoteActive = false;
    next.care.lastCareAt = nowMs;
  }
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return next;
}

/** Transitions cooking -> warming when readyAt is reached. Never burns, never expires! */
export function syncRelayPotStatus(snapshot: RoomSnapshot, nowMs: number): RoomSnapshot {
  if (!snapshot.relayPot || snapshot.relayPot.status !== 'cooking') {
    return snapshot;
  }
  if (nowMs < snapshot.relayPot.readyAt) {
    return snapshot;
  }
  const next = cloneSnapshot(snapshot);
  if (next.relayPot) {
    next.relayPot.status = 'warming';
  }
  return next;
}

export interface StartRelayResult {
  ok: boolean;
  errorKey?: 'error.notEnoughIngredients' | 'error.relayBusy';
  snapshot: RoomSnapshot;
}

export function startRelayCooking(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  actionId: string,
  nowMs: number,
  durationMs: number = GAME_BALANCE.relayDurationMs
): StartRelayResult {
  const recipe = RECIPES[recipeId];
  if (!recipe || !recipe.isRelay) {
    return { ok: false, errorKey: 'error.notEnoughIngredients', snapshot };
  }
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }
  if (snapshot.relayPot && snapshot.relayPot.status !== 'collected') {
    return { ok: false, errorKey: 'error.relayBusy', snapshot };
  }
  if (!canCookRecipe(snapshot.inventory, recipeId)) {
    return { ok: false, errorKey: 'error.notEnoughIngredients', snapshot };
  }

  const next = cloneSnapshot(snapshot);
  for (const ingId of recipe.ingredients) {
    next.inventory[ingId] = Math.max(0, (next.inventory[ingId] ?? 0) - 1);
  }

  const boundOrderId = bindOrderToRelayStart(snapshot, actor, recipeId, nowMs);
  next.relayPot = {
    id: `relay_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    recipeId,
    startedBy: actor,
    startedAt: nowMs,
    readyAt: nowMs + durationMs,
    collectedAt: null,
    collectedBy: null,
    status: durationMs <= 0 ? 'warming' : 'cooking',
    orderId: boundOrderId,
  };

  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'start_relay', actionId, nowMs, {
    recipeId,
    relayJobId: next.relayPot.id,
    readyAt: next.relayPot.readyAt,
    orderId: boundOrderId,
  });

  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return { ok: true, snapshot: next };
}

export type RelayFlavorTone = 'fresh' | 'rich' | 'waited' | 'cake';

export interface CollectRelayResult {
  ok: boolean;
  errorKey?: 'error.cannotSelfCollect' | 'relay.notReadyYet';
  snapshot: RoomSnapshot;
  recipeId?: RecipeId;
  flavorTone?: RelayFlavorTone;
  milestoneUnlocked: boolean;
  newlyUnlockedPets: PetId[];
}

export function collectRelayCooking(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): CollectRelayResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: false, snapshot, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }
  const job = snapshot.relayPot;
  if (!job || job.status === 'collected' || job.status === 'idle') {
    return { ok: false, snapshot, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }
  if (job.startedBy === actor) {
    return {
      ok: false,
      errorKey: 'error.cannotSelfCollect',
      snapshot,
      milestoneUnlocked: false,
      newlyUnlockedPets: [],
    };
  }
  if (nowMs < job.readyAt) {
    return {
      ok: false,
      errorKey: 'relay.notReadyYet',
      snapshot,
      milestoneUnlocked: false,
      newlyUnlockedPets: [],
    };
  }

  const next = cloneSnapshot(snapshot);
  const nextJob = next.relayPot!;
  const recipeId = nextJob.recipeId;
  const recipe = RECIPES[recipeId];

  const extraWaitHours = Math.max(0, (nowMs - nextJob.readyAt) / (60 * 60 * 1000));
  let flavorTone: RelayFlavorTone;
  if (recipeId === 'd20') {
    flavorTone = 'cake';
  } else if (extraWaitHours < 2) {
    flavorTone = 'fresh';
  } else if (extraWaitHours < 8) {
    flavorTone = 'rich';
  } else {
    flavorTone = 'waited';
  }

  nextJob.status = 'collected';
  nextJob.collectedAt = nowMs;
  nextJob.collectedBy = actor;
  // Clear active pot slot back to idle background pot after completion
  next.relayPot = null;

  const prevUnlock = next.recipes[recipeId];
  next.recipes[recipeId] = {
    recipeId,
    unlockedAt: prevUnlock?.unlockedAt ?? nowMs,
    unlockedBy: prevUnlock?.unlockedBy ?? actor,
    cookCount: (prevUnlock?.cookCount ?? 0) + 1,
  };

  // The pot can fulfill exactly one order version bound at start time. The relay's single
  // loop stamp is awarded below; an order completed by the same pot never adds a second one.
  const fulfilledOrder = fulfillRelayOrderOnCollect(next, actor, job, job.id, nowMs, false);

  next.stats.totalRelaysCompleted += 1;
  next.care.lastCareAt = nowMs;
  if (fulfilledOrder) next.stats.totalOrdersFulfilled += 1;

  // Hot relay dish also recalls any away pets!
  if (recipe.isHotDish) {
    for (const p of Object.values(next.pets)) {
      if (p.isAway) {
        p.isAway = false;
        p.awaySince = null;
      }
    }
    next.care.pawNoteActive = false;
  }

  recordProcessedAction(next, actionId);
  const finishEvent = appendRoomEvent(next, actor, 'finish_relay', actionId, nowMs, {
    recipeId,
    relayJobId: job.id,
    startedBy: job.startedBy,
    flavorTone,
    orderId: fulfilledOrder?.orderId ?? null,
  });
  // One completed pot = one closed-loop stamp, even when it also fulfills a partner order.
  awardClosedLoopStamp(next, actor, `relay:${job.id}`, finishEvent.id, nowMs);
  recordPacingRelayCompleted(
    next,
    actor,
    job.id,
    recipeId,
    fulfilledOrder?.orderId ?? null,
    nowMs
  );

  const milestoneUnlocked = grantMilestoneIfNew(
    next,
    'first_relay',
    actor,
    actionId,
    nowMs
  );
  const newlyUnlockedPets = evaluatePetUnlocks(next, actor, nowMs, {
    completedRelayRecipeId: recipeId,
  });

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    ok: true,
    snapshot: next,
    recipeId,
    flavorTone,
    milestoneUnlocked,
    newlyUnlockedPets,
  };
}

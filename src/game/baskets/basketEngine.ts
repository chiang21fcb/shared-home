import { GAME_BALANCE } from '@/data/config';
import { CL_BASKET_INGREDIENTS, CN_BASKET_INGREDIENTS } from '@/data/ingredients';
import { getRecentBasketDates } from '@/services/time/gameClock';
import type { IngredientId, MorningBasket, PlayerId, RoomSnapshot } from '@/types/game';
import {
  appendRoomEvent,
  cloneSnapshot,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import { evaluatePetUnlocks } from '@/game/pets/petEngine';
import { recordPacingBasketClaimed } from '@/game/pets/petPacingEngine';

function buildBalancedBasketContents(
  owner: PlayerId,
  inventory: Record<IngredientId, number>,
  cursor: number
): { contents: Partial<Record<IngredientId, number>>; nextCursor: number } {
  const pool = owner === 'cn' ? CN_BASKET_INGREDIENTS : CL_BASKET_INGREDIENTS;
  const chosen: IngredientId[] = [];

  // 1. Pity guarantee: always include the lowest-stock ingredient in this player's pool
  const sortedByStock = [...pool].sort((a, b) => (inventory[a] ?? 0) - (inventory[b] ?? 0));
  if (sortedByStock[0]) {
    chosen.push(sortedByStock[0]);
  }

  // 2. Deterministic rotation through the 6-item pool so every ingredient arrives regularly
  let idx = cursor % pool.length;
  let guard = 0;
  while (chosen.length < GAME_BALANCE.basketItemsPerDelivery && guard < pool.length * 2) {
    const candidate = pool[idx];
    if (!chosen.includes(candidate)) {
      chosen.push(candidate);
    }
    idx = (idx + 1) % pool.length;
    guard++;
  }

  const contents: Partial<Record<IngredientId, number>> = {};
  for (const ing of chosen) {
    contents[ing] = (contents[ing] ?? 0) + 1;
  }

  return {
    contents,
    nextCursor: (cursor + 2) % pool.length,
  };
}

/**
 * Ensures both CN and CL morning baskets are generated for eligible local dates (06:00 local refresh),
 * capping unclaimed stored baskets at GAME_BALANCE.basketMaxStoredPerPlayer (3) per player.
 */
export function ensureMorningBaskets(snapshot: RoomSnapshot, nowMs: number): RoomSnapshot {
  const next = cloneSnapshot(snapshot);
  let mutated = false;

  for (const owner of ['cn', 'cl'] as PlayerId[]) {
    const eligibleDates = getRecentBasketDates(
      owner,
      nowMs,
      next.createdAt,
      GAME_BALANCE.basketMaxStoredPerPlayer
    );

    const existingDates = new Set(
      next.baskets.filter((b) => b.owner === owner).map((b) => b.localDate)
    );
    let unclaimedCount = next.baskets.filter(
      (b) => b.owner === owner && b.claimedAt === null
    ).length;

    for (const localDate of eligibleDates) {
      if (existingDates.has(localDate)) continue;
      if (unclaimedCount >= GAME_BALANCE.basketMaxStoredPerPlayer) {
        // Respect max 3 unclaimed stored baskets per player
        break;
      }
      const { contents, nextCursor } = buildBalancedBasketContents(
        owner,
        next.inventory,
        next.stats.basketRotationCursor[owner]
      );
      next.stats.basketRotationCursor[owner] = nextCursor;

      const basket: MorningBasket = {
        id: `basket_${owner}_${localDate}`,
        owner,
        localDate,
        contents,
        generatedAt: nowMs,
        claimedAt: null,
        claimedBy: null,
      };
      next.baskets.push(basket);
      existingDates.add(localDate);
      unclaimedCount++;
      mutated = true;
    }
  }

  if (mutated) {
    // Keep claimed basket history trimmed to recent 24 records for cleanliness
    const unclaimed = next.baskets.filter((b) => b.claimedAt === null);
    const claimed = next.baskets
      .filter((b) => b.claimedAt !== null)
      .slice(-24);
    next.baskets = [...claimed, ...unclaimed];
    next.updatedAt = nowMs;
  }

  return next;
}

export function getUnclaimedBaskets(
  snapshot: RoomSnapshot,
  owner?: PlayerId
): MorningBasket[] {
  return snapshot.baskets.filter(
    (b) => b.claimedAt === null && (owner ? b.owner === owner : true)
  );
}

export interface ClaimBasketResult {
  snapshot: RoomSnapshot;
  claimed: boolean;
  wasHelpForPartner: boolean;
  contents: Partial<Record<IngredientId, number>>;
  newlyUnlockedPets: string[];
}

export function claimMorningBasket(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  basketId: string,
  actionId: string,
  nowMs: number
): ClaimBasketResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return {
      snapshot,
      claimed: false,
      wasHelpForPartner: false,
      contents: {},
      newlyUnlockedPets: [],
    };
  }

  const next = cloneSnapshot(snapshot);
  const basket = next.baskets.find((b) => b.id === basketId);
  if (!basket || basket.claimedAt !== null) {
    return {
      snapshot,
      claimed: false,
      wasHelpForPartner: false,
      contents: {},
      newlyUnlockedPets: [],
    };
  }

  basket.claimedAt = nowMs;
  basket.claimedBy = actor;
  const wasHelpForPartner = basket.owner !== actor;

  for (const [ingId, qty] of Object.entries(basket.contents) as Array<[IngredientId, number]>) {
    if (qty > 0) {
      next.inventory[ingId] = (next.inventory[ingId] ?? 0) + qty;
    }
  }

  recordProcessedAction(next, actionId);
  appendRoomEvent(
    next,
    actor,
    wasHelpForPartner ? 'help_collect_basket' : 'collect_basket',
    actionId,
    nowMs,
    {
      basketId: basket.id,
      owner: basket.owner,
      localDate: basket.localDate,
      contents: basket.contents,
    }
  );

  recordPacingBasketClaimed(next, actor, basket.id, nowMs);
  const newlyUnlockedPets = evaluatePetUnlocks(next, actor, nowMs, {
    collectedBasket: true,
  });

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    snapshot: next,
    claimed: true,
    wasHelpForPartner,
    contents: basket.contents,
    newlyUnlockedPets,
  };
}

/** Dev-only helper: spawn an extra basket immediately for testing */
export function forceSpawnTestBasket(
  snapshot: RoomSnapshot,
  owner: PlayerId,
  nowMs: number
): RoomSnapshot {
  const next = cloneSnapshot(snapshot);
  const { contents, nextCursor } = buildBalancedBasketContents(
    owner,
    next.inventory,
    next.stats.basketRotationCursor[owner]
  );
  next.stats.basketRotationCursor[owner] = nextCursor;
  const uniqueTag = `debug_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  next.baskets.push({
    id: `basket_${owner}_${uniqueTag}`,
    owner,
    localDate: uniqueTag,
    contents,
    generatedAt: nowMs,
    claimedAt: null,
    claimedBy: null,
  });
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return next;
}

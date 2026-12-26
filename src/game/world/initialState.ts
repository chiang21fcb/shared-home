import { APP_CONFIG, GAME_BALANCE, PET_PACING_CONFIG, PLAYERS } from '@/data/config';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { PET_IDS } from '@/data/pets';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import type {
  IngredientId,
  PetId,
  PetProgress,
  RoomSnapshot,
  TutorialState,
} from '@/types/game';
import { ensureMorningBaskets } from '@/game/baskets/basketEngine';
import { createInitialSeriesAndPacks } from '@/game/v2/seriesState';
import { appendFootprintForEvent } from '@/game/v2/footprints';
import { awardDailyFirstStamp } from '@/game/v2/stampCard';
import { evaluateWishesForEvent, createInitialWishes } from '@/game/v2/wishes';
import { createInitialGoodsState } from '@/game/v22/goodsEngine';
import { createInitialChristmasState } from '@/game/v22/christmasEngine';
import { createInitialCatchGameState } from '@/game/v22/catchService';
import { createInitialPetPacingState } from '@/game/pets/petPacingEngine';

function createEmptyInventory(): Record<IngredientId, number> {
  const inv = {} as Record<IngredientId, number>;
  for (const id of ALL_INGREDIENT_IDS) {
    inv[id] = 0;
  }
  // Gentle Day-1 starter ingredients so either player can immediately cook a dish on first visit
  inv.ing_cn_shrimp = 1;
  inv.ing_cn_veggie = 1;
  inv.ing_cl_avocado = 1;
  inv.ing_cl_tomato = 1;
  return inv;
}

function createInitialPets(nowMs: number): Record<PetId, PetProgress> {
  const pets = {} as Record<PetId, PetProgress>;
  for (const id of PET_IDS) {
    const isStarter = id === 'g01';
    pets[id] = {
      petId: id,
      unlockedAt: isStarter ? nowMs : null,
      unlockedBy: null,
      welcomedBy: null,
      firstMetAt: null,
      traceStartedAt: null,
      participants: [],
      totalPats: 0,
      totalFeeds: 0,
      careSeats: [],
      customName: null,
      renamedBy: null,
      renamedAt: null,
      memo: '',
      bond: isStarter ? PET_PACING_CONFIG.starterBond : 0,
      stage: isStarter ? 1 : 0,
      lastFedAt: null,
      lastCaredBy: null,
      dailyPatCounts: {},
      dailyFeedCounts: {},
      giftUnlockedAt: null,
      isAway: false,
      awaySince: null,
    };
  }
  return pets;
}

export function createInitialRoomSnapshot(
  nowMs: number,
  roomId: string = 'local-shared-home-1f'
): RoomSnapshot {
  const cnSeason = getLocalTimeSnapshot('cn', nowMs).season;
  const seriesBundle = createInitialSeriesAndPacks(nowMs);
  const createInitialTutorial = (): TutorialState => ({
    step: 0,
    completedSteps: [],
    skipped: false,
    completed: false,
    rewardClaimed: false,
    kitRequested: false,
    startedAt: nowMs,
    updatedAt: nowMs,
  });
  const base: RoomSnapshot = {
    roomId,
    schemaVersion: APP_CONFIG.schemaVersion,
    stateVersion: 1,
    createdAt: nowMs,
    updatedAt: nowMs,
    members: {
      cn: {
        playerId: 'cn',
        displayName: PLAYERS.cn.shortLabel['zh-CN'],
        locale: 'zh-CN',
        lastSeenAt: nowMs,
        lastReadEventId: null,
        enteredCount: 0,
        shareFootprints: true,
        mapPlaques: null,
      },
      cl: {
        playerId: 'cl',
        displayName: PLAYERS.cl.shortLabel['es-CL'],
        locale: 'es-CL',
        lastSeenAt: nowMs,
        lastReadEventId: null,
        enteredCount: 0,
        shareFootprints: true,
        mapPlaques: null,
      },
    },
    inventory: createEmptyInventory(),
    baskets: [],
    pets: createInitialPets(nowMs),
    recipes: {},
    relayPot: null,
    leftMeals: { cn: null, cl: null },
    attractingDish: null,
    notes: [],
    collectibles: [],
    care: {
      lastCareAt: nowMs,
      lastCareFootprintId: null,
      dustBunnies: [],
      herbStatus: 'harvestable',
      herbNextHarvestAt: nowMs,
      pawNoteActive: false,
      rescueNote: {
        active: false,
        rescuedBy: null,
        rescuedAt: null,
        episodeId: null,
        replyStampId: null,
      },
      currentEpisodeId: null,
      episodeRescued: false,
    },
    events: [],
    stats: {
      totalRelaysCompleted: 0,
      totalRescuesCompleted: 0,
      totalBothOnlineCount: 0,
      lastBothOnlineAt: null,
      seasonsSeen: [cnSeason],
      basketRotationCursor: { cn: 0, cl: 0 },
      petGiftPityCounter: 0,
      lastDailyStampDate: { cn: null, cl: null },
      weeklyLoopStamps: {},
      weeklyExchangeCounts: {},
      totalPacksOpened: 0,
      totalOrdersFulfilled: 0,
      totalWishesCompleted: 0,
    },
    processedActionIds: [],

    footprints: [],
    timelineStamps: [],
    stampCard: { slots: [], totalIssued: 0, packsEarned: 0, processedLoopKeys: [] },
    series: seriesBundle.series,
    packs: seriesBundle.packs,
    orders: { cn: null, cl: null },
    wishes: [],
    tutorials: { cn: createInitialTutorial(), cl: createInitialTutorial() },
    pendingStarterNaming: true,
    tutorialKitGrantedBy: null,
    goods: createInitialGoodsState(),
    christmas: createInitialChristmasState(),
    catchGame: createInitialCatchGameState(),
    petPacing: createInitialPetPacingState(),
  };
  base.wishes = createInitialWishes(base, 'cn', nowMs);

  return ensureMorningBaskets(base, nowMs);
}

export function cloneSnapshot(snapshot: RoomSnapshot): RoomSnapshot {
  return structuredClone(snapshot);
}

export function createActionId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function hasProcessedAction(snapshot: RoomSnapshot, actionId: string): boolean {
  return snapshot.processedActionIds.includes(actionId);
}

export function recordProcessedAction(snapshot: RoomSnapshot, actionId: string): void {
  snapshot.processedActionIds.push(actionId);
  if (snapshot.processedActionIds.length > 300) {
    snapshot.processedActionIds = snapshot.processedActionIds.slice(-300);
  }
}

export function appendRoomEvent(
  snapshot: RoomSnapshot,
  actor: 'cn' | 'cl',
  type: RoomSnapshot['events'][number]['type'],
  actionId: string,
  nowMs: number,
  data: Record<string, unknown> = {}
): RoomSnapshot['events'][number] {
  const event = {
    id: `evt_${nowMs.toString(36)}_${snapshot.events.length + 1}_${Math.random().toString(36).slice(2, 6)}`,
    actionId,
    actor,
    type,
    createdAt: nowMs,
    data,
  };
  snapshot.events.push(event);
  // Keep latest 400 structured events for lean storage (the V2 footprint log is independent!)
  if (snapshot.events.length > 400) {
    snapshot.events = snapshot.events.slice(-400);
  }

  // V2.1: record only explicit life actions on the private 48h footprint timeline, award the
  // per-seat daily-first stamp, and advance/replace shared wish slots. All happen in the same
  // mutation transaction, never from passive online/browse/status events.
  const footprint = appendFootprintForEvent(snapshot, event);
  if (
    footprint &&
    (type === 'feed_pet' || type === 'harvest_herbs' || type === 'rescue_home')
  ) {
    snapshot.care.lastCareFootprintId = footprint.id;
  }
  awardDailyFirstStamp(snapshot, actor, type, event.id, nowMs);
  evaluateWishesForEvent(snapshot, actor, type, data, nowMs);
  return event;
}

export function isAtLeastOneCareIssueActive(snapshot: RoomSnapshot): boolean {
  const hasAwayPet = Object.values(snapshot.pets).some((p) => p.isAway);
  return (
    snapshot.care.dustBunnies.length > 0 ||
    snapshot.care.herbStatus === 'thirsty' ||
    snapshot.care.pawNoteActive ||
    hasAwayPet
  );
}

export function getMaxCareHours(snapshot: RoomSnapshot, nowMs: number): number {
  return Math.max(0, (nowMs - snapshot.care.lastCareAt) / (60 * 60 * 1000));
}

export const INITIAL_STATE_CONSTANTS = {
  herbCycleMs: GAME_BALANCE.herbHarvestCycleHours * 60 * 60 * 1000,
};

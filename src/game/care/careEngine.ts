import { GAME_BALANCE } from '@/data/config';
import { SCENE_PROPS } from '@/data/sceneLayout';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import type { CareStage, PetId, PlayerId, RoomSnapshot } from '@/types/game';
import {
  appendRoomEvent,
  cloneSnapshot,
  getMaxCareHours,
  hasProcessedAction,
  INITIAL_STATE_CONSTANTS,
  isAtLeastOneCareIssueActive,
  recordProcessedAction,
} from '@/game/world/initialState';
import { evaluatePetUnlocks, grantMilestoneIfNew } from '@/game/pets/petEngine';
import {
  countAdoptedPets,
  recordPacingRescueCompleted,
  syncPetPacing,
} from '@/game/pets/petPacingEngine';
import { ensureMorningBaskets } from '@/game/baskets/basketEngine';
import { syncRelayPotStatus } from '@/game/cooking/cookingEngine';
import { syncPackMailboxForTime } from '@/game/v2/packsEngine';
import { awardClosedLoopStamp } from '@/game/v2/stampCard';
import { checkChristmasEveSantaNote, recordDualStarShimmer } from '@/game/v22/christmasEngine';

/** Pets that love sunbathing next door when 48h+ pass without care (never G01 loyal guardian unless it's the only pet!) */
const GREEDY_SUNBATHING_PRIORITY: PetId[] = [
  'c02',
  'g04',
  'g02',
  'g05',
  'c03',
  'c01',
  'g03',
  'c04',
  'c05',
  'c06',
  'g06',
];

export function computeCareStage(snapshot: RoomSnapshot, nowMs: number): CareStage {
  const hours = getMaxCareHours(snapshot, nowMs);
  const hasAway = Object.values(snapshot.pets).some((p) => p.isAway);
  if (hours >= GAME_BALANCE.careAwayHours || hasAway || snapshot.care.pawNoteActive) {
    return 'away_sunbathing';
  }
  if (
    hours >= GAME_BALANCE.careMildMessHours ||
    snapshot.care.dustBunnies.length > 0 ||
    snapshot.care.herbStatus === 'thirsty'
  ) {
    return 'mild_mess';
  }
  return 'cozy';
}

/**
 * Pure time-sync pass:
 * - Refreshes dual-timezone 06:00 morning baskets
 * - Advances relay slow cooker cooking -> warming (never burns!)
 * - Advances herb harvest readiness & mild-care stages (24h dust/thirsty, 48h 1-2 greedy pets sunbathe + paw note; caps at 72h+)
 * - Checks 30-day / cross-season milestone
 * IMPORTANT: Opening the app calls this sync WITHOUT resetting `care.lastCareAt`!
 */
export function syncWorldForTime(snapshot: RoomSnapshot, nowMs: number): RoomSnapshot {
  let next = ensureMorningBaskets(snapshot, nowMs);
  next = syncRelayPotStatus(next, nowMs);
  next = syncPackMailboxForTime(next, nowMs);
  const copy = cloneSnapshot(next);
  let mutated = false;

  const hoursSinceCare = getMaxCareHours(copy, nowMs);

  // Herb harvest cycle when not thirsty
  if (
    copy.care.herbStatus === 'healthy' &&
    hoursSinceCare < GAME_BALANCE.careMildMessHours &&
    nowMs >= copy.care.herbNextHarvestAt
  ) {
    copy.care.herbStatus = 'harvestable';
    mutated = true;
  }

  // Stage 2 (24h ~ 48h): 1~2 cute dust bunnies + thirsty herbs
  if (hoursSinceCare >= GAME_BALANCE.careMildMessHours) {
    if (!copy.care.currentEpisodeId) {
      copy.care.currentEpisodeId = `ep_${Math.floor(copy.care.lastCareAt / 60000)}`;
      copy.care.episodeRescued = false;
      mutated = true;
    }
    if (copy.care.dustBunnies.length === 0 && !copy.care.episodeRescued) {
      const count = hoursSinceCare >= GAME_BALANCE.careAwayHours ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const spot = SCENE_PROPS.dustBunnySpots[i % SCENE_PROPS.dustBunnySpots.length];
        copy.care.dustBunnies.push({
          id: `dust_${copy.care.currentEpisodeId}_${i}`,
          x: spot.x,
          y: spot.y,
        });
      }
      mutated = true;
    }
    if (copy.care.herbStatus !== 'thirsty' && !copy.care.episodeRescued) {
      copy.care.herbStatus = 'thirsty';
      mutated = true;
    }
  }

  // Stage 3 (48h ~ 72h+, NEVER escalates past this!): 1~2 greedy pets visit neighbor + paw note on sofa.
  // V2.2.1 guarantee: when only 1 pet lives in the home (G01 / sole resident), NEVER leave the house empty!
  const totalAdopted = countAdoptedPets(copy);
  if (hoursSinceCare >= GAME_BALANCE.careAwayHours && !copy.care.episodeRescued && totalAdopted > 1) {
    const currentlyAway = Object.values(copy.pets).filter((p) => p.isAway);
    const unlockedGreedy = GREEDY_SUNBATHING_PRIORITY.filter(
      (id) => copy.pets[id]?.unlockedAt !== null
    );
    const targetAwayCount = Math.min(unlockedGreedy.length, hoursSinceCare >= GAME_BALANCE.careMaxEscalationHours ? 2 : 1);

    if (currentlyAway.length < targetAwayCount) {
      for (const id of unlockedGreedy) {
        if (Object.values(copy.pets).filter((p) => p.isAway).length >= targetAwayCount) break;
        if (!copy.pets[id].isAway) {
          copy.pets[id].isAway = true;
          copy.pets[id].awaySince = nowMs;
          mutated = true;
        }
      }
    }
    if (!copy.care.pawNoteActive && (Object.values(copy.pets).some((p) => p.isAway) || unlockedGreedy.length === 0)) {
      copy.care.pawNoteActive = true;
      mutated = true;
    }
  }

  // Track seasons witnessed & full-month / cross-season milestone
  const currentCnSeason = getLocalTimeSnapshot('cn', nowMs).season;
  if (!copy.stats.seasonsSeen.includes(currentCnSeason)) {
    copy.stats.seasonsSeen.push(currentCnSeason);
    mutated = true;
  }
  const daysLived = (nowMs - copy.createdAt) / (24 * 60 * 60 * 1000);
  if (daysLived >= GAME_BALANCE.fullMonthDays || copy.stats.seasonsSeen.length >= 2) {
    if (grantMilestoneIfNew(copy, 'full_month_or_season', 'cn', `season_${nowMs}`, nowMs)) {
      mutated = true;
    }
  }

  // V2.2 seasonal Santa Eve note check (per seat IANA local date Dec 24)
  if (checkChristmasEveSantaNote(copy, 'cn', nowMs)) mutated = true;
  if (checkChristmasEveSantaNote(copy, 'cl', nowMs)) mutated = true;

  // V2.2.1 slow-care pet pacing (trace/visiting/ready transitions + milestones; never auto-adopts!)
  if (syncPetPacing(copy, nowMs)) mutated = true;

  if (mutated) {
    copy.updatedAt = nowMs;
  }
  return copy;
}

/**
 * Checks if resolving a care action completes an active rescue episode.
 * Only awards ONE rescue event per episode (prevents splitting into duplicate rewards!).
 */
function finalizeRescueIfAllClear(
  next: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): { rescueTriggered: boolean; milestoneUnlocked: boolean; newlyUnlockedPets: PetId[] } {
  const hadEpisode = Boolean(next.care.currentEpisodeId) && !next.care.episodeRescued;
  const stillHasIssues = isAtLeastOneCareIssueActive(next);

  if (!stillHasIssues) {
    next.care.lastCareAt = nowMs;
  }

  if (!hadEpisode || stillHasIssues) {
    return { rescueTriggered: false, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }

  // All pending care issues for this episode are resolved -> Teammate Rescue complete!
  next.care.episodeRescued = true;
  next.care.rescueNote = {
    active: true,
    rescuedBy: actor,
    rescuedAt: nowMs,
    episodeId: next.care.currentEpisodeId,
    replyStampId: null,
  };
  next.care.currentEpisodeId = null;
  next.stats.totalRescuesCompleted += 1;

  const rescueEvent = appendRoomEvent(next, actor, 'rescue_home', `${actionId}_rescue`, nowMs, {
    episodeId: next.care.rescueNote.episodeId,
    rescuedBy: actor,
    relatedFootprintId: next.care.lastCareFootprintId,
  });
  // One rescue episode = one closed-loop stamp, capped at 4 per Shanghai week. Fulfillment itself
  // (all care issues cleared + fridge note) is never blocked by quota.
  awardClosedLoopStamp(
    next,
    actor,
    `rescue:${next.care.rescueNote.episodeId}`,
    rescueEvent.id,
    nowMs
  );
  if (next.care.rescueNote.episodeId) {
    recordPacingRescueCompleted(next, actor, next.care.rescueNote.episodeId, nowMs);
  }

  const milestoneUnlocked = grantMilestoneIfNew(
    next,
    'first_rescue',
    actor,
    actionId,
    nowMs
  );
  const newlyUnlockedPets = evaluatePetUnlocks(next, actor, nowMs, {
    completedRescue: true,
  });

  return { rescueTriggered: true, milestoneUnlocked, newlyUnlockedPets };
}

export interface CareActionResult {
  snapshot: RoomSnapshot;
  changed: boolean;
  rescueTriggered: boolean;
  milestoneUnlocked: boolean;
  newlyUnlockedPets: PetId[];
}

export function cleanDustBunny(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  dustId: string,
  actionId: string,
  nowMs: number
): CareActionResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { snapshot, changed: false, rescueTriggered: false, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }
  const idx = snapshot.care.dustBunnies.findIndex((d) => d.id === dustId);
  if (idx === -1) {
    return { snapshot, changed: false, rescueTriggered: false, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }

  const next = cloneSnapshot(snapshot);
  next.care.dustBunnies.splice(idx, 1);
  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'clean_dust', actionId, nowMs, { dustId });

  const rescue = finalizeRescueIfAllClear(next, actor, actionId, nowMs);
  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return { snapshot: next, changed: true, ...rescue };
}

export function waterKitchenHerbs(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): CareActionResult {
  if (hasProcessedAction(snapshot, actionId) || snapshot.care.herbStatus !== 'thirsty') {
    return { snapshot, changed: false, rescueTriggered: false, milestoneUnlocked: false, newlyUnlockedPets: [] };
  }

  const next = cloneSnapshot(snapshot);
  next.care.herbStatus = 'healthy';
  next.care.herbNextHarvestAt = nowMs + INITIAL_STATE_CONSTANTS.herbCycleMs;
  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'water_herbs', actionId, nowMs, {});

  const rescue = finalizeRescueIfAllClear(next, actor, actionId, nowMs);
  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return { snapshot: next, changed: true, ...rescue };
}

export function harvestKitchenHerbs(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): { snapshot: RoomSnapshot; harvested: boolean } {
  if (hasProcessedAction(snapshot, actionId) || snapshot.care.herbStatus !== 'harvestable') {
    return { snapshot, harvested: false };
  }

  const next = cloneSnapshot(snapshot);
  next.inventory.ing_sp_herb = (next.inventory.ing_sp_herb ?? 0) + 1;
  next.care.herbStatus = 'healthy';
  next.care.herbNextHarvestAt = nowMs + INITIAL_STATE_CONSTANTS.herbCycleMs;
  next.care.lastCareAt = nowMs;

  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'harvest_herbs', actionId, nowMs, { qty: 1 });
  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return { snapshot: next, harvested: true };
}

/** Called after a hot dish recalls away pets, to check whether the rescue episode is now complete */
export function checkRescueAfterRecall(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): CareActionResult {
  const next = cloneSnapshot(snapshot);
  const rescue = finalizeRescueIfAllClear(next, actor, actionId, nowMs);
  if (rescue.rescueTriggered) {
    next.stateVersion += 1;
    next.updatedAt = nowMs;
  }
  return { snapshot: next, changed: rescue.rescueTriggered, ...rescue };
}

export function recordBothOnlineEasterEgg(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): { snapshot: RoomSnapshot; triggered: boolean; milestoneUnlocked: boolean } {
  if (
    snapshot.stats.lastBothOnlineAt !== null &&
    nowMs - snapshot.stats.lastBothOnlineAt < GAME_BALANCE.bothOnlineToastCooldownMs
  ) {
    return { snapshot, triggered: false, milestoneUnlocked: false };
  }

  const next = cloneSnapshot(snapshot);
  next.stats.totalBothOnlineCount += 1;
  next.stats.lastBothOnlineAt = nowMs;
  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'both_online', actionId, nowMs, {});

  const milestoneUnlocked = grantMilestoneIfNew(
    next,
    'first_both_online',
    actor,
    actionId,
    nowMs
  );
  recordDualStarShimmer(next, { cnOnline: true, clOnline: true }, nowMs);
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return { snapshot: next, triggered: true, milestoneUnlocked };
}

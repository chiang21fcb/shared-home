import { PET_PACING_CONFIG, PLAYERS } from '@/data/config';
import { PETS, PET_IDS } from '@/data/pets';
import { RECIPES } from '@/data/recipes';
import { getBasketLocalDate, getZonedParts } from '@/services/time/gameClock';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import type {
  ActiveVisitorState,
  BilingualText,
  PetConditionProgress,
  PetGrowthBand,
  PetId,
  PetMilestoneKind,
  PetMilestoneRecord,
  PetPacingState,
  PetPacingTierRule,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  VisitorInteractionKind,
  VisitorInteractResult,
  VisitorSeatInteraction,
  WelcomeVisitorResult,
} from '@/types/game';

const DAY_MS = 24 * 60 * 60 * 1000;
const DACHSHUND_RECIPES = new Set<RecipeId>(['d02', 'd07', 'd08']);

function emptySeatInteraction(): VisitorSeatInteraction {
  return {
    count: 0,
    firstAt: null,
    lastAt: null,
    lastKind: null,
    kindsUsed: [],
  };
}

export function createInitialPetPacingState(): PetPacingState {
  return {
    lastAdoptionAt: null,
    totalAdopted: 1,
    counters: {
      claimedBasketIds: [],
      hotDishCount: 0,
      dailyCnRecipes: [],
      dachshundDishCount: 0,
      fusionRecipes: [],
      lateNightKeys: [],
      fulfilledOrderIds: [],
      claimedLeftMealIds: [],
      completedRelayIds: [],
      completedRelayD17Count: 0,
      completedRelayD19Count: 0,
      mutualHelpKeys: [],
      mutualHelpRecords: [],
    },
    candidates: {},
    activeVisitor: null,
    sharedDailyBond: {},
    milestones: [],
    pendingMilestoneNoticeKeys: [],
    pastVisitors: {},
  };
}

export function countAdoptedPets(snapshot: RoomSnapshot): number {
  return PET_IDS.filter((id) => snapshot.pets[id]?.unlockedAt !== null).length;
}

export function countPetsAtBond(snapshot: RoomSnapshot, threshold: number): number {
  return PET_IDS.filter(
    (id) => snapshot.pets[id]?.unlockedAt !== null && (snapshot.pets[id]?.bond ?? 0) >= threshold
  ).length;
}

export function getCurrentPacingRule(adoptedCount: number): PetPacingTierRule | null {
  if (adoptedCount >= PET_IDS.length) return null;
  if (adoptedCount <= 0) return PET_PACING_CONFIG.tiers[0];
  return (
    PET_PACING_CONFIG.tiers.find(
      (tier) => adoptedCount >= tier.minAdopted && adoptedCount <= tier.maxAdopted
    ) ?? null
  );
}

export function getGrowthBand(bond: number): {
  id: PetGrowthBand;
  label: BilingualText;
  min: number;
  max: number;
} {
  const clamped = Math.max(0, Math.min(PET_PACING_CONFIG.maxBond, Math.floor(bond)));
  const found =
    PET_PACING_CONFIG.growthBands.find((b) => clamped >= b.min && clamped <= b.max) ??
    PET_PACING_CONFIG.growthBands[0];
  return {
    id: found.id,
    label: { 'zh-CN': found.zh, 'es-CL': found.es },
    min: found.min,
    max: found.max,
  };
}

/** Shared family daily bond boundary: Monday-agnostic daily 06:00 Asia/Shanghai. */
export function getSharedDailyBondDayKey(nowMs: number): string {
  return getBasketLocalDate('cn', nowMs);
}

export function getSharedDailyBondKey(petId: PetId, nowMs: number): string {
  return `${petId}:${getSharedDailyBondDayKey(nowMs)}`;
}

export function getSharedDailyBondEarned(
  snapshot: RoomSnapshot,
  petId: PetId,
  nowMs: number
): number {
  const key = getSharedDailyBondKey(petId, nowMs);
  return snapshot.petPacing?.sharedDailyBond?.[key] ?? 0;
}

export function addSharedDailyBondEarned(
  snapshot: RoomSnapshot,
  petId: PetId,
  amount: number,
  nowMs: number
): void {
  if (amount <= 0) return;
  const key = getSharedDailyBondKey(petId, nowMs);
  snapshot.petPacing.sharedDailyBond[key] =
    (snapshot.petPacing.sharedDailyBond[key] ?? 0) + amount;
  // Prune old daily keys beyond 30 days to stay compact while preserving today/yesterday.
  const keys = Object.keys(snapshot.petPacing.sharedDailyBond);
  if (keys.length > 400) {
    const keep = keys.sort().slice(-300);
    const nextMap: Record<string, number> = {};
    for (const k of keep) nextMap[k] = snapshot.petPacing.sharedDailyBond[k];
    snapshot.petPacing.sharedDailyBond = nextMap;
  }
}

/**
 * Late-night key for C05 (Black Cat): 22:00 <= local hour < 05:00 in actor's IANA timezone.
 * Attributed to the night-START calendar date (e.g. 23:20 on Dec 26 & 00:40 on Dec 27 are SAME night).
 * Subtracting 6 hours from 00:00..04:59 safely lands on the previous local date even across DST.
 */
export function getLateNightKey(actor: PlayerId, epochMs: number): string | null {
  const tz = PLAYERS[actor].timezone;
  const z = getZonedParts(epochMs, tz);
  if (z.hour >= 22) {
    return `${actor}:${z.localDate}`;
  }
  if (z.hour < 5) {
    const prev = getZonedParts(epochMs - 6 * 3600_000, tz);
    return `${actor}:${prev.localDate}`;
  }
  return null;
}

export function computePetConditionProgress(
  snapshot: RoomSnapshot,
  petId: PetId
): PetConditionProgress {
  const c = snapshot.petPacing.counters;
  const th = PET_PACING_CONFIG.thresholds;
  const tier = PETS[petId].tier;

  const done = (
    current: number,
    target: number,
    unitKey: PetConditionProgress['unitKey'],
    met: boolean,
    details: PetConditionProgress['details'] = {}
  ): PetConditionProgress => ({
    petId,
    tier,
    met,
    ratio: Math.max(0, Math.min(1, target > 0 ? current / target : 1)),
    current: Math.min(current, target),
    target,
    unitKey,
    details,
  });

  switch (petId) {
    case 'g01':
      return done(1, 1, 'starter', true);
    case 'c03':
      return done(
        c.claimedBasketIds.length,
        th.c03Baskets,
        'baskets',
        c.claimedBasketIds.length >= th.c03Baskets
      );
    case 'c02':
      return done(
        c.hotDishCount,
        th.c02HotDishes,
        'hot_dishes',
        c.hotDishCount >= th.c02HotDishes
      );
    case 'c01':
      return done(
        c.dailyCnRecipes.length,
        th.c01DailyCnDistinct,
        'daily_cn_distinct',
        c.dailyCnRecipes.length >= th.c01DailyCnDistinct,
        { seenRecipeIds: [...c.dailyCnRecipes] }
      );
    case 'g02':
      return done(
        c.dachshundDishCount,
        th.g02TargetDishes,
        'dachshund_dishes',
        c.dachshundDishCount >= th.g02TargetDishes
      );
    case 'c04': {
      const hasSalmonOrAvocado = c.fusionRecipes.some((rid) => {
        const def = RECIPES[rid as RecipeId];
        return (
          def?.category === 'fusion' &&
          (def.ingredients.includes('ing_cl_salmon') ||
            def.ingredients.includes('ing_cl_avocado'))
        );
      });
      const met = c.fusionRecipes.length >= th.c04FusionDistinct && hasSalmonOrAvocado;
      return done(
        c.fusionRecipes.length,
        th.c04FusionDistinct,
        'fusion_distinct',
        met,
        { hasFusionSalmonOrAvocado: hasSalmonOrAvocado, seenRecipeIds: [...c.fusionRecipes] }
      );
    }
    case 'c05':
      return done(
        c.lateNightKeys.length,
        th.c05LateNightsDistinct,
        'late_nights',
        c.lateNightKeys.length >= th.c05LateNightsDistinct
      );
    case 'g03':
      return done(
        c.fulfilledOrderIds.length,
        th.g03OrdersFulfilled,
        'orders_fulfilled',
        c.fulfilledOrderIds.length >= th.g03OrdersFulfilled
      );
    case 'g04':
      return done(
        c.claimedLeftMealIds.length,
        th.g04LeftMealsClaimed,
        'left_meals_claimed',
        c.claimedLeftMealIds.length >= th.g04LeftMealsClaimed
      );
    case 'c06':
      return done(
        c.completedRelayIds.length,
        th.c06NormalRelays,
        'relays',
        c.completedRelayIds.length >= th.c06NormalRelays
      );
    case 'g05': {
      const met =
        c.completedRelayIds.length >= th.g05NormalRelays &&
        c.completedRelayD17Count >= 1 &&
        c.completedRelayD19Count >= 1;
      return done(
        c.completedRelayIds.length,
        th.g05NormalRelays,
        'relays_d17_d19',
        met,
        { d17Done: c.completedRelayD17Count, d19Done: c.completedRelayD19Count }
      );
    }
    case 'g06': {
      const petsAt60 = countPetsAtBond(snapshot, 60);
      const met =
        c.mutualHelpKeys.length >= th.g06MutualHelps && petsAt60 >= th.g06PetsAtBond60;
      return done(
        c.mutualHelpKeys.length,
        th.g06MutualHelps,
        'mutual_helps_and_bond',
        met,
        { petsAtBond60: petsAt60, petsAtBond60Target: th.g06PetsAtBond60 }
      );
    }
  }
}

/**
 * Evaluates cumulative attraction conditions and records newly qualified candidates with
 * `metAt` + `metBy` (locking future naming right). NEVER writes `unlockedAt`!
 */
export function evaluateAllCandidates(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  nowMs: number
): PetId[] {
  const newlyMet: PetId[] = [];
  for (const petId of PET_IDS) {
    if (petId === 'g01') continue;
    if (snapshot.pets[petId]?.unlockedAt !== null) continue;
    if (snapshot.petPacing.candidates[petId]) continue;
    const progress = computePetConditionProgress(snapshot, petId);
    if (progress.met) {
      snapshot.petPacing.candidates[petId] = {
        petId,
        metAt: nowMs,
        metBy: actor,
      };
      newlyMet.push(petId);
    }
  }
  return newlyMet;
}

function addMutualHelpOnce(
  snapshot: RoomSnapshot,
  sourceKey: string,
  kind: 'relay' | 'order' | 'left_meal' | 'rescue',
  actor: PlayerId,
  at: number
): boolean {
  const c = snapshot.petPacing.counters;
  if (c.mutualHelpKeys.includes(sourceKey)) return false;
  c.mutualHelpKeys.push(sourceKey);
  c.mutualHelpRecords.push({ sourceKey, kind, actor, at });
  if (c.mutualHelpRecords.length > 200) {
    c.mutualHelpRecords = c.mutualHelpRecords.slice(-200);
  }
  return true;
}

export function recordPacingBasketClaimed(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  basketId: string,
  nowMs: number
): void {
  const c = snapshot.petPacing.counters;
  if (!c.claimedBasketIds.includes(basketId)) {
    c.claimedBasketIds.push(basketId);
  }
  evaluateAllCandidates(snapshot, actor, nowMs);
}

export function recordPacingDishCooked(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  nowMs: number
): void {
  const def = RECIPES[recipeId];
  if (!def || def.isRelay) return;
  const c = snapshot.petPacing.counters;
  if (def.isHotDish) {
    c.hotDishCount += 1;
  }
  if (def.category === 'daily_cn' && !c.dailyCnRecipes.includes(recipeId)) {
    c.dailyCnRecipes.push(recipeId);
  }
  if (DACHSHUND_RECIPES.has(recipeId)) {
    c.dachshundDishCount += 1;
  }
  if (def.category === 'fusion' && !c.fusionRecipes.includes(recipeId)) {
    c.fusionRecipes.push(recipeId);
  }
  evaluateAllCandidates(snapshot, actor, nowMs);
}

export function recordPacingLateNightMealLeft(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  mealId: string,
  fulfilledOrderId: string | null,
  nowMs: number
): void {
  const c = snapshot.petPacing.counters;
  const nightKey = getLateNightKey(actor, nowMs);
  if (nightKey && !c.lateNightKeys.includes(nightKey)) {
    c.lateNightKeys.push(nightKey);
  }
  if (fulfilledOrderId) {
    if (!c.fulfilledOrderIds.includes(fulfilledOrderId)) {
      c.fulfilledOrderIds.push(fulfilledOrderId);
    }
    // Canonical source key is `meal:${mealId}` so later claiming the same meal never double-counts G06.
    addMutualHelpOnce(snapshot, `meal:${mealId}`, 'order', actor, nowMs);
  }
  evaluateAllCandidates(snapshot, actor, nowMs);
}

export function recordPacingLeftMealClaimed(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  mealId: string,
  nowMs: number
): void {
  const c = snapshot.petPacing.counters;
  if (!c.claimedLeftMealIds.includes(mealId)) {
    c.claimedLeftMealIds.push(mealId);
  }
  // Canonical source key `meal:${mealId}` dedupes if this meal already fulfilled a quick order.
  addMutualHelpOnce(snapshot, `meal:${mealId}`, 'left_meal', actor, nowMs);
  evaluateAllCandidates(snapshot, actor, nowMs);
}

export function recordPacingRelayCompleted(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  relayId: string,
  recipeId: RecipeId,
  fulfilledOrderId: string | null,
  nowMs: number
): void {
  const c = snapshot.petPacing.counters;
  if (!c.completedRelayIds.includes(relayId)) {
    c.completedRelayIds.push(relayId);
    if (recipeId === 'd17') c.completedRelayD17Count += 1;
    if (recipeId === 'd19') c.completedRelayD19Count += 1;
  }
  if (fulfilledOrderId && !c.fulfilledOrderIds.includes(fulfilledOrderId)) {
    c.fulfilledOrderIds.push(fulfilledOrderId);
  }
  // Canonical source key is `relay:${relayId}` so a relay that also completes an order counts ONCE for G06.
  addMutualHelpOnce(snapshot, `relay:${relayId}`, 'relay', actor, nowMs);
  evaluateAllCandidates(snapshot, actor, nowMs);
}

export function recordPacingRescueCompleted(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  episodeId: string,
  nowMs: number
): void {
  addMutualHelpOnce(snapshot, `rescue:${episodeId}`, 'rescue', actor, nowMs);
  evaluateAllCandidates(snapshot, actor, nowMs);
}

// === Permanent Growth Milestones ===

export function grantPetMilestoneIfNew(
  snapshot: RoomSnapshot,
  petId: PetId,
  kind: PetMilestoneKind,
  achievedAt: number
): boolean {
  const key = `${petId}:${kind}`;
  if (snapshot.petPacing.milestones.some((m) => m.key === key)) return false;
  const record: PetMilestoneRecord = {
    key,
    kind,
    petId,
    achievedAt,
    notifiedAt: null,
  };
  snapshot.petPacing.milestones.push(record);
  if (!snapshot.petPacing.pendingMilestoneNoticeKeys.includes(key)) {
    snapshot.petPacing.pendingMilestoneNoticeKeys.push(key);
  }
  return true;
}

export function syncPetMilestones(snapshot: RoomSnapshot, nowMs: number): boolean {
  let changed = false;
  for (const petId of PET_IDS) {
    const p = snapshot.pets[petId];
    if (!p || p.unlockedAt === null) continue;
    const elapsedDays = (nowMs - p.unlockedAt) / DAY_MS;
    if (elapsedDays >= 7 && grantPetMilestoneIfNew(snapshot, petId, 'day7', nowMs)) changed = true;
    if (elapsedDays >= 30 && grantPetMilestoneIfNew(snapshot, petId, 'day30', nowMs)) changed = true;
    if (elapsedDays >= 100 && grantPetMilestoneIfNew(snapshot, petId, 'day100', nowMs)) changed = true;
    if (elapsedDays >= 365 && grantPetMilestoneIfNew(snapshot, petId, 'anniversary_1y', nowMs)) changed = true;
    if (p.bond >= PET_PACING_CONFIG.maxBond && grantPetMilestoneIfNew(snapshot, petId, 'max_bond', nowMs)) {
      changed = true;
    }
    const careSeats = p.careSeats ?? [];
    if (
      careSeats.includes('cn') &&
      careSeats.includes('cl') &&
      grantPetMilestoneIfNew(snapshot, petId, 'first_both_care', nowMs)
    ) {
      changed = true;
    }
  }
  return changed;
}

export function acknowledgePetMilestones(
  snapshot: RoomSnapshot,
  actionId: string,
  nowMs: number
): boolean {
  if (hasProcessedAction(snapshot, actionId)) return false;
  if (snapshot.petPacing.pendingMilestoneNoticeKeys.length === 0) return false;
  const pendingSet = new Set(snapshot.petPacing.pendingMilestoneNoticeKeys);
  for (const m of snapshot.petPacing.milestones) {
    if (pendingSet.has(m.key) && m.notifiedAt === null) {
      m.notifiedAt = nowMs;
    }
  }
  snapshot.petPacing.pendingMilestoneNoticeKeys = [];
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return true;
}

// === Visitor State Machine ===

export function hasBondGatePassed(snapshot: RoomSnapshot, rule: PetPacingTierRule): boolean {
  return countPetsAtBond(snapshot, rule.minBondThreshold) >= rule.minBondPetsCount;
}

function chooseTraceHintKind(petId: PetId): ActiveVisitorState['traceHintKind'] {
  if (petId === 'c03' || petId === 'c02') return 'basket_fur';
  if (petId === 'g02' || petId === 'g04' || petId === 'g06') return 'door_watch';
  return 'pawprints';
}

function updateVisitorReadiness(
  visitor: ActiveVisitorState,
  readyTimeT: number,
  nowMs: number
): boolean {
  if (visitor.stage === 'trace') return false;
  const cnFirst = visitor.interactions.cn.firstAt;
  const clFirst = visitor.interactions.cl.firstAt;
  const bothInteracted = visitor.interactions.cn.count > 0 && visitor.interactions.cl.count > 0;
  const earliestInteraction =
    cnFirst !== null && clFirst !== null
      ? Math.min(cnFirst, clFirst)
      : (cnFirst ?? clFirst);
  const soloReady =
    earliestInteraction !== null &&
    nowMs >= earliestInteraction + PET_PACING_CONFIG.soloWelcomeDelayMs;

  if ((bothInteracted || soloReady) && nowMs >= readyTimeT) {
    if (visitor.stage !== 'ready_to_welcome') {
      visitor.stage = 'ready_to_welcome';
      visitor.readyAt = nowMs;
      return true;
    }
  }
  return false;
}

/**
 * Pure time-sync pass for V2.2.1 pet pacing:
 * - Never writes `unlockedAt` or auto-adopts!
 * - Never runs before the first seat confirms entry (`lastAdoptionAt !== null`).
 * - Offline 30+ day reconnect spawns at most ONE trace and NEVER chains/backfills pets.
 * - Never displaces an active visitor.
 */
export function syncPetPacing(snapshot: RoomSnapshot, nowMs: number): boolean {
  let changed = false;
  const adopted = countAdoptedPets(snapshot);
  if (snapshot.petPacing.totalAdopted !== adopted) {
    snapshot.petPacing.totalAdopted = adopted;
    changed = true;
  }

  // Re-evaluate G06 in case bond threshold (5 pets >= 60) was just crossed without a new event.
  const g06Candidates = evaluateAllCandidates(
    snapshot,
    snapshot.petPacing.candidates.g06?.metBy ?? 'cn',
    nowMs
  );
  if (g06Candidates.length > 0) changed = true;

  if (syncPetMilestones(snapshot, nowMs)) changed = true;

  if (adopted >= PET_IDS.length) {
    if (snapshot.petPacing.activeVisitor !== null) {
      snapshot.petPacing.activeVisitor = null;
      changed = true;
    }
    return changed;
  }

  const lastAdoptionAt = snapshot.petPacing.lastAdoptionAt;
  if (lastAdoptionAt === null) {
    // Brand-new room before any seat confirmed identity: cooldown has not begun yet.
    return changed;
  }

  const rule = getCurrentPacingRule(adopted);
  if (!rule) return changed;
  const readyTimeT = lastAdoptionAt + rule.minIntervalMs;

  // Guard against active visitor already being adopted
  if (snapshot.petPacing.activeVisitor) {
    const v = snapshot.petPacing.activeVisitor;
    if (snapshot.pets[v.petId]?.unlockedAt !== null) {
      snapshot.petPacing.activeVisitor = null;
      return true;
    }
    if (
      v.stage === 'trace' &&
      nowMs >= v.traceStartedAt + PET_PACING_CONFIG.traceToVisitDelayMs
    ) {
      v.stage = 'visiting';
      v.visitingStartedAt = nowMs;
      changed = true;
      appendRoomEvent(snapshot, v.attractedBy, 'visitor_arrived', `varr_${v.petId}_${nowMs}`, nowMs, {
        petId: v.petId,
      });
    }
    if (updateVisitorReadiness(v, readyTimeT, nowMs)) {
      changed = true;
    }
    return changed;
  }

  // No active visitor: only spawn a trace inside [T - 36h, infinity) when bond gate is met.
  if (nowMs < readyTimeT - PET_PACING_CONFIG.traceLeadBeforeReadyMs) {
    return changed;
  }
  if (!hasBondGatePassed(snapshot, rule)) {
    return changed;
  }

  const eligible = Object.values(snapshot.petPacing.candidates)
    .filter((cand): cand is NonNullable<typeof cand> => {
      if (!cand) return false;
      if (cand.petId === 'g01') return false;
      if (snapshot.pets[cand.petId]?.unlockedAt !== null) return false;
      return PETS[cand.petId].tier <= rule.maxTier;
    })
    .sort((a, b) => a.metAt - b.metAt || a.petId.localeCompare(b.petId));

  if (eligible.length === 0) return changed;

  const picked = eligible[0];
  snapshot.petPacing.activeVisitor = {
    petId: picked.petId,
    stage: 'trace',
    metAt: picked.metAt,
    attractedBy: picked.metBy,
    traceStartedAt: nowMs,
    visitingStartedAt: null,
    interactions: {
      cn: emptySeatInteraction(),
      cl: emptySeatInteraction(),
    },
    readyAt: null,
    traceHintKind: chooseTraceHintKind(picked.petId),
  };
  appendRoomEvent(
    snapshot,
    picked.metBy,
    'visitor_trace',
    `vtrace_${picked.petId}_${nowMs}`,
    nowMs,
    { petId: picked.petId, hintKind: snapshot.petPacing.activeVisitor.traceHintKind }
  );
  return true;
}

/**
 * Free visitor interaction (`greet` / `gentle_pat` / `offer_water`).
 * Never consumes rare dishes, never touches bond/stamps/rotation/care!
 */
export function interactWithVisitor(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  expectedPetId: PetId,
  kind: VisitorInteractionKind,
  actionId: string,
  nowMs: number
): VisitorInteractResult {
  if (hasProcessedAction(snapshot, actionId)) {
    const v = snapshot.petPacing.activeVisitor;
    return {
      ok: true,
      snapshot,
      stage: v?.stage,
      readyToWelcome: v?.stage === 'ready_to_welcome',
    };
  }
  syncPetPacing(snapshot, nowMs);
  const v = snapshot.petPacing.activeVisitor;
  if (!v) return { ok: false, snapshot, errorKey: 'error.noActiveVisitor' };
  if (v.petId !== expectedPetId) return { ok: false, snapshot, errorKey: 'error.visitorChanged' };
  if (v.stage === 'trace') return { ok: false, snapshot, errorKey: 'error.visitorNotReady' };

  const slot = v.interactions[actor];
  const isFirstForSeat = slot.count === 0;
  slot.count += 1;
  slot.firstAt = slot.firstAt ?? nowMs;
  slot.lastAt = nowMs;
  slot.lastKind = kind;
  if (!slot.kindsUsed.includes(kind)) {
    slot.kindsUsed.push(kind);
  }

  const rule = getCurrentPacingRule(countAdoptedPets(snapshot));
  if (rule && snapshot.petPacing.lastAdoptionAt !== null) {
    updateVisitorReadiness(v, snapshot.petPacing.lastAdoptionAt + rule.minIntervalMs, nowMs);
  }

  recordProcessedAction(snapshot, actionId);
  if (isFirstForSeat) {
    appendRoomEvent(snapshot, actor, 'visitor_interacted', actionId, nowMs, {
      petId: v.petId,
      kind,
    });
  }
  snapshot.updatedAt = nowMs;
  return {
    ok: true,
    snapshot,
    stage: v.stage,
    readyToWelcome: v.stage === 'ready_to_welcome',
  };
}

/**
 * Explicit player confirmation adopting the ready visitor.
 * Naming right stays locked to `activeVisitor.attractedBy` regardless of who clicks welcome!
 */
export function welcomeVisitorPet(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  expectedPetId: PetId,
  actionId: string,
  nowMs: number
): WelcomeVisitorResult {
  if (hasProcessedAction(snapshot, actionId)) {
    const existing = snapshot.pets[expectedPetId];
    if (existing?.unlockedAt !== null) {
      return {
        ok: true,
        snapshot,
        petId: expectedPetId,
        unlockedBy: existing.unlockedBy ?? actor,
        welcomedBy: existing.welcomedBy ?? actor,
        alreadyWelcomed: true,
      };
    }
    return { ok: false, snapshot, errorKey: 'error.visitorAlreadyWelcomed' };
  }

  syncPetPacing(snapshot, nowMs);
  const v = snapshot.petPacing.activeVisitor;
  if (!v) {
    if (snapshot.pets[expectedPetId]?.unlockedAt !== null) {
      return { ok: false, snapshot, errorKey: 'error.visitorAlreadyWelcomed' };
    }
    return { ok: false, snapshot, errorKey: 'error.noActiveVisitor' };
  }
  if (v.petId !== expectedPetId) {
    return { ok: false, snapshot, errorKey: 'error.visitorChanged' };
  }

  const adoptedBefore = countAdoptedPets(snapshot);
  const rule = getCurrentPacingRule(adoptedBefore);
  const lastAdoptionAt = snapshot.petPacing.lastAdoptionAt;
  if (
    !rule ||
    lastAdoptionAt === null ||
    nowMs < lastAdoptionAt + rule.minIntervalMs ||
    v.stage !== 'ready_to_welcome'
  ) {
    return { ok: false, snapshot, errorKey: 'error.visitorNotReady' };
  }

  const pet = snapshot.pets[v.petId];
  if (!pet || pet.unlockedAt !== null) {
    snapshot.petPacing.activeVisitor = null;
    return { ok: false, snapshot, errorKey: 'error.visitorAlreadyWelcomed' };
  }

  const participants: PlayerId[] = (['cn', 'cl'] as PlayerId[]).filter(
    (seat) => v.interactions[seat].count > 0
  );

  pet.unlockedAt = nowMs;
  pet.unlockedBy = v.attractedBy; // Locked to first attractor seat — clicker never steals it!
  pet.welcomedBy = actor;
  pet.firstMetAt = v.metAt;
  pet.traceStartedAt = v.traceStartedAt;
  pet.participants = participants;
  pet.bond = PET_PACING_CONFIG.newAdoptedBond;
  pet.stage = 1;

  snapshot.petPacing.pastVisitors[v.petId] = structuredClone(v);
  snapshot.petPacing.activeVisitor = null;
  snapshot.petPacing.lastAdoptionAt = nowMs;
  snapshot.petPacing.totalAdopted = countAdoptedPets(snapshot);

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'pet_arrived', actionId, nowMs, {
    petId: v.petId,
    welcomedBy: actor,
    unlockedBy: pet.unlockedBy,
    firstMetAt: v.metAt,
  });

  syncPetMilestones(snapshot, nowMs);
  snapshot.stateVersion += 1;
  snapshot.updatedAt = nowMs;

  return {
    ok: true,
    snapshot,
    petId: v.petId,
    unlockedBy: pet.unlockedBy,
    welcomedBy: actor,
  };
}

/** Structured growth archive view for Codex & PetDetailDrawer. */
export function getPetGrowthArchive(snapshot: RoomSnapshot, petId: PetId, nowMs: number) {
  const p = snapshot.pets[petId];
  const def = PETS[petId];
  const band = getGrowthBand(p?.bond ?? 0);
  const adopted = p?.unlockedAt !== null;
  const daysHome =
    adopted && p.unlockedAt !== null ? Math.max(1, Math.floor((nowMs - p.unlockedAt) / DAY_MS) + 1) : 0;
  const milestones = snapshot.petPacing.milestones.filter((m) => m.petId === petId);
  return {
    petId,
    adopted,
    tier: def.tier,
    bond: p?.bond ?? 0,
    band,
    firstMetAt: p?.firstMetAt ?? snapshot.petPacing.candidates[petId]?.metAt ?? null,
    traceStartedAt:
      p?.traceStartedAt ??
      (snapshot.petPacing.activeVisitor?.petId === petId
        ? snapshot.petPacing.activeVisitor.traceStartedAt
        : null),
    adoptedAt: p?.unlockedAt ?? null,
    daysHome,
    unlockedBy: p?.unlockedBy ?? null,
    welcomedBy: p?.welcomedBy ?? null,
    renamedBy: p?.renamedBy ?? null,
    participants: p?.participants ?? [],
    careSeats: p?.careSeats ?? [],
    totalPats: p?.totalPats ?? 0,
    totalFeeds: p?.totalFeeds ?? 0,
    keepsakeUnlocked: p?.giftUnlockedAt !== null,
    milestones,
    favoriteRecipes: def.favoriteRecipes,
    conditionProgress: computePetConditionProgress(snapshot, petId),
  };
}

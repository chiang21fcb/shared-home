import { APP_CONFIG, PET_PACING_CONFIG, PLAYERS } from '@/data/config';
import { PET_IDS } from '@/data/pets';
import { RECIPES } from '@/data/recipes';
import { LEGACY_ACCESSORY_TO_GOOD, SERIES_1_CARDS } from '@/data/v2Series';
import { ROOM_SLOT_IDS } from '@/data/v22/goods';
import type {
  LegacyAccessoryId,
  MigrationReport,
  PetId,
  PlayerId,
  RecipeId,
  RoomMemberState,
  RoomSnapshot,
  SeriesCardId,
  SeriesCardState,
  TutorialState,
} from '@/types/game';
import { createEmptySeriesState, createInitialSeriesAndPacks } from '@/game/v2/seriesState';
import { createInitialWishes } from '@/game/v2/wishes';
import { createInitialGoodsState } from '@/game/v22/goodsEngine';
import { createInitialChristmasState } from '@/game/v22/christmasEngine';
import { createInitialCatchGameState } from '@/game/v22/catchService';
import {
  countAdoptedPets,
  createInitialPetPacingState,
  syncPetMilestones,
} from '@/game/pets/petPacingEngine';

function createLegacyTutorial(nowMs: number): TutorialState {
  return {
    step: 0,
    completedSteps: [],
    skipped: false,
    completed: false,
    rewardClaimed: false,
    kitRequested: false,
    startedAt: nowMs,
    updatedAt: nowMs,
  };
}

function mapLegacyCardId(id: string): { mapped: string; wasLegacy: boolean } {
  if (id in LEGACY_ACCESSORY_TO_GOOD) {
    return {
      mapped: LEGACY_ACCESSORY_TO_GOOD[id as LegacyAccessoryId],
      wasLegacy: true,
    };
  }
  return { mapped: id, wasLegacy: false };
}

function hasCardConflict(a: SeriesCardState, b: SeriesCardState): boolean {
  const bothOwned = a.ownedAt !== null && b.ownedAt !== null;
  const bothReserved =
    a.reservedPackId !== null && b.reservedPackId !== null && a.reservedPackId !== b.reservedPackId;
  const oneOwnedOneReserved =
    (a.ownedAt !== null && b.reservedPackId !== null) ||
    (b.ownedAt !== null && a.reservedPackId !== null);
  return bothOwned || bothReserved || oneOwnedOneReserved;
}

function mergeCardState(target: SeriesCardState, incoming: SeriesCardState): SeriesCardState {
  return {
    cardId: target.cardId,
    ownedAt: target.ownedAt ?? incoming.ownedAt,
    ownedBy: target.ownedBy ?? incoming.ownedBy,
    sourcePackId: target.sourcePackId ?? incoming.sourcePackId,
    reservedPackId: target.ownedAt !== null || incoming.ownedAt !== null
      ? null
      : (target.reservedPackId ?? incoming.reservedPackId),
    reservedFor: target.ownedAt !== null || incoming.ownedAt !== null
      ? null
      : (target.reservedFor ?? incoming.reservedFor),
    reservedKind: target.ownedAt !== null || incoming.ownedAt !== null
      ? null
      : (target.reservedKind ?? incoming.reservedKind),
  };
}

export interface UpgradeResult {
  ok: boolean;
  snapshot?: RoomSnapshot;
  report: MigrationReport;
  errorKey?: 'error.migrationConflict' | 'error.migrationInvalid';
}

/**
 * Pure, non-destructive, idempotent V1/V2.1 -> V2.2 (`schemaVersion = 3`) copy upgrade helper.
 * NEVER mutates `raw` and returns explicit conflict diagnostics on mixed legacy/new ID collisions
 * so callers can roll back cleanly without corrupting the source save.
 */
export function upgradeSnapshotCopy(
  raw: unknown,
  nowMs: number,
  options: { seedV2Content?: boolean } = {}
): UpgradeResult {
  const seedV2Content = options.seedV2Content !== false;
  const report: MigrationReport = {
    fromSchemaVersion: 1,
    toSchemaVersion: APP_CONFIG.schemaVersion,
    mappedCards: 0,
    mappedPacks: 0,
    mappedEvents: 0,
    mappedFootprints: 0,
    removedWornAccessories: 0,
    warnings: [],
    conflicts: [],
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    report.conflicts.push('Snapshot payload is not a plain object');
    return { ok: false, report, errorKey: 'error.migrationInvalid' };
  }

  const rawRec = raw as Record<string, unknown>;
  const isPlainObj = (val: unknown): val is Record<string, unknown> =>
    typeof val === 'object' && val !== null && !Array.isArray(val);
  const requiredArrayFields = [
    'baskets',
    'notes',
    'collectibles',
    'events',
    'processedActionIds',
    'footprints',
    'timelineStamps',
    'packs',
    'wishes',
  ];
  for (const field of requiredArrayFields) {
    if (field in rawRec && rawRec[field] !== undefined && !Array.isArray(rawRec[field])) {
      report.conflicts.push(`Field "${field}" must be an array`);
      return { ok: false, report, errorKey: 'error.migrationInvalid' };
    }
  }
  const requiredObjectFields = [
    'inventory',
    'pets',
    'recipes',
    'members',
    'care',
    'stats',
    'orders',
    'tutorials',
    'series',
    'stampCard',
  ];
  for (const field of requiredObjectFields) {
    if (field in rawRec && rawRec[field] !== undefined && !isPlainObj(rawRec[field])) {
      report.conflicts.push(`Field "${field}" must be an object`);
      return { ok: false, report, errorKey: 'error.migrationInvalid' };
    }
  }
  if (isPlainObj(rawRec.stampCard)) {
    for (const sub of ['slots', 'processedLoopKeys']) {
      if (sub in rawRec.stampCard && rawRec.stampCard[sub] !== undefined && !Array.isArray(rawRec.stampCard[sub])) {
        report.conflicts.push(`Field "stampCard.${sub}" must be an array`);
        return { ok: false, report, errorKey: 'error.migrationInvalid' };
      }
    }
  }
  if (isPlainObj(rawRec.series)) {
    if ('cards' in rawRec.series && rawRec.series.cards !== undefined && !Array.isArray(rawRec.series.cards)) {
      report.conflicts.push('Field "series.cards" must be an array');
      return { ok: false, report, errorKey: 'error.migrationInvalid' };
    }
    if ('reviews' in rawRec.series && rawRec.series.reviews !== undefined && !Array.isArray(rawRec.series.reviews)) {
      report.conflicts.push('Field "series.reviews" must be an array');
      return { ok: false, report, errorKey: 'error.migrationInvalid' };
    }
  }

  const source = structuredClone(raw) as Record<string, unknown>;
  report.fromSchemaVersion =
    typeof source.schemaVersion === 'number' ? source.schemaVersion : 1;

  // Detect & strip retired V2.1 wornAccessories
  if ('wornAccessories' in source) {
    const worn = source.wornAccessories;
    if (worn && typeof worn === 'object') {
      report.removedWornAccessories = Object.values(worn as Record<string, unknown>).filter(
        Boolean
      ).length;
    }
    delete source.wornAccessories;
  }

  const s = source as unknown as RoomSnapshot;
  s.roomId = s.roomId || 'local-shared-home-1f';
  s.schemaVersion = APP_CONFIG.schemaVersion;
  s.stateVersion = s.stateVersion ?? 1;
  s.createdAt = s.createdAt ?? nowMs;
  s.updatedAt = s.updatedAt ?? nowMs;
  s.inventory = s.inventory ?? ({} as RoomSnapshot['inventory']);
  s.baskets = s.baskets ?? [];
  s.pets = s.pets ?? ({} as RoomSnapshot['pets']);
  s.recipes = s.recipes ?? {};
  s.leftMeals = s.leftMeals ?? { cn: null, cl: null };
  s.attractingDish = s.attractingDish ?? null;
  s.notes = s.notes ?? [];
  s.collectibles = s.collectibles ?? [];
  s.events = s.events ?? [];
  s.processedActionIds = s.processedActionIds ?? [];

  for (const seat of ['cn', 'cl'] as PlayerId[]) {
    const existing = s.members?.[seat];
    const fallback: RoomMemberState = {
      playerId: seat,
      displayName: PLAYERS[seat].shortLabel[seat === 'cn' ? 'zh-CN' : 'es-CL'],
      locale: PLAYERS[seat].defaultLocale,
      lastSeenAt: nowMs,
      lastReadEventId: null,
      enteredCount: 0,
      shareFootprints: true,
      mapPlaques: null,
    };
    s.members = s.members ?? ({} as RoomSnapshot['members']);
    s.members[seat] = {
      ...fallback,
      ...existing,
      shareFootprints: existing?.shareFootprints ?? true,
      mapPlaques: existing?.mapPlaques ?? null,
    };
  }

  for (const petId of PET_IDS) {
    const pet = s.pets[petId];
    if (!pet) continue;
    pet.unlockedBy = (pet as { unlockedBy?: PlayerId | null }).unlockedBy ?? null;
    pet.welcomedBy = pet.welcomedBy ?? null;
    pet.firstMetAt = pet.firstMetAt ?? null;
    pet.traceStartedAt = pet.traceStartedAt ?? null;
    pet.participants = Array.isArray(pet.participants) ? pet.participants : [];
    pet.totalPats = typeof pet.totalPats === 'number' ? pet.totalPats : 0;
    pet.totalFeeds = typeof pet.totalFeeds === 'number' ? pet.totalFeeds : 0;
    pet.careSeats = Array.isArray(pet.careSeats) ? pet.careSeats : [];
    pet.dailyPatCounts = pet.dailyPatCounts ?? {};
    pet.dailyFeedCounts = pet.dailyFeedCounts ?? {};
    pet.memo = pet.memo ?? '';
  }

  s.care = s.care ?? {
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
  };
  s.care.lastCareFootprintId = s.care.lastCareFootprintId ?? null;

  const oldStats = s.stats ?? ({} as RoomSnapshot['stats']);
  s.stats = {
    totalRelaysCompleted: oldStats.totalRelaysCompleted ?? 0,
    totalRescuesCompleted: oldStats.totalRescuesCompleted ?? 0,
    totalBothOnlineCount: oldStats.totalBothOnlineCount ?? 0,
    lastBothOnlineAt: oldStats.lastBothOnlineAt ?? null,
    seasonsSeen: oldStats.seasonsSeen ?? [],
    basketRotationCursor: oldStats.basketRotationCursor ?? { cn: 0, cl: 0 },
    petGiftPityCounter: oldStats.petGiftPityCounter ?? 0,
    lastDailyStampDate: oldStats.lastDailyStampDate ?? { cn: null, cl: null },
    weeklyLoopStamps: oldStats.weeklyLoopStamps ?? {},
    weeklyExchangeCounts: oldStats.weeklyExchangeCounts ?? {},
    totalPacksOpened: oldStats.totalPacksOpened ?? 0,
    totalOrdersFulfilled: oldStats.totalOrdersFulfilled ?? 0,
    totalWishesCompleted: oldStats.totalWishesCompleted ?? 0,
  };

  if (s.relayPot) {
    s.relayPot = {
      ...s.relayPot,
      orderId: (s.relayPot as { orderId?: string | null }).orderId ?? null,
    };
  }

  s.footprints = s.footprints ?? [];
  s.timelineStamps = s.timelineStamps ?? [];
  s.stampCard = s.stampCard ?? {
    slots: [],
    totalIssued: 0,
    packsEarned: 0,
    processedLoopKeys: [],
  };
  s.stampCard.slots = s.stampCard.slots ?? [];
  s.stampCard.processedLoopKeys = s.stampCard.processedLoopKeys ?? [];

  // Map series cards & detect mixed legacy/new ID conflicts
  if (!s.series || !Array.isArray(s.series.cards) || s.series.cards.length === 0) {
    if (seedV2Content) {
      const initial = createInitialSeriesAndPacks(nowMs);
      s.series = initial.series;
      s.packs = initial.packs;
    } else {
      // Cloud V1 snapshots stay read-only safe: never seed local welcome packs!
      s.series = createEmptySeriesState();
      s.packs = [];
    }
  } else {
    const canonicalById = new Map<SeriesCardId, SeriesCardState>();
    for (const def of SERIES_1_CARDS) {
      canonicalById.set(def.id, {
        cardId: def.id,
        ownedAt: null,
        ownedBy: null,
        sourcePackId: null,
        reservedPackId: null,
        reservedFor: null,
        reservedKind: null,
      });
    }

    const seenIncoming = new Map<string, SeriesCardState>();
    for (const rawCard of s.series.cards) {
      const { mapped, wasLegacy } = mapLegacyCardId(String(rawCard.cardId));
      const targetId = mapped as SeriesCardId;
      if (!canonicalById.has(targetId)) {
        report.warnings.push(`Unknown card ID ignored: ${String(rawCard.cardId)}`);
        continue;
      }
      if (wasLegacy) report.mappedCards += 1;

      const normalized: SeriesCardState = {
        cardId: targetId,
        ownedAt: rawCard.ownedAt ?? null,
        ownedBy: rawCard.ownedBy ?? null,
        sourcePackId: rawCard.sourcePackId ?? null,
        reservedPackId: rawCard.reservedPackId ?? null,
        reservedFor: rawCard.reservedFor ?? null,
        reservedKind: rawCard.reservedKind ?? null,
      };

      const prevIncoming = seenIncoming.get(targetId);
      if (prevIncoming) {
        if (hasCardConflict(prevIncoming, normalized)) {
          report.conflicts.push(
            `Conflicting duplicate card entries mapped to ${targetId} (${String(rawCard.cardId)})`
          );
          return { ok: false, report, errorKey: 'error.migrationConflict' };
        }
        const merged = mergeCardState(prevIncoming, normalized);
        seenIncoming.set(targetId, merged);
        canonicalById.set(targetId, merged);
      } else {
        seenIncoming.set(targetId, normalized);
        canonicalById.set(targetId, normalized);
      }
    }

    s.series.seriesId = 'antipode-1';
    s.series.cards = SERIES_1_CARDS.map((def) => canonicalById.get(def.id)!);
    s.series.reviews = (s.series.reviews ?? []).map((rev) => {
      const { mapped } = mapLegacyCardId(String(rev.cardId));
      return { ...rev, cardId: mapped as SeriesCardId };
    });
    s.series.extraCredits = s.series.extraCredits ?? 0;
    s.series.welcomeIssued = s.series.welcomeIssued ?? { cn: false, cl: false };
    s.series.nextPackSerial = s.series.nextPackSerial ?? 1;

    // Map packs.cardId without ever re-issuing welcome packs!
    const existingPacks = Array.isArray(s.packs) ? s.packs : [];
    const seenPackIds = new Set<string>();
    const cardOwners = new Map<string, string>();
    s.packs = existingPacks.map((pack) => {
      const { mapped, wasLegacy } = mapLegacyCardId(String(pack.cardId));
      if (wasLegacy) report.mappedPacks += 1;
      if (seenPackIds.has(pack.id)) {
        report.conflicts.push(`Duplicate pack id detected: ${pack.id}`);
      } else {
        seenPackIds.add(pack.id);
      }
      const existingHolder = cardOwners.get(mapped);
      if (existingHolder && existingHolder !== pack.id) {
        report.conflicts.push(
          `Multiple packs reference mapped card ${mapped}: ${existingHolder} and ${pack.id}`
        );
      }
      cardOwners.set(mapped, pack.id);
      return {
        ...pack,
        cardId: mapped as SeriesCardId,
      };
    });

    if (report.conflicts.length > 0) {
      return { ok: false, report, errorKey: 'error.migrationConflict' };
    }
  }

  // Map historical events & footprints referencing legacy card IDs
  for (const ev of s.events) {
    if (ev.data && typeof ev.data.cardId === 'string') {
      const { mapped, wasLegacy } = mapLegacyCardId(ev.data.cardId);
      if (wasLegacy) {
        ev.data = { ...ev.data, cardId: mapped, legacyCardId: ev.data.cardId };
        if (ev.data.cardKind === 'accessory') {
          ev.data.cardKind = 'home_good';
        }
        report.mappedEvents += 1;
      }
    }
  }
  for (const fp of s.footprints) {
    if (fp.data && typeof fp.data.cardId === 'string') {
      const { mapped, wasLegacy } = mapLegacyCardId(fp.data.cardId);
      if (wasLegacy) {
        fp.data = { ...fp.data, cardId: mapped, legacyCardId: fp.data.cardId };
        if (fp.data.cardKind === 'accessory') {
          fp.data.cardKind = 'home_good';
        }
        report.mappedFootprints += 1;
      }
    }
  }

  s.orders = s.orders ?? { cn: null, cl: null };
  s.tutorials = s.tutorials ?? {
    cn: createLegacyTutorial(nowMs),
    cl: createLegacyTutorial(nowMs),
  };
  for (const seat of ['cn', 'cl'] as PlayerId[]) {
    if (!s.tutorials[seat]) s.tutorials[seat] = createLegacyTutorial(nowMs);
    s.tutorials[seat].completedSteps = s.tutorials[seat].completedSteps ?? [];
  }
  s.wishes = Array.isArray(s.wishes) ? s.wishes : [];
  if (
    seedV2Content &&
    (s.wishes.length < 3 || s.wishes.some((wish) => !wish || !wish.templateId))
  ) {
    s.wishes = createInitialWishes(s, 'cn', nowMs);
  }

  s.pendingStarterNaming = (raw as Partial<RoomSnapshot>).pendingStarterNaming === true;
  s.tutorialKitGrantedBy = s.tutorialKitGrantedBy ?? null;

  // Initialize or normalize V2.2 domains
  const defaultGoods = createInitialGoodsState();
  if (!s.goods || typeof s.goods !== 'object') {
    s.goods = defaultGoods;
  } else {
    s.goods.slots = s.goods.slots ?? defaultGoods.slots;
    for (const slotId of ROOM_SLOT_IDS) {
      s.goods.slots[slotId] = s.goods.slots[slotId] ?? defaultGoods.slots[slotId];
    }
    s.goods.moonLamp = { ...defaultGoods.moonLamp, ...(s.goods.moonLamp ?? {}) };
    s.goods.mugPair = {
      cn: s.goods.mugPair?.cn ?? null,
      cl: s.goods.mugPair?.cl ?? null,
    };
    s.goods.snowGlobe = { ...defaultGoods.snowGlobe, ...(s.goods.snowGlobe ?? {}) };
    s.goods.goldenPlush = { ...defaultGoods.goldenPlush, ...(s.goods.goldenPlush ?? {}) };
    s.goods.cookieJar = { ...defaultGoods.cookieJar, ...(s.goods.cookieJar ?? {}) };
    s.goods.decor = {
      ...defaultGoods.decor,
      ...(s.goods.decor ?? {}),
      corkboardPinnedCardIds: s.goods.decor?.corkboardPinnedCardIds ?? [],
    };
  }

  const defaultChristmas = createInitialChristmasState();
  if (!s.christmas || typeof s.christmas !== 'object') {
    s.christmas = defaultChristmas;
  } else {
    s.christmas = {
      ...defaultChristmas,
      ...s.christmas,
      visualEnabled: {
        cn: s.christmas.visualEnabled?.cn ?? true,
        cl: s.christmas.visualEnabled?.cl ?? true,
      },
      tree: {
        ...defaultChristmas.tree,
        ...(s.christmas.tree ?? {}),
        ledger: s.christmas.tree?.ledger ?? [],
        creditedInstanceIds: s.christmas.tree?.creditedInstanceIds ?? [],
      },
      gifts: s.christmas.gifts ?? [],
      giftDrafts: {
        cn: s.christmas.giftDrafts?.cn ?? null,
        cl: s.christmas.giftDrafts?.cl ?? null,
      },
      stockings: {
        items: s.christmas.stockings?.items ?? [],
        lastSentDayBySeat: {
          cn: s.christmas.stockings?.lastSentDayBySeat?.cn ?? null,
          cl: s.christmas.stockings?.lastSentDayBySeat?.cl ?? null,
        },
        claimedEggKeys: s.christmas.stockings?.claimedEggKeys ?? [],
      },
      starterPackClaimed: {
        cn: s.christmas.starterPackClaimed?.cn ?? false,
        cl: s.christmas.starterPackClaimed?.cl ?? false,
      },
      dailyPackClaimedDay: {
        cn: s.christmas.dailyPackClaimedDay?.cn ?? null,
        cl: s.christmas.dailyPackClaimedDay?.cl ?? null,
      },
      unlockedRecipes: s.christmas.unlockedRecipes ?? {},
      dishes: s.christmas.dishes ?? [],
      album: s.christmas.album ?? {},
      weatherEffects: s.christmas.weatherEffects ?? [],
      santaNotes: s.christmas.santaNotes ?? {},
    };
  }

  const defaultCatch = createInitialCatchGameState();
  if (!s.catchGame || typeof s.catchGame !== 'object') {
    s.catchGame = defaultCatch;
  } else {
    s.catchGame = {
      ...defaultCatch,
      ...s.catchGame,
      history: s.catchGame.history ?? [],
      personalBest: {
        cn: s.catchGame.personalBest?.cn ?? 0,
        cl: s.catchGame.personalBest?.cl ?? 0,
      },
      challenges: s.catchGame.challenges ?? [],
    };
  }

  // Initialize or normalize V2.2.1 pet pacing state (NEVER re-locks adopted pets!)
  const defaultPacing = createInitialPetPacingState();
  if (!s.petPacing || typeof s.petPacing !== 'object' || Array.isArray(s.petPacing)) {
    const adoptedPets = PET_IDS.map((id) => s.pets[id]).filter(
      (p): p is NonNullable<typeof p> => Boolean(p && p.unlockedAt !== null)
    );
    const maxUnlockedAt =
      adoptedPets.length > 0
        ? Math.max(...adoptedPets.map((p) => p.unlockedAt ?? 0))
        : null;
    const isBrandNewUnconfirmed =
      s.pendingStarterNaming && adoptedPets.length <= 1 && s.pets.g01?.unlockedBy === null;

    // Recover ONLY authoritative counters (never guess late-night/order/relay history from truncated logs).
    const claimedBasketIds = s.baskets
      .filter((b) => b && b.claimedAt !== null && typeof b.id === 'string')
      .map((b) => b.id);
    const dailyCnRecipes: string[] = [];
    const fusionRecipes: string[] = [];
    let hotDishCount = 0;
    let dachshundDishCount = 0;
    for (const [rid, rec] of Object.entries(s.recipes)) {
      if (!rec) continue;
      const def = RECIPES[rid as RecipeId];
      if (!def || def.isRelay) continue;
      const count = Math.max(0, Math.floor(rec.cookCount ?? 0));
      if (def.isHotDish) hotDishCount += count;
      if (def.category === 'daily_cn' && count > 0) dailyCnRecipes.push(rid);
      if ((rid === 'd02' || rid === 'd07' || rid === 'd08') && count > 0) {
        dachshundDishCount += count;
      }
      if (def.category === 'fusion' && count > 0) fusionRecipes.push(rid);
    }

    s.petPacing = {
      ...defaultPacing,
      lastAdoptionAt: isBrandNewUnconfirmed ? null : (maxUnlockedAt && maxUnlockedAt > 0 ? maxUnlockedAt : nowMs),
      totalAdopted: countAdoptedPets(s),
      counters: {
        ...defaultPacing.counters,
        claimedBasketIds: Array.from(new Set(claimedBasketIds)),
        hotDishCount,
        dailyCnRecipes,
        dachshundDishCount,
        fusionRecipes,
      },
    };
  } else {
    const oldPacing = s.petPacing;
    s.petPacing = {
      lastAdoptionAt:
        typeof oldPacing.lastAdoptionAt === 'number' ? oldPacing.lastAdoptionAt : null,
      totalAdopted: countAdoptedPets(s),
      counters: {
        ...defaultPacing.counters,
        ...(oldPacing.counters ?? {}),
        claimedBasketIds: Array.isArray(oldPacing.counters?.claimedBasketIds)
          ? oldPacing.counters.claimedBasketIds
          : [],
        dailyCnRecipes: Array.isArray(oldPacing.counters?.dailyCnRecipes)
          ? oldPacing.counters.dailyCnRecipes
          : [],
        fusionRecipes: Array.isArray(oldPacing.counters?.fusionRecipes)
          ? oldPacing.counters.fusionRecipes
          : [],
        lateNightKeys: Array.isArray(oldPacing.counters?.lateNightKeys)
          ? oldPacing.counters.lateNightKeys
          : [],
        fulfilledOrderIds: Array.isArray(oldPacing.counters?.fulfilledOrderIds)
          ? oldPacing.counters.fulfilledOrderIds
          : [],
        claimedLeftMealIds: Array.isArray(oldPacing.counters?.claimedLeftMealIds)
          ? oldPacing.counters.claimedLeftMealIds
          : [],
        completedRelayIds: Array.isArray(oldPacing.counters?.completedRelayIds)
          ? oldPacing.counters.completedRelayIds
          : [],
        mutualHelpKeys: Array.isArray(oldPacing.counters?.mutualHelpKeys)
          ? oldPacing.counters.mutualHelpKeys
          : [],
        mutualHelpRecords: Array.isArray(oldPacing.counters?.mutualHelpRecords)
          ? oldPacing.counters.mutualHelpRecords
          : [],
      },
      candidates: oldPacing.candidates && typeof oldPacing.candidates === 'object' ? oldPacing.candidates : {},
      activeVisitor: oldPacing.activeVisitor ?? null,
      sharedDailyBond:
        oldPacing.sharedDailyBond && typeof oldPacing.sharedDailyBond === 'object'
          ? oldPacing.sharedDailyBond
          : {},
      milestones: Array.isArray(oldPacing.milestones) ? oldPacing.milestones : [],
      pendingMilestoneNoticeKeys: Array.isArray(oldPacing.pendingMilestoneNoticeKeys)
        ? oldPacing.pendingMilestoneNoticeKeys
        : [],
      pastVisitors:
        oldPacing.pastVisitors && typeof oldPacing.pastVisitors === 'object'
          ? oldPacing.pastVisitors
          : {},
    };
  }
  syncPetMilestones(s, nowMs);

  return { ok: true, snapshot: s, report };
}

/**
 * Standard repository migration helper. Upgrades V1/V2.1 snapshots to V2.2 cleanly.
 * If a mixed-ID conflict is detected, throws so the enclosing IDB transaction aborts & rolls back.
 */
export function migrateSnapshot(
  raw: Partial<RoomSnapshot>,
  nowMs: number,
  options: { seedV2Content?: boolean } = {}
): RoomSnapshot {
  const result = upgradeSnapshotCopy(raw, nowMs, options);
  if (!result.ok || !result.snapshot) {
    throw new Error(
      `Snapshot migration failed (${result.errorKey ?? 'unknown'}): ${result.report.conflicts.join('; ')}`
    );
  }
  return result.snapshot;
}

/** Called only for a brand-new room: the first confirmed seat welcomes G01, sets bond 15 & starts cooldown clock. */
export function claimStarterNaming(snapshot: RoomSnapshot, actor: PlayerId, nowMs?: number): boolean {
  if (!snapshot.pendingStarterNaming) return false;
  if (snapshot.pets.g01.unlockedBy !== null) {
    snapshot.pendingStarterNaming = false;
    return false;
  }
  const ts = typeof nowMs === 'number' ? nowMs : (snapshot.updatedAt || snapshot.createdAt);
  snapshot.pets.g01.unlockedBy = actor;
  snapshot.pets.g01.welcomedBy = actor;
  snapshot.pets.g01.firstMetAt = ts;
  snapshot.pets.g01.unlockedAt = ts;
  snapshot.pets.g01.bond = Math.max(snapshot.pets.g01.bond ?? 0, PET_PACING_CONFIG.starterBond);
  snapshot.pets.g01.stage = 1;
  snapshot.petPacing.lastAdoptionAt = ts;
  snapshot.petPacing.totalAdopted = countAdoptedPets(snapshot);
  snapshot.pendingStarterNaming = false;
  return true;
}

export function isPetNamingOwner(snapshot: RoomSnapshot, petId: PetId, actor: PlayerId): boolean {
  return snapshot.pets[petId]?.unlockedBy === actor;
}

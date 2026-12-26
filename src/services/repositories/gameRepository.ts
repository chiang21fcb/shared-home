import type {
  BackendCapabilities,
  CatchChallengeRespondResult,
  CatchRunSubmission,
  CatchRunSubmitResult,
  CloudErrorCode,
  CloudState,
  VerifiedCatchRunStart,
} from '@/types/cloud';
import type {
  CatchActionResult,
  CatchChallenge,
  ChristmasActionResult,
  ChristmasEventState,
  FestiveDishInstance,
  FestiveRecipeId,
  FestiveStampId,
  GiftWrapId,
  GoodsActionResult,
  IngredientId,
  MemoryId,
  MigrationReport,
  MugDrinkId,
  MugDrinkSlot,
  NoteType,
  PetId,
  PlaceableGoodId,
  PlayerId,
  RecipeId,
  RoomSlotId,
  RoomSlotState,
  RoomSnapshot,
  SecretGiftDraft,
  SecretGiftPublicView,
  SecretGiftRecord,
  SecretGiftType,
  SeriesCardId,
  StampId,
  StockingItem,
  StockingSampleKind,
  VisitorInteractionKind,
  VisitorInteractResult,
  WeatherEffectRecord,
  WelcomeVisitorResult,
} from '@/types/game';
import type { ClaimBasketResult } from '@/game/baskets/basketEngine';
import type {
  CollectRelayResult,
  CookDishResult,
  StartRelayResult,
} from '@/game/cooking/cookingEngine';
import type { FeedPetResult, PatPetResult } from '@/game/pets/petEngine';
import type {
  ClaimMealResult,
  LeaveMealResult,
  PostNoteResult,
} from '@/game/notes/notesEngine';
import type { CareActionResult } from '@/game/care/careEngine';
import type { ExchangeResult } from '@/game/v2/exchange';
import type { OpenPackResult, GiftPackResult, TutorialPatch } from '@/game/v2/packsEngine';
import type { SetTimelineStampResult } from '@/game/v2/timeline';
import type { MoonLampUpdateInput } from '@/game/v22/goodsEngine';
import type { SendStockingPayload, TreeLightActionMode } from '@/game/v22/christmasEngine';

export interface PresenceSnapshot {
  cnOnline: boolean;
  clOnline: boolean;
  bothOnline: boolean;
}

export interface BoundSeatInfo {
  bound: boolean;
  roomId?: string;
  playerId?: PlayerId;
  deviceId?: string;
  roomName?: string;
}

export interface InvitePreview {
  valid: boolean;
  roomId?: string;
  roomName?: string;
  playerId?: PlayerId;
  displayName?: string;
  reason?: string;
}

export interface MigrationImportResult {
  ok: boolean;
  snapshot?: RoomSnapshot;
  report: MigrationReport;
  errorKey?: 'error.migrationConflict' | 'error.migrationInvalid' | 'error.cloudV22Unsupported';
}

export interface CloudSyncStatusEvent {
  cloudState: CloudState;
  errorCode?: CloudErrorCode | null;
  errorMessage?: string | null;
  pendingWrites?: number;
  lastSyncedAt?: number | null;
  capabilities?: BackendCapabilities | null;
}

export interface GameRepository {
  readonly mode: 'local' | 'supabase';
  /**
   * V2.1 / V2.2 / V2.2.1 capabilities.
   * LocalGameRepository exposes true statically; SupabaseGameRepository gates these
   * dynamically via `rpc_get_backend_capabilities()` (default false until verified!).
   */
  readonly supportsV2?: boolean;
  readonly supportsV22?: boolean;
  readonly supportsV221?: boolean;

  /** Cloud config, capability & anonymous device auth lifecycle (SupabaseGameRepository) */
  getConfigStatus?(): { configured: boolean; reason?: 'MISSING_CONFIG' | 'INVALID_CONFIG' };
  getBackendCapabilities?(): Promise<BackendCapabilities>;
  getBoundSeat?(): Promise<BoundSeatInfo>;
  previewInvite?(token: string): Promise<InvitePreview>;
  redeemInvite?(token: string): Promise<{ ok: boolean; playerId?: PlayerId; roomId?: string; reason?: string }>;
  unbindCurrentDevice?(): Promise<void>;

  loadSnapshot(nowMs: number): Promise<RoomSnapshot>;
  syncTime(nowMs: number): Promise<RoomSnapshot>;
  recordEnterHome(actor: PlayerId, nowMs: number): Promise<RoomSnapshot>;
  markEventsRead(actor: PlayerId, lastEventId: string, nowMs: number): Promise<RoomSnapshot>;

  claimBasket(actor: PlayerId, basketId: string, actionId: string, nowMs: number): Promise<ClaimBasketResult>;
  cookDish(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number): Promise<CookDishResult>;
  placeAttractingDish(actor: PlayerId, recipeId: RecipeId, nowMs: number): Promise<RoomSnapshot>;

  startRelay(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number): Promise<StartRelayResult>;
  collectRelay(actor: PlayerId, actionId: string, nowMs: number): Promise<CollectRelayResult>;

  leaveMeal(
    actor: PlayerId,
    recipeId: RecipeId,
    message: string,
    stampId: StampId | null,
    actionId: string,
    nowMs: number
  ): Promise<LeaveMealResult>;
  claimMeal(
    actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    nowMs: number
  ): Promise<ClaimMealResult>;

  postNote(
    actor: PlayerId,
    type: NoteType,
    content: string,
    stampId: StampId | null,
    petId: PetId | null,
    actionId: string,
    nowMs: number
  ): Promise<PostNoteResult>;
  replyRescueStamp(
    actor: PlayerId,
    stampId: StampId,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot>;
  markNoteRead(noteId: string, nowMs: number): Promise<RoomSnapshot>;

  patPet(actor: PlayerId, petId: PetId, actionId: string, nowMs: number): Promise<PatPetResult>;
  feedPet(
    actor: PlayerId,
    petId: PetId,
    recipeId: RecipeId,
    actionId: string,
    nowMs: number
  ): Promise<FeedPetResult>;
  renamePet(
    actor: PlayerId,
    petId: PetId,
    customName: string,
    memo: string,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot>;

  cleanDust(actor: PlayerId, dustId: string, actionId: string, nowMs: number): Promise<CareActionResult>;
  waterHerbs(actor: PlayerId, actionId: string, nowMs: number): Promise<CareActionResult>;
  harvestHerbs(actor: PlayerId, actionId: string, nowMs: number): Promise<{ snapshot: RoomSnapshot; harvested: boolean }>;

  triggerBothOnline(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<{ snapshot: RoomSnapshot; triggered: boolean; milestoneUnlocked: boolean }>;

  // === V2.1 preserved local-only capabilities ===
  setShareFootprints?(actor: PlayerId, enabled: boolean, nowMs: number): Promise<RoomSnapshot>;
  setMapPlaques?(actor: PlayerId, enabled: boolean | null, nowMs: number): Promise<RoomSnapshot>;
  updateTutorial?(
    actor: PlayerId,
    patch: TutorialPatch,
    completedStep: number | null,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot>;
  grantTutorialKit?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<{ granted: boolean; snapshot: RoomSnapshot }>;
  placeOrder?(actor: PlayerId, recipeId: RecipeId, actionId: string, nowMs: number): Promise<RoomSnapshot>;
  withdrawOrder?(actor: PlayerId, actionId: string, nowMs: number): Promise<RoomSnapshot>;
  exchangeLeftovers?(
    actor: PlayerId,
    ingredients: string[],
    actionId: string,
    nowMs: number
  ): Promise<ExchangeResult>;
  setTimelineStamp?(
    actor: PlayerId,
    cardKey: string,
    stampId: StampId,
    actionId: string,
    nowMs: number
  ): Promise<SetTimelineStampResult>;
  openPack?(actor: PlayerId, packId: string, actionId: string, nowMs: number): Promise<OpenPackResult>;
  giftPack?(
    actor: PlayerId,
    packId: string,
    note: string,
    actionId: string,
    nowMs: number
  ): Promise<GiftPackResult>;
  setCardReview?(
    actor: PlayerId,
    cardId: SeriesCardId,
    text: string,
    nowMs: number
  ): Promise<RoomSnapshot>;

  // === V2.2 Home Goods ===
  placeGood?(
    actor: PlayerId,
    slotId: RoomSlotId,
    goodId: PlaceableGoodId,
    expectedSlotVersion: number,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>>;
  storeGood?(
    actor: PlayerId,
    slotId: RoomSlotId,
    expectedSlotVersion: number,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<RoomSlotState>>;
  setMoonLampState?(
    actor: PlayerId,
    input: MoonLampUpdateInput,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ memoryUnlocked: boolean }>>;
  sendMugDrink?(
    actor: PlayerId,
    drinkId: MugDrinkId,
    opts: { note?: string; festiveDishId?: string | null },
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<MugDrinkSlot>>;
  claimMugDrink?(
    actor: PlayerId,
    replyStampId: StampId | null,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ drinkId: MugDrinkId; from: PlayerId }>>;
  shakeSnowGlobe?(
    actor: PlayerId,
    opts: { sendSnow?: boolean },
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ effectId: string | null }>>;
  hugGoldenPlush?(
    actor: PlayerId,
    preferredPetId: PetId | null,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ attractedPetId: PetId | null }>>;
  bakeCookies?(
    actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>>;
  takeCookie?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<GoodsActionResult<{ count: number }>>;
  toggleFairyLights?(
    actor: PlayerId,
    isOn: boolean,
    nowMs: number
  ): Promise<GoodsActionResult<{ isOn: boolean }>>;
  updateVinylControls?(
    actor: PlayerId,
    patch: Partial<{
      vinylPlaying: boolean;
      ambientWind: number;
      ambientRain: number;
      audioMuted: boolean;
    }>,
    nowMs: number
  ): Promise<GoodsActionResult>;
  toggleCorkboardPin?(
    actor: PlayerId,
    cardId: SeriesCardId,
    pinned: boolean,
    nowMs: number
  ): Promise<GoodsActionResult<SeriesCardId[]>>;

  // === V2.2 Christmas Season (`christmas_01`) ===
  startChristmasSeason?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ startedAt: number; endsAt: number; starsAwarded: number }>>;
  joinChristmasSeason?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ starsAwarded: number }>>;
  setChristmasVisualEnabled?(actor: PlayerId, enabled: boolean, nowMs: number): Promise<RoomSnapshot>;
  hangTreeStars?(
    actor: PlayerId,
    count: number | 'all',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ hungNow: number; hungStars: number; stage: number }>>;
  lightChristmasTree?(
    actor: PlayerId,
    mode: TreeLightActionMode,
    actionId: string,
    nowMs: number,
    opts?: { bothOnline?: boolean }
  ): Promise<ChristmasActionResult<{ lit: boolean; litTogether: boolean; stage: number }>>;
  replayTreeLight?(nowMs: number): Promise<RoomSnapshot>;
  saveSecretGiftDraft?(
    actor: PlayerId,
    draft: Omit<SecretGiftDraft, 'updatedAt'> | null,
    nowMs: number
  ): Promise<RoomSnapshot>;
  sendSecretGift?(
    actor: PlayerId,
    payload: { giftType: SecretGiftType; wrapId: GiftWrapId; note: string; confirmed: boolean },
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftPublicView>>;
  openSecretGift?(
    actor: PlayerId,
    giftId: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>>;
  replyAndPlaceSecretGift?(
    actor: PlayerId,
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean },
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<SecretGiftRecord>>;
  sendStockingItem?(
    actor: PlayerId,
    payload: SendStockingPayload,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>>;
  claimStockingItem?(
    actor: PlayerId,
    itemId: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>>;
  claimPetStockingEgg?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<StockingItem>>;
  claimFestiveStarterPack?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>>;
  claimFestiveDailyPack?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>>;
  exchangeSurplusForFestiveMaterial?(
    actor: PlayerId,
    ingredients: string[],
    confirmOrderImpact: boolean,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ stock: number }>>;
  cookFestiveDish?(
    actor: PlayerId,
    recipeId: Exclude<FestiveRecipeId, 'x06'>,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>>;
  consumeFestiveDish?(
    actor: PlayerId,
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note: string,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<FestiveDishInstance>>;
  prepareFestiveDinnerPart?(
    actor: PlayerId,
    part: 'main' | 'dessert_drink',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<ChristmasEventState['dinner']>>;
  enjoyFestiveDinner?(
    actor: PlayerId,
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<{ completedBoth: boolean }>>;
  stampMemory?(
    actor: PlayerId,
    memoryId: MemoryId,
    stampId: FestiveStampId,
    nowMs: number
  ): Promise<ChristmasActionResult>;
  sendWeatherEffect?(
    actor: PlayerId,
    kind: 'snow' | 'jacaranda_petals',
    source: 'globe' | 'drink' | 'festival_hub',
    actionId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>>;
  consumeWeatherEffect?(
    actor: PlayerId,
    effectId: string,
    nowMs: number
  ): Promise<ChristmasActionResult<WeatherEffectRecord>>;
  replayWeatherEffect?(effectId: string, nowMs: number): Promise<ChristmasActionResult<WeatherEffectRecord>>;

  // === V2.2 Catch Game ===
  startCatchRun?(
    challengeId: string | null,
    actionId: string,
    nowMs: number
  ): Promise<VerifiedCatchRunStart>;
  recordCatchRun?(
    actor: PlayerId,
    run: CatchRunSubmission,
    actionId: string,
    nowMs: number
  ): Promise<CatchRunSubmitResult>;
  createCatchChallenge?(
    actor: PlayerId,
    runId: string,
    actionId: string,
    nowMs: number
  ): Promise<CatchActionResult<CatchChallenge>>;
  respondCatchChallenge?(
    actor: PlayerId,
    challengeId: string,
    run: CatchRunSubmission,
    actionId: string,
    nowMs: number
  ): Promise<CatchChallengeRespondResult>;
  stampCatchChallenge?(
    actor: PlayerId,
    challengeId: string,
    stampId: FestiveStampId,
    nowMs: number
  ): Promise<CatchActionResult>;

  // === V2.2.1 Warm Slow-Care Pet Pacing ===
  claimStarterNaming?(actor: PlayerId, actionId: string, nowMs: number): Promise<RoomSnapshot>;
  setDeferredNaming?(
    actor: PlayerId,
    petId: PetId,
    deferred: boolean,
    actionId: string,
    nowMs: number
  ): Promise<RoomSnapshot>;
  syncPetPacing?(nowMs: number): Promise<RoomSnapshot>;
  interactVisitor?(
    actor: PlayerId,
    expectedPetId: PetId,
    kind: VisitorInteractionKind,
    actionId: string,
    nowMs: number
  ): Promise<VisitorInteractResult>;
  welcomeVisitorPet?(
    actor: PlayerId,
    expectedPetId: PetId,
    actionId: string,
    nowMs: number
  ): Promise<WelcomeVisitorResult>;
  acknowledgePetMilestones?(actionId: string, nowMs: number): Promise<RoomSnapshot>;

  // === V2.2 Copy Migration Helpers (NEVER touches original V2.1/V2.2 DB) ===
  exportSnapshotCopy?(nowMs: number): Promise<RoomSnapshot>;
  importMigratedCopy?(rawSnapshot: unknown, nowMs: number): Promise<MigrationImportResult>;

  /** Replace entire snapshot (DEV local mock debugger only!) */
  replaceLocalSnapshot?(snapshot: RoomSnapshot): Promise<RoomSnapshot>;
  resetLocalSnapshot?(nowMs: number): Promise<RoomSnapshot>;

  subscribe(
    onSnapshot: (snapshot: RoomSnapshot) => void,
    onPresence: (presence: PresenceSnapshot) => void,
    currentActor: () => PlayerId | null,
    onStatus?: (event: CloudSyncStatusEvent) => void
  ): () => void;
  announcePresence(actor: PlayerId | null): void;
}

export type { IngredientId, StockingSampleKind };

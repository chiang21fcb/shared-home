export type PlayerId = 'cn' | 'cl';
export type Locale = 'zh-CN' | 'es-CL';
export type Hemisphere = 'north' | 'south';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type SpaceId = 'floor1' | 'floor2' | 'backyard' | 'treehouse' | 'floor3' | 'rooftop';

export type SkyKey =
  | 'sky_summer_day'
  | 'sky_mild_day'
  | 'sky_winter_day'
  | 'sky_sunset_glow'
  | 'sky_starry_night';

export type PetId =
  | 'c01'
  | 'c02'
  | 'c03'
  | 'c04'
  | 'c05'
  | 'c06'
  | 'g01'
  | 'g02'
  | 'g03'
  | 'g04'
  | 'g05'
  | 'g06';

export type PetSpecies = 'cat' | 'dog';
export type PetPose = 'idle' | 'sleep' | 'happy';
export type ScaleGroup = 'large_dog' | 'medium_dog' | 'small_dog' | 'cat';

export type StampId =
  | 'stamp_flower'
  | 'stamp_pat'
  | 'stamp_heart'
  | 'stamp_sun'
  | 'stamp_moon'
  | 'stamp_paw'
  | 'stamp_cheers'
  | 'stamp_rescue';

export type BubbleId = 'bubble_heart' | 'bubble_zzz' | 'bubble_miss' | 'bubble_yum';

export type {
  ActiveVisitorState,
  PetCandidateRecord,
  PetConditionProgress,
  PetGrowthBand,
  PetMilestoneKind,
  PetMilestoneRecord,
  PetMutualHelpRecord,
  PetPacingCounters,
  PetPacingErrorKey,
  PetPacingState,
  PetPacingTierRule,
  VisitorInteractionKind,
  VisitorInteractResult,
  VisitorSeatInteraction,
  VisitorStage,
  WelcomeVisitorResult,
} from '@/types/v221';

export type {
  CatchActionResult,
  CatchChallenge,
  CatchChallengeResponse,
  CatchGameState,
  CatchRunInput,
  CatchRunRecord,
  ChristmasActionResult,
  ChristmasEventState,
  ChristmasSeasonId,
  CookieJarState,
  DecorControlsState,
  DecorGoodId,
  FestiveDinnerPart,
  FestiveDinnerState,
  FestiveDishInstance,
  FestiveDishStatus,
  FestiveRecipeId,
  FestiveStampId,
  GiftWrapId,
  GoldenPlushState,
  GoodsActionResult,
  GoodsState,
  HomeGoodId,
  LegacyAccessoryId,
  MemoryId,
  MemoryUnlockRecord,
  MigrationReport,
  MoonLampState,
  MugDrinkId,
  MugDrinkSlot,
  PlaceableGoodId,
  RoomSlotId,
  RoomSlotState,
  SantaNoteRecord,
  SecretGiftDraft,
  SecretGiftPublicView,
  SecretGiftRecord,
  SecretGiftType,
  SnowGlobeState,
  StockingItem,
  StockingSampleKind,
  StockingState,
  TreeLightingMode,
  TreeStarLedgerEntry,
  TreeStarSourceKind,
  TreeState,
  V22ErrorKey,
  WeatherEffectRecord,
} from '@/types/v22';

export type SeriesCardId =
  | 'home_moon_lamp'
  | 'home_mug_pair'
  | 'home_andes_globe'
  | 'home_golden_plush'
  | 'home_cookie_jar'
  | 'home_handheld'
  | 'card_s1_post_bund_dawn'
  | 'card_s1_post_andes_dusk'
  | 'card_s1_post_jacaranda'
  | 'card_s1_post_osmanthus'
  | 'card_s1_post_antipode_moon'
  | 'card_s1_post_midnight_steam'
  | 'card_s1_decor_vinyl'
  | 'card_s1_decor_fairy_lights'
  | 'card_s1_decor_corkboard'
  | 'card_s1_decor_andes_rug';

export type IngredientId =
  | 'ing_cn_veggie'
  | 'ing_cn_tofu'
  | 'ing_cn_shrimp'
  | 'ing_cn_pork'
  | 'ing_cn_redbean'
  | 'ing_cn_matcha'
  | 'ing_cl_avocado'
  | 'ing_cl_salmon'
  | 'ing_cl_tomato'
  | 'ing_cl_corn'
  | 'ing_cl_cheese'
  | 'ing_cl_berry'
  | 'ing_sp_herb'
  | 'ing_sp_driedfish'
  | 'ing_sp_mushroom'
  | 'ing_sp_honey';

export type RecipeId =
  | 'd01'
  | 'd02'
  | 'd03'
  | 'd04'
  | 'd05'
  | 'd06'
  | 'd07'
  | 'd08'
  | 'd09'
  | 'd10'
  | 'd11'
  | 'd12'
  | 'd13'
  | 'd14'
  | 'd15'
  | 'd16'
  | 'd17'
  | 'd18'
  | 'd19'
  | 'd20';

export type RecipeCategory = 'daily_cn' | 'daily_cl' | 'fusion' | 'relay';

export type TrinketAssetId =
  | 'trinket_mini_pot'
  | 'trinket_mini_broom'
  | 'trinket_sun_moon'
  | 'trinket_star_globe'
  | 'trinket_fish_cookie'
  | 'trinket_pinecone'
  | 'trinket_marble';

export type MilestoneId =
  | 'first_relay'
  | 'first_rescue'
  | 'full_month_or_season'
  | 'first_both_online';

export type NoteType = 'fridge' | 'meal_card' | 'collar';
export type RelayStatus = 'idle' | 'cooking' | 'warming' | 'collected';
export type HerbStatus = 'healthy' | 'harvestable' | 'thirsty';
export type CareStage = 'cozy' | 'mild_mess' | 'away_sunbathing';

export type RoomEventType =
  | 'enter_home'
  | 'collect_basket'
  | 'help_collect_basket'
  | 'cook_meal'
  | 'leave_meal'
  | 'receive_meal'
  | 'start_relay'
  | 'finish_relay'
  | 'feed_pet'
  | 'pet_arrived'
  | 'pet_renamed'
  | 'pet_gift'
  | 'write_note'
  | 'send_stamp'
  | 'water_herbs'
  | 'harvest_herbs'
  | 'clean_dust'
  | 'rescue_home'
  | 'unlock_milestone'
  | 'both_online'
  | 'open_pack'
  | 'gift_pack'
  | 'order_placed'
  | 'order_withdrawn'
  | 'order_fulfilled'
  | 'exchange_stamp'
  | 'wish_completed'
  | 'pat_pet'
  | 'good_moon_note'
  | 'good_drink_sent'
  | 'good_drink_claimed'
  | 'good_snow_sent'
  | 'good_petals_sent'
  | 'good_cookie_baked'
  | 'fest_season_started'
  | 'fest_tree_lit'
  | 'fest_gift_sent'
  | 'fest_gift_opened'
  | 'fest_stocking_sent'
  | 'fest_stocking_claimed'
  | 'fest_dish_cooked'
  | 'fest_dinner_prepared'
  | 'fest_dinner_enjoyed'
  | 'catch_challenge_sent'
  | 'catch_challenge_completed'
  | 'visitor_trace'
  | 'visitor_arrived'
  | 'visitor_interacted';

export interface BilingualText {
  'zh-CN': string;
  'es-CL': string;
}

export interface PlayerConfig {
  id: PlayerId;
  defaultLocale: Locale;
  timezone: string;
  hemisphere: Hemisphere;
  city: BilingualText;
  shortLabel: BilingualText;
  lat: number;
  lng: number;
}

export interface AssetManifestEntry {
  id: string;
  category: string;
  path: string;
  width: number;
  height: number;
  fileSize: number;
  originalFileSize: number;
  hasAlpha: boolean;
  visibleBoundingBox: { x: number; y: number; width: number; height: number };
  anchorX: number;
  anchorY: number;
  scaleGroup: ScaleGroup | null;
  zhName: string;
  petCode?: PetId;
  pose?: PetPose;
  targetRelativeHeight?: number;
  canvasHeightMultiplier?: number;
  effectiveVisualHeight?: number;
  effectiveVisualWidth?: number;
}

export interface MorningBasket {
  id: string;
  owner: PlayerId;
  localDate: string; // YYYY-MM-DD in owner's timezone
  contents: Partial<Record<IngredientId, number>>;
  generatedAt: number;
  claimedAt: number | null;
  claimedBy: PlayerId | null;
}

export interface PetProgress {
  petId: PetId;
  unlockedAt: number | null;
  /** Seat that actually triggered this unlock (or attracted the visitor) and owns the naming right. Null for legacy V1 records without provenance. */
  unlockedBy: PlayerId | null;
  /** V2.2.1 seat that clicked "欢迎它成为我们的家人". */
  welcomedBy?: PlayerId | null;
  /** V2.2.1 timestamp when this pet first met the household condition. */
  firstMetAt?: number | null;
  /** V2.2.1 timestamp when its visitor trace first appeared. */
  traceStartedAt?: number | null;
  /** V2.2.1 seats who interacted while visiting. */
  participants?: PlayerId[];
  /** V2.2.1 cumulative real care counts (effective + playful tracked separately). */
  totalPats?: number;
  totalFeeds?: number;
  /** V2.2.1 distinct seats who performed effective care on this pet. */
  careSeats?: PlayerId[];
  customName: string | null;
  renamedBy: PlayerId | null;
  renamedAt: number | null;
  memo: string;
  bond: number; // 0..100
  stage: 0 | 1 | 2; // 0=locked, 1=visited (50%), 2=max bond (100%)
  lastFedAt: number | null;
  lastCaredBy: PlayerId | null;
  dailyPatCounts: Record<string, number>; // key: `${playerId}:${localDate}`
  dailyFeedCounts: Record<string, number>;
  giftUnlockedAt: number | null;
  isAway: boolean;
  awaySince: number | null;
}

export interface RecipeUnlock {
  recipeId: RecipeId;
  unlockedAt: number;
  unlockedBy: PlayerId;
  cookCount: number;
}

export interface RelayCookingJob {
  id: string;
  recipeId: RecipeId;
  startedBy: PlayerId;
  startedAt: number;
  readyAt: number;
  collectedAt: number | null;
  collectedBy: PlayerId | null;
  status: RelayStatus;
  /** Optional active order bound to this pot at start time. Replacing the order must invalidate old pots. */
  orderId: string | null;
}

export interface LeftMeal {
  id: string;
  recipeId: RecipeId;
  createdBy: PlayerId;
  receiver: PlayerId;
  message: string;
  stampId: StampId | null;
  createdAt: number;
  claimedAt: number | null;
  replyStampId: StampId | null;
}

export interface RoomNote {
  id: string;
  type: NoteType;
  author: PlayerId;
  receiver: PlayerId;
  content: string;
  stampId: StampId | null;
  petId: PetId | null;
  mealId: string | null;
  createdAt: number;
  readAt: number | null;
}

export interface CollectibleRecord {
  id: string; // milestone id or `pet_gift_${petId}`
  sourceType: 'milestone' | 'pet_gift';
  sourceId: string;
  assetId: TrinketAssetId;
  obtainedAt: number;
  shelfSlot: number;
  title: BilingualText;
  story: BilingualText;
  petId?: PetId;
}

export interface CareState {
  lastCareAt: number;
  /** Footprint of the last care-maintaining action (used for honest rescue source links). */
  lastCareFootprintId: string | null;
  dustBunnies: Array<{ id: string; x: number; y: number }>;
  herbStatus: HerbStatus;
  herbNextHarvestAt: number;
  pawNoteActive: boolean;
  rescueNote: {
    active: boolean;
    rescuedBy: PlayerId | null;
    rescuedAt: number | null;
    episodeId: string | null;
    replyStampId: StampId | null;
  };
  currentEpisodeId: string | null;
  episodeRescued: boolean;
}

export interface RoomEvent {
  id: string;
  actionId: string;
  actor: PlayerId;
  type: RoomEventType;
  createdAt: number;
  data: Record<string, unknown>;
}

export interface RoomMemberState {
  playerId: PlayerId;
  displayName: string;
  locale: Locale;
  lastSeenAt: number;
  lastReadEventId: string | null;
  enteredCount: number;
  /** Privacy switch: when false no shareable footprints are recorded, and nothing is backfilled on resume. */
  shareFootprints: boolean;
  /** null = auto(Map plaques on for first 3 game days); true/false = manual override. */
  mapPlaques: boolean | null;
}

export type FootprintActionType =
  | 'collect_basket'
  | 'help_collect_basket'
  | 'cook_meal'
  | 'leave_meal'
  | 'receive_meal'
  | 'start_relay'
  | 'finish_relay'
  | 'feed_pet'
  | 'write_note'
  | 'send_stamp'
  | 'clean_dust'
  | 'water_herbs'
  | 'harvest_herbs'
  | 'rescue_home'
  | 'open_pack'
  | 'gift_pack'
  | 'order_placed'
  | 'order_withdrawn'
  | 'order_fulfilled'
  | 'exchange_stamp'
  | 'pet_renamed'
  | 'pet_arrived'
  | 'visitor_interacted'
  | 'good_moon_note'
  | 'good_drink_sent'
  | 'good_drink_claimed'
  | 'good_snow_sent'
  | 'good_petals_sent'
  | 'good_cookie_baked'
  | 'fest_season_started'
  | 'fest_tree_lit'
  | 'fest_gift_sent'
  | 'fest_gift_opened'
  | 'fest_stocking_sent'
  | 'fest_stocking_claimed'
  | 'fest_dish_cooked'
  | 'fest_dinner_prepared'
  | 'fest_dinner_enjoyed'
  | 'catch_challenge_sent'
  | 'catch_challenge_completed'
  | 'visitor_trace'
  | 'visitor_arrived'
  | 'visitor_interacted';

export type FootprintGroup =
  | 'basket'
  | 'kitchen'
  | 'meal'
  | 'relay'
  | 'care'
  | 'pet'
  | 'note'
  | 'stamp'
  | 'pack'
  | 'order'
  | 'exchange'
  | 'goods'
  | 'festival'
  | 'catch'
  | 'other';

export interface FootprintEvent {
  id: string;
  roomId: string;
  seat: PlayerId;
  at: number;
  actionType: FootprintActionType;
  group: FootprintGroup;
  /** Stable 15-minute merge group id: same seat + same group, counted from the group's first action. */
  groupId: string;
  objectId: string | null;
  sourceEventId: string | null;
  relatedFootprintId: string | null;
  data: Record<string, unknown>;
}

export interface TimelineStampRecord {
  cardKey: string;
  recipient: PlayerId;
  stampedBy: PlayerId;
  stampId: StampId;
  createdAt: number;
  updatedAt: number;
}

export interface SharedStampSlot {
  id: string;
  seat: PlayerId;
  earnedAt: number;
  kind: 'daily' | 'loop' | 'exchange';
  sourceKey: string;
  sourceEventId: string | null;
  dayKey?: string;
  weekKey?: string;
}

export interface SharedStampCard {
  slots: SharedStampSlot[];
  totalIssued: number;
  packsEarned: number;
  /** source keys already considered for closed-loop rewards (forever-once per loop object) */
  processedLoopKeys: string[];
}

export interface SeriesCardState {
  cardId: SeriesCardId;
  ownedAt: number | null;
  ownedBy: PlayerId | null;
  sourcePackId: string | null;
  /** A card reserved by an issued-but-unopened pack belongs to that pack and cannot be taken by another draw. */
  reservedPackId: string | null;
  reservedFor: PlayerId | null;
  reservedKind: 'welcome' | 'stamp' | null;
}

export interface CardReview {
  cardId: SeriesCardId;
  author: PlayerId;
  text: string;
  updatedAt: number;
}

export interface SeriesState {
  seriesId: 'antipode-1';
  cards: SeriesCardState[];
  reviews: CardReview[];
  extraCredits: number;
  welcomeIssued: Record<PlayerId, boolean>;
  nextPackSerial: number;
}

export interface CardPack {
  id: string;
  seriesId: 'antipode-1';
  kind: 'welcome' | 'stamp';
  /** Current holder / recipient, the only seat allowed to open it. */
  recipient: PlayerId;
  originalRecipient: PlayerId;
  giver: PlayerId | null;
  cardId: SeriesCardId;
  status: 'unopened' | 'opened';
  location: 'mailbox' | 'entry';
  createdAt: number;
  openedAt: number | null;
  openedBy: PlayerId | null;
  giftNote: string | null;
  giftedAt: number | null;
  movedToMailboxAt: number | null;
  serial: number;
}

export interface MealOrder {
  id: string;
  orderedBy: PlayerId;
  target: PlayerId;
  recipeId: RecipeId;
  status: 'active' | 'fulfilled';
  createdAt: number;
  updatedAt: number;
  fulfilledAt: number | null;
  fulfilledBy: PlayerId | null;
  sourceMealId: string | null;
  sourceRelayId: string | null;
}

export interface WishSlot {
  id: string;
  templateId: string;
  title: BilingualText;
  hint: BilingualText;
  actionHint: 'basket' | 'fridge' | 'kitchen' | 'relay' | 'mailbox' | 'pets';
  createdAt: number;
  completedAt: number | null;
  completedBy: PlayerId | null;
}

export interface TutorialState {
  step: number;
  completedSteps: number[];
  skipped: boolean;
  completed: boolean;
  rewardClaimed: boolean;
  kitRequested: boolean;
  startedAt: number;
  updatedAt: number;
}

export interface RoomSnapshot {
  roomId: string;
  schemaVersion: number;
  stateVersion: number;
  createdAt: number;
  updatedAt: number;
  members: Record<PlayerId, RoomMemberState>;
  inventory: Record<IngredientId, number>;
  baskets: MorningBasket[];
  pets: Record<PetId, PetProgress>;
  recipes: Partial<Record<RecipeId, RecipeUnlock>>;
  relayPot: RelayCookingJob | null;
  leftMeals: Record<PlayerId, LeftMeal | null>; // keyed by receiver!
  attractingDish: { recipeId: RecipeId; placedBy: PlayerId; placedAt: number } | null;
  notes: RoomNote[];
  collectibles: CollectibleRecord[];
  care: CareState;
  events: RoomEvent[];
  stats: {
    totalRelaysCompleted: number;
    totalRescuesCompleted: number;
    totalBothOnlineCount: number;
    lastBothOnlineAt: number | null;
    seasonsSeen: Season[];
    basketRotationCursor: Record<PlayerId, number>;
    petGiftPityCounter: number;
    /** business-day key (YYYY-MM-DD after 06:00 local) of the last daily-first-action stamp per seat */
    lastDailyStampDate: Record<PlayerId, string | null>;
    /** weekly closed-loop stamp counts, keyed by Shanghai Monday 06:00 business week */
    weeklyLoopStamps: Record<string, number>;
    /** weekly leftover-box exchanges, keyed by the same Shanghai week boundary */
    weeklyExchangeCounts: Record<string, number>;
    totalPacksOpened: number;
    totalOrdersFulfilled: number;
    totalWishesCompleted: number;
  };
  processedActionIds: string[];

  // === V2.2 shared-home additions (V2.1 wornAccessories permanently removed) ===
  footprints: FootprintEvent[];
  timelineStamps: TimelineStampRecord[];
  stampCard: SharedStampCard;
  series: SeriesState;
  packs: CardPack[];
  orders: Record<PlayerId, MealOrder | null>;
  wishes: WishSlot[];
  tutorials: Record<PlayerId, TutorialState>;
  /** True only on a brand-new room until the first confirmed seat claims G01's naming right. */
  pendingStarterNaming: boolean;
  /** One-time welcome relay ingredient kit eligibility for the first tutorial runner. */
  tutorialKitGrantedBy: PlayerId | null;

  // === V2.2 Home Goods, Christmas Event & Catch Game ===
  goods: import('@/types/v22').GoodsState;
  christmas: import('@/types/v22').ChristmasEventState;
  catchGame: import('@/types/v22').CatchGameState;

  // === V2.2.1 Warm Slow-Care Pet Pacing ===
  petPacing: import('@/types/v221').PetPacingState;
}

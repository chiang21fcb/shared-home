import type {
  BilingualText,
  IngredientId,
  MealOrder,
  PlayerId,
  SeriesCardId,
  StampId,
} from '@/types/game';

// === Legacy V2.1 Accessory IDs (MIGRATION ONLY — never used in active V2.2 state) ===
export type LegacyAccessoryId =
  | 'acc_straw_hat'
  | 'acc_sunglasses'
  | 'acc_matcha_scarf'
  | 'acc_red_bow'
  | 'acc_chef_hat'
  | 'acc_star_beret';

// === V2.2 Home Goods & Decor ===
export type HomeGoodId =
  | 'home_moon_lamp'
  | 'home_mug_pair'
  | 'home_andes_globe'
  | 'home_golden_plush'
  | 'home_cookie_jar'
  | 'home_handheld';

export type DecorGoodId =
  | 'card_s1_decor_vinyl'
  | 'card_s1_decor_fairy_lights'
  | 'card_s1_decor_corkboard'
  | 'card_s1_decor_andes_rug';

export type PlaceableGoodId = HomeGoodId | DecorGoodId;

export type RoomSlotId =
  | 'cabinet_top'
  | 'sofa_side'
  | 'table_side'
  | 'kitchen_counter'
  | 'entry_console'
  | 'window_upper'
  | 'wall_left'
  | 'wall_right';

export interface RoomSlotState {
  slotId: RoomSlotId;
  goodId: PlaceableGoodId | null;
  slotVersion: number;
  placedBy: PlayerId | null;
  placedAt: number | null;
}

export type MugDrinkId =
  | 'hot_milk'
  | 'hot_cocoa'
  | 'coffee'
  | 'matcha_latte'
  | 'iced_berry_tea';

export interface MugDrinkSlot {
  id: string;
  drinkId: MugDrinkId;
  visualState: 'hot' | 'cold';
  source: 'base' | 'festive_dish';
  sourceDishInstanceId: string | null;
  sentBy: PlayerId;
  recipient: PlayerId;
  note: string;
  sentAt: number;
  claimedAt: number | null;
  replyStampId: StampId | null;
}

export interface MoonLampState {
  isOn: boolean;
  updatedBy: PlayerId | null;
  updatedAt: number | null;
  note: string;
  noteAuthor: PlayerId | null;
  noteAt: number | null;
  reply: string;
  replyAuthor: PlayerId | null;
  replyAt: number | null;
  replyStampId: StampId | null;
}

export interface SnowGlobeState {
  lastShakenAt: number | null;
  lastShakenBy: PlayerId | null;
  shakeCount: number;
}

export interface GoldenPlushState {
  hugCount: number;
  lastHuggedAt: number | null;
  lastHuggedBy: PlayerId | null;
  attractedPetId: string | null;
  attractedUntil: number | null;
}

export interface CookieJarState {
  count: number; // 0..12
  totalBaked: number;
  totalTaken: number;
  lastBakedBy: PlayerId | null;
  lastBakedAt: number | null;
  lastTakenBy: PlayerId | null;
  lastTakenAt: number | null;
}

export interface DecorControlsState {
  vinylPlaying: boolean;
  ambientWind: number; // 0..1
  ambientRain: number; // 0..1
  audioMuted: boolean; // default true
  fairyLightsOn: boolean;
  corkboardPinnedCardIds: SeriesCardId[];
}

export interface GoodsState {
  slots: Record<RoomSlotId, RoomSlotState>;
  moonLamp: MoonLampState;
  mugPair: Record<PlayerId, MugDrinkSlot | null>; // keyed by recipient!
  snowGlobe: SnowGlobeState;
  goldenPlush: GoldenPlushState;
  cookieJar: CookieJarState;
  decor: DecorControlsState;
}

// === V2.2 Christmas Season (`christmas_01`) ===
export type ChristmasSeasonId = 'christmas_01';

export type FestiveStampId =
  | 'fest_stamp_pine'
  | 'fest_stamp_cheers'
  | 'fest_stamp_spark'
  | 'fest_stamp_sock';

export type SecretGiftType =
  | 'gift_bear'
  | 'gift_globe'
  | 'gift_mug'
  | 'gift_musicbox'
  | 'gift_house'
  | 'gift_starlight';

export type GiftWrapId = 'wrap_ruby' | 'wrap_ice' | 'wrap_mint' | 'wrap_cookie';

export type TreeStarSourceKind =
  | 'join'
  | 'pat'
  | 'cook'
  | 'leave_meal'
  | 'fest_cook'
  | 'catch_run'
  | 'gift_send'
  | 'gift_receive';

export interface TreeStarLedgerEntry {
  sourceKey: string;
  kind: TreeStarSourceKind;
  seat: PlayerId;
  amount: number;
  awardedAt: number;
  dayKey?: string;
  instanceId?: string | null;
}

export type TreeLightingMode = 'none' | 'left_for_partner' | 'waiting_both';

export interface TreeState {
  earnedStars: number; // 0..20
  hungStars: number; // 0..earnedStars (<=20)
  stage: 1 | 2 | 3 | 4 | 5;
  litAt: number | null;
  litBy: PlayerId | null;
  litTogether: boolean;
  lightingMode: TreeLightingMode;
  waitingBy: PlayerId | null;
  waitingSince: number | null;
  leftForSeat: PlayerId | null;
  lastReplayAt: number | null;
  ledger: TreeStarLedgerEntry[];
  /** Tracks object instance IDs already credited so one festive dish can never also count as normal cook. */
  creditedInstanceIds: string[];
}

export interface SecretGiftDraft {
  giftType: SecretGiftType;
  wrapId: GiftWrapId;
  note: string;
  updatedAt: number;
}

export interface SecretGiftRecord {
  id: string;
  seasonId: ChristmasSeasonId;
  sender: PlayerId;
  recipient: PlayerId;
  giftType: SecretGiftType;
  wrapId: GiftWrapId;
  note: string;
  sentAt: number;
  openedAt: number | null;
  openedBy: PlayerId | null;
  placedAt: number | null;
  replyStampId: FestiveStampId | null;
  replyNote: string;
  repliedAt: number | null;
}

/**
 * UI-safe projection of a SecretGiftRecord. Strips giftType and note whenever unopened
 * so shared UI, logs, footprints, and previews never expose unopened contents.
 * Note: local single-DB IndexedDB only provides UI isolation, not cryptographic secrecy.
 */
export interface SecretGiftPublicView {
  id: string;
  seasonId: ChristmasSeasonId;
  sender: PlayerId;
  recipient: PlayerId;
  wrapId: GiftWrapId;
  sentAt: number;
  openedAt: number | null;
  placedAt: number | null;
  replyStampId: FestiveStampId | null;
  replyNote: string;
  repliedAt: number | null;
  isUnopened: boolean;
  /** Null until openedAt !== null (even on shared snapshot views). */
  giftType: SecretGiftType | null;
  note: string | null;
}

export type StockingSampleKind =
  | 'candy'
  | 'cookie'
  | 'cocoa'
  | 'sticker'
  | 'note'
  | 'star_ornament';

export interface StockingItem {
  id: string;
  recipient: PlayerId;
  sender: PlayerId | 'pet_egg';
  payloadKind: 'sample' | 'ingredient' | 'festive_dish' | 'pet_egg';
  sampleKind: StockingSampleKind | null;
  ingredientId: IngredientId | null;
  festiveDishId: string | null;
  festiveRecipeId: FestiveRecipeId | null;
  petEggPetId: string | null;
  message: string;
  sentAt: number;
  claimedAt: number | null;
  claimedBy: PlayerId | null;
  eggDayKey?: string | null;
}

export interface StockingState {
  items: StockingItem[];
  lastSentDayBySeat: Record<PlayerId, string | null>;
  claimedEggKeys: string[]; // `${recipient}:${roomDayKey}`
}

export type FestiveRecipeId = 'x01' | 'x02' | 'x03' | 'x04' | 'x05' | 'x06';

export type FestiveDishStatus =
  | 'available'
  | 'left_for_partner'
  | 'gifted_stocking'
  | 'served_mug'
  | 'consumed';

export interface FestiveDishInstance {
  id: string;
  recipeId: Exclude<FestiveRecipeId, 'x06'>;
  cookedBy: PlayerId;
  cookedAt: number;
  status: FestiveDishStatus;
  targetSeat: PlayerId | null;
  consumedAt: number | null;
  consumedBy: PlayerId | null;
  note: string;
}

export interface FestiveDinnerPart {
  preparedBy: PlayerId;
  preparedAt: number;
  usedFreeSupply: boolean;
}

export interface FestiveDinnerState {
  id: string;
  seasonId: ChristmasSeasonId;
  main: FestiveDinnerPart | null;
  dessertDrink: FestiveDinnerPart | null;
  readyAt: number | null;
  enjoyedBy: Record<PlayerId, number | null>;
  completedAt: number | null;
}

export type MemoryId =
  | 'memory_g01'
  | 'memory_c02'
  | 'memory_g05'
  | 'memory_g04'
  | 'memory_c05'
  | 'memory_family'
  | 'memory_light'
  | 'memory_feast';

export interface MemoryUnlockRecord {
  id: MemoryId;
  seasonId: ChristmasSeasonId;
  unlockedAt: number;
  triggerSeat: PlayerId;
  story: BilingualText;
  visitorPetId: string | null;
  stamps: Partial<Record<PlayerId, FestiveStampId>>;
}

export interface WeatherEffectRecord {
  id: string;
  kind: 'snow' | 'jacaranda_petals';
  fromSeat: PlayerId;
  toSeat: PlayerId;
  createdAt: number;
  source: 'globe' | 'drink' | 'festival_hub';
  consumedAt: number | null;
  lastReplayAt: number | null;
}

export interface SantaNoteRecord {
  seasonId: ChristmasSeasonId;
  seat: PlayerId;
  localDate: string;
  createdAt: number;
  readAt: number | null;
  message: BilingualText;
}

export interface ChristmasEventState {
  seasonId: ChristmasSeasonId;
  startedAt: number | null;
  startedBy: PlayerId | null;
  endsAt: number | null; // startedAt + 14 * 24h (open-ended interval: now < endsAt is active)
  cartridgeUnlocked: boolean; // permanent once season starts, even without home_handheld
  /** Per-seat visual preference; hiding decor never affects partner or shared progress. */
  visualEnabled: Record<PlayerId, boolean>;
  tree: TreeState;
  gifts: SecretGiftRecord[];
  giftDrafts: Record<PlayerId, SecretGiftDraft | null>;
  stockings: StockingState;
  festiveMaterialStock: number;
  starterPackClaimed: Record<PlayerId, boolean>;
  dailyPackClaimedDay: Record<PlayerId, string | null>;
  unlockedRecipes: Partial<Record<FestiveRecipeId, { unlockedAt: number; unlockedBy: PlayerId; cookCount: number }>>;
  dishes: FestiveDishInstance[];
  dinner: FestiveDinnerState | null;
  album: Partial<Record<MemoryId, MemoryUnlockRecord>>;
  weatherEffects: WeatherEffectRecord[];
  santaNotes: Partial<Record<PlayerId, SantaNoteRecord>>;
  dualStarShimmerAt: number | null;
  dualStarShimmerCount: number;
}

// === V2.2 Scheme B Catch Game (`catch_cartridge`) ===
export interface CatchRunRecord {
  runId: string;
  seed: number;
  rulesVersion: string;
  score: number;
  maxCombo: number;
  caughtCount: number;
  missedCount: number;
  durationMs: number;
  finishedAt: number;
  playerSeat: PlayerId;
  challengeId: string | null;
  starAwarded: boolean;
}

export interface CatchRunInput {
  runId: string;
  seed: number;
  rulesVersion: string;
  score: number;
  maxCombo: number;
  caughtCount?: number;
  missedCount?: number;
  durationMs: number;
  finishedAt: number;
  playerSeat: PlayerId;
  challengeId?: string | null;
}

export interface CatchChallengeResponse {
  runId: string;
  score: number;
  maxCombo: number;
  diff: number; // responderScore - originScore
  outcome: 'win' | 'loss' | 'tie';
  completedAt: number;
  completedBy: PlayerId;
  replyStampId: FestiveStampId | null;
}

export interface CatchChallenge {
  id: string;
  sourceRunId: string;
  challengerSeat: PlayerId;
  targetSeat: PlayerId;
  seed: number;
  rulesVersion: string;
  originScore: number;
  originMaxCombo: number;
  createdAt: number;
  response: CatchChallengeResponse | null;
}

export interface CatchGameState {
  rulesVersion: string;
  history: CatchRunRecord[];
  personalBest: Record<PlayerId, number>;
  challenges: CatchChallenge[];
}

// === Unified V2.2 Result & Error Types ===
export type V22ErrorKey =
  | 'error.goodNotOwned'
  | 'error.slotInvalid'
  | 'error.slotNotCompatible'
  | 'error.slotConflict'
  | 'error.mugSlotOccupied'
  | 'error.mugEmpty'
  | 'error.mugDrinkInvalid'
  | 'error.cookieJarFull'
  | 'error.cookieJarEmpty'
  | 'error.exchangeInvalid'
  | 'error.notEnoughIngredients'
  | 'error.orderImpactWarning'
  | 'error.dishUnavailable'
  | 'error.dishAlreadyUsed'
  | 'error.seasonNotStarted'
  | 'error.seasonEnded'
  | 'error.seasonAlreadyStarted'
  | 'error.noStarsToHang'
  | 'error.treeNotReadyToLight'
  | 'error.treeAlreadyLit'
  | 'error.giftAlreadySent'
  | 'error.giftNotConfirmed'
  | 'error.giftNotFound'
  | 'error.giftNotYours'
  | 'error.giftAlreadyOpened'
  | 'error.stockingDailyLimit'
  | 'error.stockingItemNotFound'
  | 'error.stockingEggClaimed'
  | 'error.festiveStarterClaimed'
  | 'error.festiveDailyClaimed'
  | 'error.festiveMaterialLow'
  | 'error.dinnerPartTaken'
  | 'error.dinnerNotReady'
  | 'error.dinnerAlreadyEnjoyed'
  | 'error.dinnerSameSeatPrep'
  | 'error.memoryNotUnlocked'
  | 'error.invalidEffect'
  | 'error.catchInvalidRun'
  | 'error.catchWrongSeat'
  | 'error.catchChallengeNotFound'
  | 'error.catchChallengeSeedMismatch'
  | 'error.catchChallengeAlreadyDone'
  | 'error.catchChallengeExists'
  | 'error.migrationConflict'
  | 'error.migrationInvalid'
  | 'error.cloudV22Unsupported';

export interface OrderImpactWarning {
  affectedOrders: MealOrder[];
}

export interface GoodsActionResult<T = unknown> {
  ok: boolean;
  snapshot: import('@/types/game').RoomSnapshot;
  errorKey?: V22ErrorKey;
  data?: T;
  conflictSlot?: RoomSlotState;
  affectedOrders?: MealOrder[];
}

export interface ChristmasActionResult<T = unknown> {
  ok: boolean;
  snapshot: import('@/types/game').RoomSnapshot;
  errorKey?: V22ErrorKey;
  data?: T;
  affectedOrders?: MealOrder[];
}

export interface CatchActionResult<T = unknown> {
  ok: boolean;
  snapshot: import('@/types/game').RoomSnapshot;
  errorKey?: V22ErrorKey;
  data?: T;
}

export interface MigrationReport {
  fromSchemaVersion: number;
  toSchemaVersion: number;
  mappedCards: number;
  mappedPacks: number;
  mappedEvents: number;
  mappedFootprints: number;
  removedWornAccessories: number;
  warnings: string[];
  conflicts: string[];
}

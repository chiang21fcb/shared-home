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
  | 'both_online';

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
  };
  processedActionIds: string[];
}

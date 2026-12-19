import type {
  NoteType,
  PetId,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  StampId,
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

export interface PresenceSnapshot {
  cnOnline: boolean;
  clOnline: boolean;
  bothOnline: boolean;
}

export interface GameRepository {
  readonly mode: 'local' | 'supabase';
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

  /** Replace entire snapshot (DEV local mock debugger only!) */
  replaceLocalSnapshot?(snapshot: RoomSnapshot): Promise<RoomSnapshot>;
  resetLocalSnapshot?(nowMs: number): Promise<RoomSnapshot>;

  subscribe(
    onSnapshot: (snapshot: RoomSnapshot) => void,
    onPresence: (presence: PresenceSnapshot) => void,
    currentActor: () => PlayerId | null
  ): () => void;
  announcePresence(actor: PlayerId | null): void;
}

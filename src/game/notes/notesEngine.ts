import { GAME_BALANCE, getPartnerId } from '@/data/config';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import type {
  NoteType,
  PetId,
  PlayerId,
  RecipeId,
  RoomNote,
  RoomSnapshot,
  StampId,
} from '@/types/game';
import {
  appendRoomEvent,
  cloneSnapshot,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';
import { evaluatePetUnlocks } from '@/game/pets/petEngine';
import {
  recordPacingLateNightMealLeft,
  recordPacingLeftMealClaimed,
} from '@/game/pets/petPacingEngine';
import {
  fulfillQuickOrderOnLeave,
  isQuickOrderEligible,
} from '@/game/v2/orders';
import { tryAwardTreeStar } from '@/game/v22/christmasEngine';

export function sanitizeNoteText(raw: string): string {
  // Safe plain text, Unicode code-point aware max 80 characters (preserving Chinese, Spanish accents & Emoji)
  return Array.from(raw.trim()).slice(0, GAME_BALANCE.noteMaxLength).join('');
}

export interface LeaveMealResult {
  ok: boolean;
  errorKey?: 'error.mealSlotOccupied';
  snapshot: RoomSnapshot;
  newlyUnlockedPets: PetId[];
}

export function leaveMealForPartner(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  recipeId: RecipeId,
  rawMessage: string,
  stampId: StampId | null,
  actionId: string,
  nowMs: number
): LeaveMealResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot, newlyUnlockedPets: [] };
  }
  const receiver = getPartnerId(actor);
  // Per-receiver independent slot: never overwrite partner's unclaimed meal!
  if (snapshot.leftMeals[receiver] && snapshot.leftMeals[receiver]!.claimedAt === null) {
    return {
      ok: false,
      errorKey: 'error.mealSlotOccupied',
      snapshot,
      newlyUnlockedPets: [],
    };
  }

  const next = cloneSnapshot(snapshot);
  const message = sanitizeNoteText(rawMessage);
  const mealId = `meal_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  next.leftMeals[receiver] = {
    id: mealId,
    recipeId,
    createdBy: actor,
    receiver,
    message,
    stampId,
    createdAt: nowMs,
    claimedAt: null,
    replyStampId: null,
  };

  if (message || stampId) {
    const note: RoomNote = {
      id: `note_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'meal_card',
      author: actor,
      receiver,
      content: message,
      stampId,
      petId: null,
      mealId,
      createdAt: nowMs,
      readAt: null,
    };
    next.notes.push(note);
  }

  recordProcessedAction(next, actionId);
  const quickOrderEligible = isQuickOrderEligible(snapshot, actor, receiver, recipeId);
  const quickOrderId = quickOrderEligible ? snapshot.orders[receiver]?.id ?? null : null;
  const leaveEvent = appendRoomEvent(next, actor, 'leave_meal', actionId, nowMs, {
    mealId,
    recipeId,
    receiver,
    stampId,
    hasMessage: Boolean(message),
    orderId: quickOrderId,
  });
  tryAwardTreeStar(next, actor, 'leave_meal', nowMs, { instanceId: mealId });
  let fulfilledOrderId: string | null = null;
  if (quickOrderId) {
    const fulfilled = fulfillQuickOrderOnLeave(
      next,
      actor,
      receiver,
      recipeId,
      mealId,
      leaveEvent.id,
      nowMs
    );
    if (fulfilled) {
      next.stats.totalOrdersFulfilled += 1;
      fulfilledOrderId = fulfilled.orderId;
    }
  }

  // V2.2.1: track late-night local-date key (22:00..04:59 attributed to night-start date) & order fulfillment.
  recordPacingLateNightMealLeft(next, actor, mealId, fulfilledOrderId, nowMs);
  const actorLocal = getLocalTimeSnapshot(actor, nowMs);
  const newlyUnlockedPets = evaluatePetUnlocks(next, actor, nowMs, {
    leftMealAtLateNight: actorLocal.isLateNight,
  });

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return {
    ok: true,
    snapshot: next,
    newlyUnlockedPets,
  };
}

export interface ClaimMealResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  recipeId?: RecipeId;
}

export function claimPartnerMeal(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  replyStampId: StampId | null,
  actionId: string,
  nowMs: number
): ClaimMealResult {
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: false, snapshot };
  }
  const meal = snapshot.leftMeals[actor];
  if (!meal || meal.claimedAt !== null) {
    return { ok: false, snapshot };
  }

  const next = cloneSnapshot(snapshot);
  const recipeId = meal.recipeId;
  const sender = meal.createdBy;

  // Mark associated meal card read
  for (const n of next.notes) {
    if (n.mealId === meal.id && n.readAt === null) {
      n.readAt = nowMs;
    }
  }

  // Clear receiver's slot
  next.leftMeals[actor] = null;

  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'receive_meal', actionId, nowMs, {
    mealId: meal.id,
    recipeId,
    from: sender,
    replyStampId,
  });
  recordPacingLeftMealClaimed(next, actor, meal.id, nowMs);

  if (replyStampId) {
    next.notes.push({
      id: `note_stamp_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type: 'fridge',
      author: actor,
      receiver: sender,
      content: '',
      stampId: replyStampId,
      petId: null,
      mealId: meal.id,
      createdAt: nowMs,
      readAt: null,
    });
    appendRoomEvent(next, actor, 'send_stamp', `${actionId}_st`, nowMs, {
      stampId: replyStampId,
      target: 'meal_reply',
    });
  }

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return { ok: true, snapshot: next, recipeId };
}

export interface PostNoteResult {
  ok: boolean;
  errorKey?: 'error.emptyNote';
  snapshot: RoomSnapshot;
  note?: RoomNote;
}

export function postRoomNote(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  type: NoteType,
  rawContent: string,
  stampId: StampId | null,
  petId: PetId | null,
  actionId: string,
  nowMs: number
): PostNoteResult {
  const content = sanitizeNoteText(rawContent);
  if (!content && !stampId) {
    return { ok: false, errorKey: 'error.emptyNote', snapshot };
  }
  if (hasProcessedAction(snapshot, actionId)) {
    return { ok: true, snapshot };
  }

  const next = cloneSnapshot(snapshot);
  const receiver = getPartnerId(actor);
  const note: RoomNote = {
    id: `note_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    author: actor,
    receiver,
    content,
    stampId,
    petId: type === 'collar' ? petId : null,
    mealId: null,
    createdAt: nowMs,
    readAt: null,
  };
  next.notes.push(note);
  if (next.notes.length > 80) {
    next.notes = next.notes.slice(-80);
  }

  recordProcessedAction(next, actionId);
  if (content) {
    appendRoomEvent(next, actor, 'write_note', actionId, nowMs, {
      noteId: note.id,
      noteType: type,
      petId: note.petId,
      stampId,
    });
  } else if (stampId) {
    appendRoomEvent(next, actor, 'send_stamp', actionId, nowMs, {
      noteId: note.id,
      noteType: type,
      stampId,
      petId: note.petId,
    });
  }

  next.stateVersion += 1;
  next.updatedAt = nowMs;

  return { ok: true, snapshot: next, note };
}

export function replyStampToRescueNote(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  stampId: StampId,
  actionId: string,
  nowMs: number
): RoomSnapshot {
  if (!snapshot.care.rescueNote.active || hasProcessedAction(snapshot, actionId)) {
    return snapshot;
  }
  const next = cloneSnapshot(snapshot);
  next.care.rescueNote.replyStampId = stampId;
  recordProcessedAction(next, actionId);
  appendRoomEvent(next, actor, 'send_stamp', actionId, nowMs, {
    stampId,
    target: 'rescue_reply',
  });
  next.stateVersion += 1;
  next.updatedAt = nowMs;
  return next;
}

export function markNoteRead(snapshot: RoomSnapshot, noteId: string, nowMs: number): RoomSnapshot {
  const target = snapshot.notes.find((n) => n.id === noteId);
  if (!target || target.readAt !== null) return snapshot;
  const next = cloneSnapshot(snapshot);
  const n = next.notes.find((item) => item.id === noteId);
  if (n) n.readAt = nowMs;
  next.updatedAt = nowMs;
  return next;
}

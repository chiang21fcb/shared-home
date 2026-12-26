import { getPartnerId } from '@/data/config';
import { getCardDefinition, findPack, getCardState } from '@/game/v2/seriesState';
import { sliceGraphemes } from '@/game/v2/format';
import type { CardPack, PlayerId, RoomSnapshot, SeriesCardId, TutorialState } from '@/types/game';
import {
  appendRoomEvent,
  hasProcessedAction,
  recordProcessedAction,
} from '@/game/world/initialState';

export const PACK_GIFT_NOTE_MAX = 50;
export const POSTCARD_REVIEW_MAX = 20;
export const PACK_MAILBOX_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export interface OpenPackResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  pack?: CardPack;
  cardId?: SeriesCardId;
  alreadyOpened?: boolean;
  hiddenNote?: string | null;
  errorKey?:
    | 'error.packNotFound'
    | 'error.packNotYours'
    | 'error.packAlreadyOpened'
    | 'error.cardUnavailable';
}

/**
 * Opening is validated inside the caller's single IDB transaction: recipient, unopened state,
 * and the card still reserved for this exact pack. Retrying the same actionId returns the same
 * result instead of drawing again.
 */
export function openCardPack(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  packId: string,
  actionId: string,
  nowMs: number
): OpenPackResult {
  const pack = findPack(snapshot, packId);
  if (!pack) return { ok: false, snapshot, errorKey: 'error.packNotFound' };

  if (hasProcessedAction(snapshot, actionId)) {
    if (pack.status === 'opened' && pack.openedBy === actor) {
      return {
        ok: true,
        snapshot,
        pack,
        cardId: pack.cardId,
        alreadyOpened: true,
        hiddenNote: pack.giftNote,
      };
    }
    return { ok: false, snapshot, errorKey: 'error.packAlreadyOpened' };
  }
  if (pack.recipient !== actor) {
    return { ok: false, snapshot, errorKey: 'error.packNotYours' };
  }
  if (pack.status !== 'unopened') {
    return { ok: false, snapshot, errorKey: 'error.packAlreadyOpened' };
  }
  const card = getCardState(snapshot.series, pack.cardId);
  if (!card || card.reservedPackId !== pack.id || card.ownedAt !== null) {
    return { ok: false, snapshot, errorKey: 'error.cardUnavailable' };
  }

  pack.status = 'opened';
  pack.openedAt = nowMs;
  pack.openedBy = actor;
  pack.location = 'mailbox';
  card.ownedAt = nowMs;
  card.ownedBy = actor;
  card.sourcePackId = pack.id;
  card.reservedPackId = null;
  card.reservedFor = null;
  card.reservedKind = null;
  snapshot.stats.totalPacksOpened += 1;
  const tutorial = snapshot.tutorials[actor];
  if (tutorial && pack.kind === 'welcome') tutorial.rewardClaimed = true;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'open_pack', actionId, nowMs, {
    packId: pack.id,
    packKind: pack.kind,
    cardId: pack.cardId,
    cardKind: getCardDefinition(pack.cardId).kind,
    cardRarity: getCardDefinition(pack.cardId).rarity,
    giver: pack.giver,
    // The hidden +1 note is intentionally NEVER included in events / footprints / DOM previews.
  });

  return {
    ok: true,
    snapshot,
    pack,
    cardId: pack.cardId,
    hiddenNote: pack.giftNote,
  };
}

export interface GiftPackResult {
  ok: boolean;
  snapshot: RoomSnapshot;
  errorKey?: 'error.packNotFound' | 'error.packNotYours' | 'error.packAlreadyGifted';
}

/** Ties a ribbon around an unopened pack and leaves it at the entryway for the partner. */
export function giftCardPack(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  packId: string,
  rawNote: string,
  actionId: string,
  nowMs: number
): GiftPackResult {
  const pack = findPack(snapshot, packId);
  if (!pack) return { ok: false, snapshot, errorKey: 'error.packNotFound' };
  if (hasProcessedAction(snapshot, actionId)) return { ok: true, snapshot };
  if (pack.recipient !== actor) return { ok: false, snapshot, errorKey: 'error.packNotYours' };
  if (pack.status !== 'unopened') return { ok: false, snapshot, errorKey: 'error.packNotFound' };
  if (pack.giver !== null) return { ok: false, snapshot, errorKey: 'error.packAlreadyGifted' };

  pack.recipient = getPartnerId(actor);
  pack.giver = actor;
  pack.giftNote = sliceGraphemes(rawNote, PACK_GIFT_NOTE_MAX) || null;
  pack.giftedAt = nowMs;
  pack.location = 'entry';
  pack.movedToMailboxAt = null;

  recordProcessedAction(snapshot, actionId);
  appendRoomEvent(snapshot, actor, 'gift_pack', actionId, nowMs, {
    packId: pack.id,
    recipient: pack.recipient,
    hasHiddenNote: Boolean(pack.giftNote),
    // note body stays private until the recipient opens it
  });
  return { ok: true, snapshot };
}

/** Time-only pass: 7x24h at the entryway moves unopened gifts into the mailbox; never deletes/opens. */
export function syncPackMailboxForTime(snapshot: RoomSnapshot, nowMs: number): RoomSnapshot {
  let mutated = false;
  for (const pack of snapshot.packs) {
    if (
      pack.status === 'unopened' &&
      pack.location === 'entry' &&
      nowMs - (pack.giftedAt ?? pack.createdAt) >= PACK_MAILBOX_AFTER_MS
    ) {
      pack.location = 'mailbox';
      pack.movedToMailboxAt = nowMs;
      mutated = true;
    }
  }
  if (mutated) {
    snapshot.updatedAt = nowMs;
  }
  return snapshot;
}

/** Card backs allow each seat to write/edit a 20-visible-character postcard note. */
export function setPostcardReview(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  cardId: SeriesCardId,
  rawText: string,
  nowMs: number
): RoomSnapshot {
  const state = getCardState(snapshot.series, cardId);
  const def = getCardDefinition(cardId);
  if (!state || state.ownedAt === null || def.kind !== 'postcard') return snapshot;
  const text = sliceGraphemes(rawText, POSTCARD_REVIEW_MAX);
  const existing = snapshot.series.reviews.find(
    (review) => review.cardId === cardId && review.author === actor
  );
  if (existing) {
    existing.text = text;
    existing.updatedAt = nowMs;
  } else {
    snapshot.series.reviews.push({ cardId, author: actor, text, updatedAt: nowMs });
  }
  snapshot.updatedAt = nowMs;
  return snapshot;
}

export interface TutorialPatch {
  step?: number;
  skipped?: boolean;
  completed?: boolean;
  kitRequested?: boolean;
}

export function updateTutorialState(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  patch: TutorialPatch,
  completedStep: number | null,
  actionId: string,
  nowMs: number
): RoomSnapshot {
  const tutorial: TutorialState | undefined = snapshot.tutorials[actor];
  if (!tutorial) return snapshot;
  if (hasProcessedAction(snapshot, actionId)) return snapshot;
  if (typeof patch.step === 'number') tutorial.step = Math.max(0, Math.min(8, patch.step));
  if (typeof patch.skipped === 'boolean') tutorial.skipped = patch.skipped;
  if (typeof patch.completed === 'boolean') tutorial.completed = patch.completed;
  if (typeof patch.kitRequested === 'boolean') tutorial.kitRequested = patch.kitRequested;
  if (completedStep !== null && !tutorial.completedSteps.includes(completedStep)) {
    tutorial.completedSteps.push(completedStep);
  }
  tutorial.updatedAt = nowMs;
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return snapshot;
}

/** One-time welcome relay ingredient kit for the first tutorial runner (D17's 3 ingredients). */
export function grantTutorialRelayKit(
  snapshot: RoomSnapshot,
  actor: PlayerId,
  actionId: string,
  nowMs: number
): { granted: boolean; snapshot: RoomSnapshot } {
  if (hasProcessedAction(snapshot, actionId)) return { granted: false, snapshot };
  if (snapshot.tutorialKitGrantedBy !== null) return { granted: false, snapshot };
  snapshot.inventory.ing_cn_pork = (snapshot.inventory.ing_cn_pork ?? 0) + 1;
  snapshot.inventory.ing_cl_corn = (snapshot.inventory.ing_cl_corn ?? 0) + 1;
  snapshot.inventory.ing_cl_tomato = (snapshot.inventory.ing_cl_tomato ?? 0) + 1;
  snapshot.tutorialKitGrantedBy = actor;
  const tutorial = snapshot.tutorials[actor];
  if (tutorial) tutorial.kitRequested = true;
  recordProcessedAction(snapshot, actionId);
  snapshot.updatedAt = nowMs;
  return { granted: true, snapshot };
}

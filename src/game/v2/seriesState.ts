import { WELCOME_RESERVED_GOOD, SERIES_1_CARDS } from '@/data/v2Series';
import type {
  CardPack,
  PlayerId,
  RoomSnapshot,
  SeriesCardState,
  SeriesCardId,
  SeriesState,
} from '@/types/game';

export function createEmptySeriesState(): SeriesState {
  return {
    seriesId: 'antipode-1',
    cards: SERIES_1_CARDS.map((card) => ({
      cardId: card.id,
      ownedAt: null,
      ownedBy: null,
      sourcePackId: null,
      reservedPackId: null,
      reservedFor: null,
      reservedKind: null,
    })),
    reviews: [],
    extraCredits: 0,
    welcomeIssued: { cn: false, cl: false },
    nextPackSerial: 1,
  };
}

function reserveCardForPack(
  series: SeriesState,
  cardId: SeriesCardId,
  packId: string,
  recipient: PlayerId,
  kind: 'welcome' | 'stamp'
): SeriesCardState | null {
  const card = series.cards.find((item) => item.cardId === cardId);
  if (!card || card.ownedAt !== null || card.reservedPackId !== null) return null;
  card.reservedPackId = packId;
  card.reservedFor = recipient;
  card.reservedKind = kind;
  return card;
}

/** New room: both seats get one free welcome pack with DISTINCT home goods reserved immediately. */
export function createInitialSeriesAndPacks(nowMs: number): {
  series: SeriesState;
  packs: CardPack[];
} {
  const series = createEmptySeriesState();
  const packs: CardPack[] = [];
  for (const recipient of ['cn', 'cl'] as PlayerId[]) {
    const packId = `pack_welcome_${recipient}`;
    const cardId = WELCOME_RESERVED_GOOD[recipient];
    const serial = series.nextPackSerial++;
    if (!reserveCardForPack(series, cardId, packId, recipient, 'welcome')) {
      throw new Error('Welcome home good reservation failed');
    }
    series.welcomeIssued[recipient] = true;
    packs.push({
      id: packId,
      seriesId: 'antipode-1',
      kind: 'welcome',
      recipient,
      originalRecipient: recipient,
      giver: null,
      cardId,
      status: 'unopened',
      location: 'mailbox',
      createdAt: nowMs,
      openedAt: null,
      openedBy: null,
      giftNote: null,
      giftedAt: null,
      movedToMailboxAt: null,
      serial,
    });
  }
  return { series, packs };
}

function pickFreeCard(series: SeriesState, at: number, serial: number): SeriesCardState | null {
  // Only unreserved, unowned cards can be allocated to a normal stamp pack.
  const free = series.cards
    .filter((card) => card.ownedAt === null && card.reservedPackId === null)
    .sort((a, b) => a.cardId.localeCompare(b.cardId));
  if (free.length === 0) return null;
  const seed = (Math.floor(at / 60000) + serial * 17) % free.length;
  return free[seed];
}

/**
 * Issues a stamp pack and locks its card immediately.
 * When the 16-card series has no free card, stores an extra redemption credit instead of an empty pack.
 */
export function issueStampPack(snapshot: RoomSnapshot, at: number): CardPack | null {
  const serial = snapshot.series.nextPackSerial;
  const card = pickFreeCard(snapshot.series, at, serial);
  if (!card) {
    snapshot.series.extraCredits += 1;
    return null;
  }
  const packId = `pack_stamp_${serial}_${at.toString(36)}`;
  const recipient = card.reservedFor ?? (serial % 2 === 0 ? 'cl' : 'cn');
  if (!reserveCardForPack(snapshot.series, card.cardId, packId, recipient, 'stamp')) {
    snapshot.series.extraCredits += 1;
    return null;
  }
  snapshot.series.nextPackSerial += 1;
  const pack: CardPack = {
    id: packId,
    seriesId: 'antipode-1',
    kind: 'stamp',
    recipient,
    originalRecipient: recipient,
    giver: null,
    cardId: card.cardId,
    status: 'unopened',
    location: 'mailbox',
    createdAt: at,
    openedAt: null,
    openedBy: null,
    giftNote: null,
    giftedAt: null,
    movedToMailboxAt: null,
    serial,
  };
  snapshot.packs.push(pack);
  return pack;
}

/** Same as issueStampPack but explicit recipient; used when a 10-slot completion is earned by a known seat. */
export function issueStampPackFor(
  snapshot: RoomSnapshot,
  recipient: PlayerId,
  at: number
): CardPack | null {
  const serial = snapshot.series.nextPackSerial;
  const card = pickFreeCard(snapshot.series, at, serial);
  if (!card) {
    snapshot.series.extraCredits += 1;
    return null;
  }
  const packId = `pack_stamp_${serial}_${at.toString(36)}`;
  if (!reserveCardForPack(snapshot.series, card.cardId, packId, recipient, 'stamp')) {
    snapshot.series.extraCredits += 1;
    return null;
  }
  snapshot.series.nextPackSerial += 1;
  const pack: CardPack = {
    id: packId,
    seriesId: 'antipode-1',
    kind: 'stamp',
    recipient,
    originalRecipient: recipient,
    giver: null,
    cardId: card.cardId,
    status: 'unopened',
    location: 'mailbox',
    createdAt: at,
    openedAt: null,
    openedBy: null,
    giftNote: null,
    giftedAt: null,
    movedToMailboxAt: null,
    serial,
  };
  snapshot.packs.push(pack);
  return pack;
}

export function getCardDefinition(cardId: SeriesCardId) {
  return SERIES_1_CARDS.find((card) => card.id === cardId)!;
}

export function findPack(snapshot: RoomSnapshot, packId: string): CardPack | undefined {
  return snapshot.packs.find((pack) => pack.id === packId);
}

export function isHomeGoodOwnedInSeries(series: SeriesState, cardId: string): boolean {
  const card = series.cards.find((item) => item.cardId === cardId);
  return Boolean(card && card.ownedAt !== null);
}

export function getCardState(series: SeriesState, cardId: SeriesCardId): SeriesCardState | undefined {
  return series.cards.find((card) => card.cardId === cardId);
}

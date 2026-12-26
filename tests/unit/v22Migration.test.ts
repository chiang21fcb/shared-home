import { describe, expect, it } from 'vitest';
import { LEGACY_ACCESSORY_TO_GOOD, SERIES_1_CARDS } from '@/data/v2Series';
import { upgradeSnapshotCopy, migrateSnapshot } from '@/game/world/migrateSnapshot';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import type { LegacyAccessoryId, RoomSnapshot } from '@/types/game';

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);

function makeSyntheticV21Snapshot(): Record<string, unknown> {
  const base = createInitialRoomSnapshot(T0) as unknown as Record<string, unknown>;
  base.schemaVersion = 2;
  base.wornAccessories = { g01: 'acc_straw_hat', c02: 'acc_sunglasses' };
  const legacyKeys = Object.keys(LEGACY_ACCESSORY_TO_GOOD) as LegacyAccessoryId[];
  const legacyCards = SERIES_1_CARDS.map((def) => {
    const legacyKey = legacyKeys.find((k) => LEGACY_ACCESSORY_TO_GOOD[k] === def.id);
    const id = legacyKey ?? def.id;
    const isCnWelcome = id === 'acc_straw_hat';
    const isClWelcome = id === 'acc_sunglasses';
    return {
      cardId: id,
      ownedAt: isCnWelcome ? T0 + 1000 : null,
      ownedBy: isCnWelcome ? 'cn' : null,
      sourcePackId: isCnWelcome ? 'pack_welcome_cn' : null,
      reservedPackId: isClWelcome ? 'pack_welcome_cl' : null,
      reservedFor: isClWelcome ? 'cl' : null,
      reservedKind: isClWelcome ? 'welcome' : null,
    };
  });
  base.series = {
    seriesId: 'antipode-1',
    cards: legacyCards,
    reviews: [{ cardId: 'card_s1_post_bund_dawn', author: 'cn', text: '早安外滩', updatedAt: T0 + 500 }],
    extraCredits: 2,
    welcomeIssued: { cn: true, cl: true },
    nextPackSerial: 3,
  };
  base.packs = [
    {
      id: 'pack_welcome_cn',
      seriesId: 'antipode-1',
      kind: 'welcome',
      recipient: 'cn',
      originalRecipient: 'cn',
      giver: null,
      cardId: 'acc_straw_hat',
      status: 'opened',
      location: 'mailbox',
      createdAt: T0,
      openedAt: T0 + 1000,
      openedBy: 'cn',
      giftNote: '藏着的话',
      giftedAt: null,
      movedToMailboxAt: null,
      serial: 1,
    },
    {
      id: 'pack_welcome_cl',
      seriesId: 'antipode-1',
      kind: 'welcome',
      recipient: 'cl',
      originalRecipient: 'cl',
      giver: 'cn',
      cardId: 'acc_sunglasses',
      status: 'unopened',
      location: 'entry',
      createdAt: T0,
      openedAt: null,
      openedBy: null,
      giftNote: '送给你',
      giftedAt: T0 + 2000,
      movedToMailboxAt: null,
      serial: 2,
    },
  ];
  base.events = [
    {
      id: 'evt_1',
      actionId: 'a_1',
      actor: 'cn',
      type: 'open_pack',
      createdAt: T0 + 1000,
      data: { packId: 'pack_welcome_cn', cardId: 'acc_straw_hat', cardKind: 'accessory' },
    },
  ];
  base.footprints = [
    {
      id: 'fp_evt_1',
      roomId: 'v21-room',
      seat: 'cn',
      at: T0 + 1000,
      actionType: 'open_pack',
      group: 'pack',
      groupId: 'fpgroup_cn_1',
      objectId: 'pack_welcome_cn',
      sourceEventId: 'evt_1',
      relatedFootprintId: null,
      data: { packId: 'pack_welcome_cn', cardId: 'acc_straw_hat', cardKind: 'accessory' },
    },
  ];
  return base;
}

describe('V2.1 -> V2.2 idempotent copy migration & conflict rollback', () => {
  it('maps all 6 legacy accessories 1:1, preserves timestamps/givers/notes/reviews, removes wornAccessories & never mutates source', () => {
    const raw = makeSyntheticV21Snapshot();
    const rawBefore = JSON.stringify(raw);

    const first = upgradeSnapshotCopy(raw, T0 + 10_000);
    expect(first.ok).toBe(true);
    expect(JSON.stringify(raw)).toBe(rawBefore); // source untouched!

    const snap = first.snapshot!;
    expect(snap.schemaVersion).toBe(4);
    expect('wornAccessories' in snap).toBe(false);
    expect(first.report.fromSchemaVersion).toBe(2);
    expect(first.report.toSchemaVersion).toBe(4);
    expect(first.report.mappedCards).toBe(6);
    expect(first.report.mappedPacks).toBe(2);
    expect(first.report.mappedEvents).toBe(1);
    expect(first.report.mappedFootprints).toBe(1);
    expect(first.report.removedWornAccessories).toBe(2);

    const moonLamp = snap.series.cards.find((c) => c.cardId === 'home_moon_lamp')!;
    expect(moonLamp.ownedBy).toBe('cn');
    expect(moonLamp.ownedAt).toBe(T0 + 1000);
    const mugPair = snap.series.cards.find((c) => c.cardId === 'home_mug_pair')!;
    expect(mugPair.reservedPackId).toBe('pack_welcome_cl');
    expect(mugPair.reservedFor).toBe('cl');

    expect(snap.packs).toHaveLength(2); // never re-issues welcome packs!
    expect(snap.packs[0].cardId).toBe('home_moon_lamp');
    expect(snap.packs[0].giftNote).toBe('藏着的话');
    expect(snap.packs[1].cardId).toBe('home_mug_pair');
    expect(snap.packs[1].giver).toBe('cn');
    expect(snap.packs[1].giftNote).toBe('送给你');

    expect(snap.events[0].data.cardId).toBe('home_moon_lamp');
    expect(snap.events[0].data.cardKind).toBe('home_good');
    expect(snap.events[0].data.legacyCardId).toBe('acc_straw_hat');
    expect(snap.footprints[0].data.cardId).toBe('home_moon_lamp');
    expect(snap.series.reviews[0].text).toBe('早安外滩');
    expect(snap.series.extraCredits).toBe(2);
    expect(snap.goods.cookieJar.count).toBe(0);
    expect(snap.christmas.seasonId).toBe('christmas_01');
    expect(snap.catchGame.rulesVersion).toBe('v22-catch-1');

    // Second run on the already-upgraded copy is 100% idempotent!
    const second = upgradeSnapshotCopy(snap, T0 + 10_000);
    expect(second.ok).toBe(true);
    expect(second.report.mappedCards).toBe(0);
    expect(second.report.mappedPacks).toBe(0);
    expect(second.snapshot).toEqual(snap);
  });

  it('detects mixed legacy + V2.2 ID collisions and aborts safely for rollback', () => {
    const raw = makeSyntheticV21Snapshot();
    const series = raw.series as { cards: Array<Record<string, unknown>> };
    series.cards.push({
      cardId: 'home_moon_lamp',
      ownedAt: T0 + 9999,
      ownedBy: 'cl',
      sourcePackId: 'pack_conflict',
      reservedPackId: null,
      reservedFor: null,
      reservedKind: null,
    });
    const res = upgradeSnapshotCopy(raw, T0 + 20_000);
    expect(res.ok).toBe(false);
    expect(res.errorKey).toBe('error.migrationConflict');
    expect(res.report.conflicts.length).toBeGreaterThan(0);
    expect(() => migrateSnapshot(raw as Partial<RoomSnapshot>, T0 + 20_000)).toThrow(
      /migrationConflict/
    );
  });

  it('keeps V1 cloud snapshots read-only safe with seedV2Content: false', () => {
    const raw = createInitialRoomSnapshot(T0) as unknown as Record<string, unknown>;
    raw.schemaVersion = 1;
    delete raw.series;
    delete raw.packs;
    delete raw.goods;
    delete raw.christmas;
    delete raw.catchGame;
    const upgraded = migrateSnapshot(raw as Partial<RoomSnapshot>, T0 + 5000, {
      seedV2Content: false,
    });
    expect(upgraded.schemaVersion).toBe(4);
    expect(upgraded.series.cards).toHaveLength(16);
    expect(upgraded.packs).toHaveLength(0);
    expect(upgraded.christmas.startedAt).toBeNull();
    expect(upgraded.catchGame.history).toHaveLength(0);
  });

  it('rejects malformed snapshot payloads (e.g. baskets: {}, array root, non-array events) cleanly without throwing', () => {
    const badBaskets = { ...makeSyntheticV21Snapshot(), baskets: {} };
    const r1 = upgradeSnapshotCopy(badBaskets, T0 + 1000);
    expect(r1.ok).toBe(false);
    expect(r1.errorKey).toBe('error.migrationInvalid');
    expect(r1.report.conflicts[0]).toContain('baskets');

    const r2 = upgradeSnapshotCopy([], T0 + 1000);
    expect(r2.ok).toBe(false);
    expect(r2.errorKey).toBe('error.migrationInvalid');

    const badEvents = { ...makeSyntheticV21Snapshot(), events: 'not-an-array' };
    const r3 = upgradeSnapshotCopy(badEvents, T0 + 1000);
    expect(r3.ok).toBe(false);
    expect(r3.errorKey).toBe('error.migrationInvalid');

    const badInventory = { ...makeSyntheticV21Snapshot(), inventory: [] };
    const r4 = upgradeSnapshotCopy(badInventory, T0 + 1000);
    expect(r4.ok).toBe(false);
    expect(r4.errorKey).toBe('error.migrationInvalid');
  });
});

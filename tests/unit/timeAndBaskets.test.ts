import { describe, expect, it, afterEach } from 'vitest';
import {
  getBasketLocalDate,
  getWorldTimeSnapshot,
  resetTimeOverride,
} from '@/services/time/gameClock';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import {
  claimMorningBasket,
  ensureMorningBaskets,
  getUnclaimedBaskets,
} from '@/game/baskets/basketEngine';

describe('Dual-Timezone Clock, Chile DST & Morning Baskets', () => {
  afterEach(() => {
    resetTimeOverride();
  });

  it('dynamically handles Chile DST (11h in Southern summer vs 12h in Southern winter)', () => {
    // Jan 15, 2026: Shanghai UTC+8, Santiago UTC-3 (DST active) -> 11 hours diff, CN Winter x CL Summer
    const janMs = Date.UTC(2026, 0, 15, 12, 0, 0);
    const jan = getWorldTimeSnapshot('cn', janMs);
    expect(jan.hourDifference).toBe(11);
    expect(jan.cn.season).toBe('winter');
    expect(jan.cl.season).toBe('summer');
    expect(jan.cn.hour).toBe(20);
    expect(jan.cl.hour).toBe(9);

    // Jul 15, 2026: Shanghai UTC+8, Santiago UTC-4 (standard winter time) -> 12 hours diff, CN Summer x CL Winter
    const julMs = Date.UTC(2026, 6, 15, 12, 0, 0);
    const jul = getWorldTimeSnapshot('cn', julMs);
    expect(jul.hourDifference).toBe(12);
    expect(jul.cn.season).toBe('summer');
    expect(jul.cl.season).toBe('winter');
    expect(jul.cn.hour).toBe(20);
    expect(jul.cl.hour).toBe(8);
  });

  it('correctly determines local calendar date and partner yesterday/tomorrow delta', () => {
    // 2026-12-20 01:00 Shanghai = 2026-12-19 17:00 UTC = 2026-12-19 14:00 Santiago
    const epoch = Date.UTC(2026, 11, 19, 17, 0, 0);
    const asCn = getWorldTimeSnapshot('cn', epoch);
    expect(asCn.cn.localDate).toBe('2026-12-20');
    expect(asCn.cl.localDate).toBe('2026-12-19');
    expect(asCn.partnerDayDelta).toBe(-1);

    const asCl = getWorldTimeSnapshot('cl', epoch);
    expect(asCl.partnerDayDelta).toBe(1);
  });

  it('respects exact 06:00 local morning basket refresh boundary', () => {
    // 2026-12-20 05:59 Shanghai = 2026-12-19 21:59 UTC
    const beforeRefresh = Date.UTC(2026, 11, 19, 21, 59, 0);
    expect(getBasketLocalDate('cn', beforeRefresh)).toBe('2026-12-19');

    // 2026-12-20 06:00 Shanghai = 2026-12-19 22:00 UTC
    const atRefresh = Date.UTC(2026, 11, 19, 22, 0, 0);
    expect(getBasketLocalDate('cn', atRefresh)).toBe('2026-12-20');
  });

  it('caps offline stored baskets at 3 per player and prevents duplicate claims', () => {
    const day0 = Date.UTC(2026, 11, 10, 4, 0, 0);
    let snap = createInitialRoomSnapshot(day0);

    // Jump 6 days ahead offline
    const day6 = day0 + 6 * 24 * 60 * 60 * 1000;
    snap = ensureMorningBaskets(snap, day6);

    const cnUnclaimed = getUnclaimedBaskets(snap, 'cn');
    const clUnclaimed = getUnclaimedBaskets(snap, 'cl');
    expect(cnUnclaimed.length).toBeLessThanOrEqual(3);
    expect(clUnclaimed.length).toBeLessThanOrEqual(3);
    expect(cnUnclaimed.length).toBe(3);

    // Partner CL helps bring CN's basket into fridge
    const targetBasket = cnUnclaimed[0];
    const first = claimMorningBasket(snap, 'cl', targetBasket.id, 'act_claim_1', day6);
    expect(first.claimed).toBe(true);
    expect(first.wasHelpForPartner).toBe(true);
    expect(first.snapshot.events.some((e) => e.type === 'help_collect_basket')).toBe(true);

    // Simultaneous / duplicate claim on same basket MUST fail
    const second = claimMorningBasket(first.snapshot, 'cn', targetBasket.id, 'act_claim_2', day6 + 100);
    expect(second.claimed).toBe(false);
    expect(second.snapshot.inventory).toEqual(first.snapshot.inventory);
  });
});

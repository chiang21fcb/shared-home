import React, { useEffect, useMemo, useState } from 'react';
import { getPartnerId } from '@/data/config';
import { RECIPE_LIST } from '@/data/recipes';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { canCookRecipe } from '@/game/cooking/cookingEngine';
import { findLatestPartnerReplyGroupId } from '@/game/v2/timeline';
import { getStockingUnreadCount } from '@/game/v22/christmasEngine';
import { STORAGE_KEYS } from '@/services/runtime/offlineEntry';
import { t, type MessageKey } from '@/i18n';
import type { Locale, PlayerId, RoomSnapshot } from '@/types/game';

export type DailyAction =
  | 'basket'
  | 'fridge'
  | 'kitchen'
  | 'relay'
  | 'cloche'
  | 'mailbox'
  | 'pets'
  | 'care'
  | 'packs'
  | 'orders'
  | 'naming'
  | 'timeline'
  | 'goods'
  | 'christmas'
  | 'xmas_gifts'
  | 'xmas_stockings'
  | 'xmas_dinner'
  | 'catch'
  | 'visitor'
  | 'pet_milestones';

interface DailyNoteProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  mapEnabled: boolean;
  onAction: (action: DailyAction) => void;
  onToggleMap: () => void;
}

interface Suggestion {
  key: MessageKey;
  action: DailyAction;
  params?: Record<string, string | number>;
}

export const DailyNote: React.FC<DailyNoteProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  mapEnabled,
  onAction,
  onToggleMap,
}) => {
  const tutorial = snapshot.tutorials?.[seat];
  const tutorialActive = Boolean(tutorial && !tutorial.completed && !tutorial.skipped);
  const [manualCollapsed, setManualCollapsed] = useState(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEYS.guideCollapsed) === '1';
    } catch {
      return false;
    }
  });
  const [tutorialCollapsed, setTutorialCollapsed] = useState(tutorialActive);
  useEffect(() => {
    if (tutorialActive) setTutorialCollapsed(true);
  }, [tutorialActive]);
  const collapsed = tutorialActive ? tutorialCollapsed : manualCollapsed;

  const suggestions = useMemo<Suggestion[]>(() => {
    const list: Suggestion[] = [];
    const add = (
      key: MessageKey,
      action: DailyAction,
      params?: Record<string, string | number>
    ) => {
      if (list.length < 3 && !list.some((item) => item.key === key)) {
        list.push({ key, action, params });
      }
    };
    const partner = getPartnerId(seat);
    const mine = getUnclaimedBaskets(snapshot, seat);
    const theirs = getUnclaimedBaskets(snapshot, partner);
    const incomingMeal = snapshot.leftMeals[seat];
    const relay = snapshot.relayPot;
    const relayActive = Boolean(relay && relay.status !== 'idle' && relay.status !== 'collected');
    const partnerGift = snapshot.packs.find(
      (pack) =>
        pack.status === 'unopened' &&
        pack.recipient === seat &&
        pack.giver === partner
    );
    const hasUnopenedPack = snapshot.packs.some(
      (pack) => pack.status === 'unopened' && pack.recipient === seat
    );
    const hasPartnerReply = Boolean(findLatestPartnerReplyGroupId(snapshot, seat, nowMs));
    const partnerOrder = snapshot.orders[partner];
    const anyOrderActive = Boolean(
      snapshot.orders[seat]?.status === 'active' ||
        (partnerOrder && partnerOrder.status === 'active')
    );
    const careIssue =
      snapshot.care.herbStatus === 'thirsty' ||
      snapshot.care.dustBunnies.length > 0 ||
      snapshot.care.pawNoteActive;
    const canCookHot = RECIPE_LIST.some(
      (recipe) => !recipe.isRelay && recipe.isHotDish && canCookRecipe(snapshot.inventory, recipe.id)
    );

    // V2.2 partner-centered signals (strictly zero-leak for unopened secret gifts!)
    const hasUnreadSecretGift = snapshot.christmas.gifts.some(
      (g) => g.recipient === seat && g.openedAt === null
    );
    const myDrink = snapshot.goods.mugPair[seat];
    const hasUnreadDrink = Boolean(myDrink && myDrink.claimedAt === null);
    const lamp = snapshot.goods.moonLamp;
    const hasUnreadMoonNote = Boolean(
      lamp.note && lamp.noteAuthor === partner && !lamp.reply && !lamp.replyStampId
    );
    const unreadStockings = getStockingUnreadCount(snapshot, seat);
    const dinner = snapshot.christmas.dinner;
    const canEnjoyDinner = Boolean(
      dinner && dinner.readyAt !== null && dinner.enjoyedBy[seat] === null
    );
    const hasPendingChallenge = snapshot.catchGame.challenges.some(
      (c) => c.targetSeat === seat && c.response === null
    );
    const activeVisitor = snapshot.petPacing.activeVisitor;
    const pendingMilestones = snapshot.petPacing.pendingMilestoneNoticeKeys.length;

    // Gentle visitor & partner-centred priority (zero countdowns, max 3 compact items!).
    if (activeVisitor?.stage === 'ready_to_welcome') add('dailyNote.focusVisitorReady', 'visitor');
    else if (activeVisitor?.stage === 'visiting') add('dailyNote.focusVisitorArrived', 'visitor');
    else if (activeVisitor?.stage === 'trace') add('dailyNote.focusVisitorTrace', 'visitor');
    if (hasUnreadSecretGift) add('dailyNote.focusSecretGift', 'xmas_gifts');
    if (hasUnreadDrink) add('dailyNote.focusDrink', 'goods');
    if (hasUnreadMoonNote) add('dailyNote.focusMoonNote', 'goods');
    if (unreadStockings > 0) add('dailyNote.focusStocking', 'xmas_stockings', { count: unreadStockings });
    if (incomingMeal) add('dailyNote.focusCloche', 'cloche');
    if (canEnjoyDinner) add('dailyNote.focusDinner', 'xmas_dinner');
    if (relayActive && relay) {
      if (relay.status === 'warming' && relay.startedBy !== seat) add('dailyNote.focusRelayReady', 'relay');
      else add('dailyNote.focusRelay', 'relay');
    }
    if (pendingMilestones > 0) add('dailyNote.focusPetMilestones', 'pet_milestones', { count: pendingMilestones });
    if (hasPendingChallenge) add('dailyNote.focusCatchChallenge', 'catch');
    if (partnerGift) add('dailyNote.focusGiftPack', 'packs');
    if (hasPartnerReply) add('dailyNote.focusReply', 'timeline');
    if (hasUnopenedPack && !partnerGift) add('dailyNote.focusPack', 'packs');
    if (anyOrderActive) add('dailyNote.focusOrders', 'orders');
    if (mine.length > 0) add('dailyNote.focusBasket', 'basket');
    if (careIssue) add('dailyNote.focusCare', 'care');
    if (theirs.length > 0) add('dailyNote.focusBasketHelp', 'basket');
    if (canCookHot) add('dailyNote.focusCook', 'kitchen');
    return list.slice(0, 3);
  }, [snapshot, seat, nowMs]);

  const pendingNamingCount = useMemo(
    () =>
      Object.values(snapshot.pets).filter(
        (pet) =>
          pet.unlockedAt !== null &&
          pet.unlockedBy === seat &&
          !pet.customName
      ).length,
    [snapshot.pets, seat]
  );

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (tutorialActive) setTutorialCollapsed(next);
    setManualCollapsed(next);
    try {
      sessionStorage.setItem(STORAGE_KEYS.guideCollapsed, next ? '1' : '0');
    } catch {
      // ignore storage restrictions
    }
  };

  return (
    <aside className={`daily-note ${collapsed ? 'collapsed' : ''}`} aria-label={t(locale, 'dailyNote.title')}>
      <div className="daily-note-head">
        <div className="daily-note-title">
          <span>{t(locale, 'dailyNote.title')}</span>
          <span className="daily-note-stamp">{t(locale, 'dailyNote.stampProgress', { filled: snapshot.stampCard.slots.length })}</span>
          {tutorialActive && tutorial && (
            <span className="daily-note-tutorial-progress">
              {t(locale, 'tutorial.stepOf', { step: Math.min(8, tutorial.step + 1) })}
            </span>
          )}
        </div>
        <div className="daily-note-head-actions">
          <button
            type="button"
            className={`daily-note-map ${mapEnabled ? 'active' : ''}`}
            aria-pressed={mapEnabled}
            onClick={onToggleMap}
            title={t(locale, 'dailyNote.mapHint')}
          >
            {t(locale, 'dailyNote.mapLabel')}
          </button>
          <button type="button" className="daily-note-fold" onClick={toggleCollapsed}>
            {collapsed ? t(locale, 'dailyNote.expand') : t(locale, 'dailyNote.collapse')}
          </button>
        </div>
      </div>
      {pendingNamingCount > 0 && (
        <button
          type="button"
          className="daily-note-naming"
          onClick={() => onAction('naming')}
        >
          {t(locale, 'dailyNote.focusNaming', { count: pendingNamingCount })}
        </button>
      )}
      {!collapsed && (
        <>
          {suggestions.length === 0 ? (
            <div className="daily-note-empty">{t(locale, 'dailyNote.empty')}</div>
          ) : (
            <div className="daily-note-list">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.key}
                  type="button"
                  className="daily-note-item"
                  onClick={() => onAction(suggestion.action)}
                >
                  <span>{t(locale, suggestion.key, suggestion.params)}</span>
                  <em>{t(locale, 'dailyNote.goto')} →</em>
                </button>
              ))}
            </div>
          )}
          <div className="daily-note-quick-row">
            <button type="button" className="daily-note-chip" onClick={() => onAction('goods')}>
              {t(locale, 'dailyNote.quickGoods')}
            </button>
            <button type="button" className="daily-note-chip" onClick={() => onAction('christmas')}>
              {t(locale, 'dailyNote.quickChristmas')}
            </button>
            <button type="button" className="daily-note-chip" onClick={() => onAction('catch')}>
              {t(locale, 'dailyNote.quickCatch')}
            </button>
          </div>
          {suggestions.length === 0 && (
            <div className="daily-note-goodbye">{t(locale, 'dailyNote.tutorialNoAction')}</div>
          )}
        </>
      )}
    </aside>
  );
};

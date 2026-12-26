import React, { useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS, getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { MealClocheVisual } from '@/components/kitchen/MealClocheVisual';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId, RoomSnapshot, StampId } from '@/types/game';

interface ClocheDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onClaimMeal: (replyStamp: StampId | null) => Promise<boolean>;
  onGoToKitchen: () => void;
  onClose: () => void;
  /** Which cloche was clicked (recipient seat); keeps the clicked card first. */
  focusSlot?: PlayerId | null;
}

export const ClocheDrawer: React.FC<ClocheDrawerProps> = ({
  snapshot,
  seat,
  locale,
  onClaimMeal,
  onGoToKitchen,
  onClose,
  focusSlot = null,
}) => {
  const [lifted, setLifted] = useState(false);
  const [replyStamp, setReplyStamp] = useState<StampId | null>('stamp_heart');

  const partnerId = getPartnerId(seat);
  const incoming = snapshot.leftMeals[seat];
  const outgoing = snapshot.leftMeals[partnerId];

  const cards = [
    ...(incoming ? [{ recipient: seat, meal: incoming, incoming: true }] : []),
    ...(outgoing ? [{ recipient: partnerId, meal: outgoing, incoming: false }] : []),
  ].sort((a, b) => Number(b.recipient === focusSlot) - Number(a.recipient === focusSlot));

  return (
    <StorybookDrawer
      title={t(locale, 'cloche.title')}
      locale={locale}
      onClose={onClose}
    >
      {cards.map(({ recipient, meal, incoming: isIncoming }) =>
        isIncoming ? (
          <div
            key={recipient}
            className="story-card highlight cloche-meal-card"
            data-cloche-card={recipient}
            data-meal-direction="incoming"
            style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: '#8C5A3C' }}>
              {t(locale, 'cloche.fromPartner', {
                actor: pickText(PLAYERS[meal.createdBy].shortLabel, locale),
              })}
            </div>

            <div className="cloche-layered-stage cloche-layered-stage-large">
              <MealClocheVisual
                recipeId={meal.recipeId}
                showGlass={!lifted}
                glowing
              />
            </div>

            {!lifted ? (
              <button
                type="button"
                className="story-btn primary"
                onClick={() => setLifted(true)}
              >
                {t(locale, 'cloche.liftBtn')}
              </button>
            ) : (
              <>
                <div style={{ fontSize: 17, fontWeight: 800 }}>
                  {pickText(RECIPES[meal.recipeId].name, locale)}
                </div>

                {(meal.message || meal.stampId) && (
                  <div
                    className="story-card"
                    style={{
                      width: '100%',
                      background: '#FFFDF8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 12,
                      textAlign: 'left',
                    }}
                  >
                    {meal.stampId && (
                      <img
                        src={getAssetUrl(meal.stampId)}
                        alt={meal.stampId}
                        style={{ width: 48, height: 48, objectFit: 'contain', flexShrink: 0 }}
                      />
                    )}
                    <div>
                      {meal.message ? (
                        <div style={{ fontSize: 14, fontWeight: 600, wordBreak: 'break-word' }}>
                          “{meal.message}”
                        </div>
                      ) : meal.stampId ? (
                        <div style={{ fontSize: 13, color: '#6F5442' }}>
                          {pickText(STAMPS[meal.stampId].meaning, locale)}
                        </div>
                      ) : null}
                      <div style={{ fontSize: 11.5, color: '#8C5A3C', marginTop: 4 }}>
                        {new Date(meal.createdAt).toLocaleString(locale, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ width: '100%', textAlign: 'left' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    {t(locale, 'cloche.replyStamp')}
                  </div>
                  <StampPicker locale={locale} selected={replyStamp} onSelect={setReplyStamp} />
                </div>

                <button
                  type="button"
                  className="story-btn primary"
                  style={{ width: '100%' }}
                  onClick={async () => {
                    const ok = await onClaimMeal(replyStamp);
                    if (ok) onClose();
                  }}
                >
                  {t(locale, 'cloche.claimBtn')}
                </button>
              </>
            )}
          </div>
        ) : (
          <div
            key={recipient}
            className="story-card cloche-meal-card cloche-outgoing-card"
            data-cloche-card={recipient}
            data-meal-direction="outgoing"
            style={{ display: 'flex', alignItems: 'center', gap: 12 }}
          >
            <div className="cloche-layered-stage cloche-layered-stage-small">
              <MealClocheVisual recipeId={meal.recipeId} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#8C5A3C', marginBottom: 3 }}>
                {t(locale, 'cloche.outgoingLabel', {
                  actor: pickText(PLAYERS[recipient].shortLabel, locale),
                })}
              </div>
              <div style={{ fontSize: 13, color: '#6F5442' }}>
                {t(locale, 'cloche.waitingPartner', {
                  dish: pickText(RECIPES[meal.recipeId].name, locale),
                })}
              </div>
            </div>
          </div>
        )
      )}

      {cards.length === 0 && (
        <div className="story-card" style={{ textAlign: 'center', padding: 22 }}>
          <div className="cloche-layered-stage cloche-layered-stage-empty">
            <MealClocheVisual recipeId={null} />
          </div>
          <p style={{ fontSize: 13.5, color: '#6F5442', margin: '10px 0 14px' }}>
            {t(locale, 'cloche.leaveDesc')}
          </p>
          <button type="button" className="story-btn primary" onClick={onGoToKitchen}>
            {t(locale, 'hud.kitchen')}
          </button>
        </div>
      )}
    </StorybookDrawer>
  );
};

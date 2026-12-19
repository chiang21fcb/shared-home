import React, { useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS, getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId, RoomSnapshot, StampId } from '@/types/game';

interface ClocheDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onClaimMeal: (replyStamp: StampId | null) => Promise<boolean>;
  onGoToKitchen: () => void;
  onClose: () => void;
}

export const ClocheDrawer: React.FC<ClocheDrawerProps> = ({
  snapshot,
  seat,
  locale,
  onClaimMeal,
  onGoToKitchen,
  onClose,
}) => {
  const [lifted, setLifted] = useState(false);
  const [replyStamp, setReplyStamp] = useState<StampId | null>('stamp_heart');

  const partnerId = getPartnerId(seat);
  const incoming = snapshot.leftMeals[seat];
  const outgoing = snapshot.leftMeals[partnerId];

  return (
    <StorybookDrawer
      title={t(locale, 'cloche.title')}
      locale={locale}
      onClose={onClose}
    >
      {incoming ? (
        <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#8C5A3C' }}>
            {t(locale, 'cloche.fromPartner', {
              actor: pickText(PLAYERS[incoming.createdBy].shortLabel, locale),
            })}
          </div>

          {!lifted ? (
            <>
              <img
                src={getAssetUrl('obj_meal_cloche')}
                alt="Glass cloche"
                style={{ width: 148, height: 148, objectFit: 'contain' }}
              />
              <button
                type="button"
                className="story-btn primary"
                onClick={() => setLifted(true)}
              >
                {t(locale, 'cloche.liftBtn')}
              </button>
            </>
          ) : (
            <>
              <img
                src={getAssetUrl(RECIPES[incoming.recipeId].dishAssetId)}
                alt={incoming.recipeId}
                style={{ width: 124, height: 124, objectFit: 'contain' }}
              />
              <div style={{ fontSize: 17, fontWeight: 800 }}>
                {pickText(RECIPES[incoming.recipeId].name, locale)}
              </div>

              {(incoming.message || incoming.stampId) && (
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
                  {incoming.stampId && (
                    <img
                      src={getAssetUrl(incoming.stampId)}
                      alt={incoming.stampId}
                      style={{ width: 48, height: 48, objectFit: 'contain', flexShrink: 0 }}
                    />
                  )}
                  <div>
                    {incoming.message ? (
                      <div style={{ fontSize: 14, fontWeight: 600, wordBreak: 'break-word' }}>
                        “{incoming.message}”
                      </div>
                    ) : incoming.stampId ? (
                      <div style={{ fontSize: 13, color: '#6F5442' }}>
                        {pickText(STAMPS[incoming.stampId].meaning, locale)}
                      </div>
                    ) : null}
                    <div style={{ fontSize: 11.5, color: '#8C5A3C', marginTop: 4 }}>
                      {new Date(incoming.createdAt).toLocaleString(locale, {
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
      ) : null}

      {outgoing && (
        <div className="story-card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src={getAssetUrl('obj_meal_cloche')}
            alt=""
            style={{ width: 64, height: 64, objectFit: 'contain' }}
          />
          <div style={{ fontSize: 13, color: '#6F5442' }}>
            {t(locale, 'cloche.waitingPartner', {
              dish: pickText(RECIPES[outgoing.recipeId].name, locale),
            })}
          </div>
        </div>
      )}

      {!incoming && !outgoing && (
        <div className="story-card" style={{ textAlign: 'center', padding: 22 }}>
          <img
            src={getAssetUrl('obj_meal_cloche')}
            alt=""
            style={{ width: 92, height: 92, opacity: 0.72, objectFit: 'contain' }}
          />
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

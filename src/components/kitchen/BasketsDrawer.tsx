import React from 'react';
import { getAssetUrl } from '@/data/assets';
import { INGREDIENTS } from '@/data/ingredients';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { pickText, t } from '@/i18n';
import type { IngredientId, Locale, PlayerId, RoomSnapshot } from '@/types/game';

interface BasketsDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onClaimBasket: (basketId: string, isHelp: boolean) => void;
  onClose: () => void;
}

export const BasketsDrawer: React.FC<BasketsDrawerProps> = ({
  snapshot,
  seat,
  locale,
  onClaimBasket,
  onClose,
}) => {
  const unclaimed = getUnclaimedBaskets(snapshot);

  return (
    <StorybookDrawer
      title={t(locale, 'basket.title')}
      subtitle={t(locale, 'basket.storedHint')}
      locale={locale}
      onClose={onClose}
    >
      {unclaimed.length === 0 ? (
        <div className="story-card" style={{ textAlign: 'center', padding: 24 }}>
          <img
            src={getAssetUrl('obj_basket_china')}
            alt=""
            style={{ width: 72, height: 72, opacity: 0.5, objectFit: 'contain' }}
          />
          <p style={{ margin: '10px 0 0', fontSize: 13.5, color: '#6F5442' }}>
            {t(locale, 'basket.empty')}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {unclaimed.map((basket) => {
            const isMine = basket.owner === seat;
            const entries = Object.entries(basket.contents) as Array<[IngredientId, number]>;
            return (
              <div
                key={basket.id}
                className={`story-card ${isMine ? 'highlight' : ''}`}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <img
                    src={getAssetUrl(
                      basket.owner === 'cn' ? 'obj_basket_china' : 'obj_basket_chile'
                    )}
                    alt={basket.owner}
                    style={{ width: 64, height: 64, objectFit: 'contain', flexShrink: 0 }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {t(locale, basket.owner === 'cn' ? 'basket.cnName' : 'basket.clName')}
                    </div>
                    <div style={{ fontSize: 12, color: '#6F5442' }}>{basket.localDate}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {entries.map(([ingId, qty]) => (
                        <span
                          key={ingId}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            background: '#FFFDF8',
                            border: '1px solid #DECAB1',
                            borderRadius: 999,
                            padding: '2px 8px 2px 4px',
                            fontSize: 12,
                          }}
                        >
                          <img
                            src={getAssetUrl(ingId)}
                            alt={ingId}
                            style={{ width: 22, height: 22, objectFit: 'contain' }}
                          />
                          {pickText(INGREDIENTS[ingId].name, locale)} ×{qty}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className={`story-btn ${isMine ? 'primary' : 'moss'}`}
                  style={{ width: '100%' }}
                  onClick={() => onClaimBasket(basket.id, !isMine)}
                >
                  {t(locale, isMine ? 'basket.claimMine' : 'basket.helpPartner')}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </StorybookDrawer>
  );
};

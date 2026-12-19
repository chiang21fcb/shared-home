import React from 'react';
import { getAssetUrl } from '@/data/assets';
import { SPACES, getPartnerId } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { SCENE_PROPS } from '@/data/sceneLayout';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { pickText } from '@/i18n';
import type { Locale, PlayerId, RoomSnapshot } from '@/types/game';
import type { WorldTimeSnapshot } from '@/services/time/gameClock';

interface ScenePropsLayerProps {
  snapshot: RoomSnapshot;
  worldTime: WorldTimeSnapshot;
  seat: PlayerId;
  locale: Locale;
  mailboxPopping: boolean;
  hasUnreadDiary: boolean;
  onOpenBaskets: () => void;
  onOpenFridge: () => void;
  onOpenKitchen: () => void;
  onOpenRelay: () => void;
  onOpenCloche: () => void;
  onOpenMailbox: () => void;
  onOpenHooks: () => void;
  onOpenCabinet: () => void;
  onOpenPawNote: () => void;
  onClickHerbs: () => void;
  onCleanDust: (dustId: string) => void;
  onClickFutureSpace: (spaceId: 'floor2' | 'backyard') => void;
}

export const ScenePropsLayer: React.FC<ScenePropsLayerProps> = React.memo(
  ({
    snapshot,
    worldTime,
    seat,
    locale,
    mailboxPopping,
    hasUnreadDiary,
    onOpenBaskets,
    onOpenFridge,
    onOpenKitchen,
    onOpenRelay,
    onOpenCloche,
    onOpenMailbox,
    onOpenHooks,
    onOpenCabinet,
    onOpenPawNote,
    onClickHerbs,
    onCleanDust,
    onClickFutureSpace,
  }) => {
    const partnerId = getPartnerId(seat);
    const cnBaskets = getUnclaimedBaskets(snapshot, 'cn');
    const clBaskets = getUnclaimedBaskets(snapshot, 'cl');

    // Reverse-season hooks: automatically swap sides when CN/CL seasons invert!
    const cnIsCold = worldTime.cn.season === 'winter' || worldTime.cn.season === 'autumn';
    const leftHookAsset = cnIsCold ? 'obj_hook_winter' : 'obj_hook_summer';
    const rightHookAsset = cnIsCold ? 'obj_hook_summer' : 'obj_hook_winter';

    // Meal cloche: prioritize showing incoming meal for current seat, else outgoing meal waiting for partner
    const incomingMeal = snapshot.leftMeals[seat];
    const outgoingMeal = snapshot.leftMeals[partnerId];
    const showCloche = Boolean(incomingMeal || outgoingMeal);

    // Relay slow cooker: ONLY overlay obj_pot_cooking when cooking/warming (when idle, painted pot in bg_1f is used!)
    const relayJob = snapshot.relayPot;
    const isRelayActive = Boolean(relayJob && relayJob.status !== 'collected' && relayJob.status !== 'idle');
    const isRelayWarming = Boolean(relayJob && relayJob.status === 'warming');

    // Fridge sticky notes & stamps
    const fridgeTextNotes = snapshot.notes
      .filter((n) => n.type === 'fridge' && n.content.length > 0)
      .slice(-4);
    const fridgeStamps = snapshot.notes
      .filter((n) => n.type === 'fridge' && n.stampId !== null)
      .slice(-4);

    const herbAsset =
      snapshot.care.herbStatus === 'thirsty' ? 'obj_herb_thirsty' : 'obj_herb_healthy';

    const stairSignText = pickText(SPACES.floor2.comingSoonSign!, locale);
    const backdoorSignText = pickText(SPACES.backyard.comingSoonSign!, locale);

    return (
      <div className="scene-layer" style={{ pointerEvents: 'none' }}>
        {/* 1. Display Cabinet clickable hotspot + actual unlocked trinkets on shelves! */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Display Cabinet"
          onClick={onOpenCabinet}
          style={{
            left: SCENE_PROPS.displayCabinet.x,
            top: SCENE_PROPS.displayCabinet.y,
            width: SCENE_PROPS.displayCabinet.width,
            height: SCENE_PROPS.displayCabinet.height,
            pointerEvents: 'auto',
          }}
        />
        {snapshot.collectibles.map((col) => {
          const slot =
            SCENE_PROPS.cabinetSlots[col.shelfSlot % SCENE_PROPS.cabinetSlots.length];
          return (
            <img
              key={col.id}
              src={getAssetUrl(col.assetId)}
              alt={pickText(col.title, locale)}
              style={{
                position: 'absolute',
                left: slot.x - slot.size / 2,
                top: slot.y - slot.size,
                width: slot.size,
                height: slot.size,
                objectFit: 'contain',
                pointerEvents: 'none',
                filter: 'drop-shadow(0 1px 2px rgba(74,53,40,0.35))',
              }}
            />
          );
        })}

        {/* 2. Reserved Future Space Plaques (2F Staircase & Backyard Door) */}
        <button
          type="button"
          className="wood-plaque"
          onClick={() => onClickFutureSpace('floor2')}
          style={{
            left: SCENE_PROPS.stairSign.x,
            top: SCENE_PROPS.stairSign.y,
            width: SCENE_PROPS.stairSign.width,
            minHeight: SCENE_PROPS.stairSign.height,
            transform: `rotate(${SCENE_PROPS.stairSign.rotateDeg}deg)`,
          }}
        >
          {stairSignText}
        </button>

        <button
          type="button"
          className="wood-plaque"
          onClick={() => onClickFutureSpace('backyard')}
          style={{
            left: SCENE_PROPS.backdoorSign.x,
            top: SCENE_PROPS.backdoorSign.y,
            width: SCENE_PROPS.backdoorSign.width,
            minHeight: SCENE_PROPS.backdoorSign.height,
            transform: `rotate(${SCENE_PROPS.backdoorSign.rotateDeg}deg)`,
            zIndex: 6,
          }}
        >
          {backdoorSignText}
        </button>

        {/* 3. Reverse-Season Coat Hooks (auto-swap with hemisphere seasons!) */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Seasonal Coat Hooks"
          onClick={onOpenHooks}
          style={{
            left: SCENE_PROPS.hooks.rail.x,
            top: SCENE_PROPS.hooks.rail.y,
            width: SCENE_PROPS.hooks.rail.width,
            height: SCENE_PROPS.hooks.rail.height,
            pointerEvents: 'auto',
          }}
        >
          <img
            src={getAssetUrl(leftHookAsset)}
            alt="China season hook"
            style={{
              position: 'absolute',
              left: SCENE_PROPS.hooks.leftSlot.cx - SCENE_PROPS.hooks.rail.x - SCENE_PROPS.hooks.leftSlot.width / 2,
              top: SCENE_PROPS.hooks.leftSlot.top - SCENE_PROPS.hooks.rail.y,
              width: SCENE_PROPS.hooks.leftSlot.width,
              height: SCENE_PROPS.hooks.leftSlot.width,
              objectFit: 'contain',
              filter: 'drop-shadow(0 2px 4px rgba(74,53,40,0.2))',
            }}
          />
          <img
            src={getAssetUrl(rightHookAsset)}
            alt="Chile season hook"
            style={{
              position: 'absolute',
              left: SCENE_PROPS.hooks.rightSlot.cx - SCENE_PROPS.hooks.rail.x - SCENE_PROPS.hooks.rightSlot.width / 2,
              top: SCENE_PROPS.hooks.rightSlot.top - SCENE_PROPS.hooks.rail.y,
              width: SCENE_PROPS.hooks.rightSlot.width,
              height: SCENE_PROPS.hooks.rightSlot.width,
              objectFit: 'contain',
              filter: 'drop-shadow(0 2px 4px rgba(74,53,40,0.2))',
            }}
          />
        </button>

        {/* 4. Antipode Core Mailbox (with gentle Earth-core pop animation!) */}
        <button
          type="button"
          className={`scene-hotspot ${mailboxPopping ? 'mailbox-pop-anim' : ''}`}
          aria-label="Antipode Mailbox"
          onClick={onOpenMailbox}
          style={{
            left: SCENE_PROPS.mailbox.x,
            top: SCENE_PROPS.mailbox.y,
            width: SCENE_PROPS.mailbox.width,
            height: SCENE_PROPS.mailbox.height,
            pointerEvents: 'auto',
          }}
        >
          {hasUnreadDiary && (
            <span
              style={{
                position: 'absolute',
                top: -4,
                right: 4,
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: '#F28C66',
                border: '2px solid #FAF3E3',
                boxShadow: '0 2px 6px rgba(74,53,40,0.35)',
                animation: 'gentlePulse 2.2s ease-in-out infinite',
              }}
            />
          )}
        </button>

        {/* 5. Shared Refrigerator + Rescue Doodle Note + Sticky Notes + Stamps */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Shared Refrigerator"
          onClick={onOpenFridge}
          style={{
            left: SCENE_PROPS.fridge.hotspot.x,
            top: SCENE_PROPS.fridge.hotspot.y,
            width: SCENE_PROPS.fridge.hotspot.width,
            height: SCENE_PROPS.fridge.hotspot.height,
            pointerEvents: 'auto',
          }}
        >
          {snapshot.care.rescueNote.active && (
            <img
              src={getAssetUrl('obj_fridge_rescue_note')}
              alt="Rescue note"
              style={{
                position: 'absolute',
                left: SCENE_PROPS.fridge.rescueNote.x - SCENE_PROPS.fridge.hotspot.x,
                top: SCENE_PROPS.fridge.rescueNote.y - SCENE_PROPS.fridge.hotspot.y,
                width: SCENE_PROPS.fridge.rescueNote.width,
                height: SCENE_PROPS.fridge.rescueNote.width,
                objectFit: 'contain',
              }}
            />
          )}
          {fridgeTextNotes.map((n, i) => {
            const pos = SCENE_PROPS.fridge.stickyNotes[i % SCENE_PROPS.fridge.stickyNotes.length];
            return (
              <span
                key={n.id}
                style={{
                  position: 'absolute',
                  left: pos.x - SCENE_PROPS.fridge.hotspot.x,
                  top: pos.y - SCENE_PROPS.fridge.hotspot.y,
                  width: 30,
                  height: 28,
                  background: n.author === 'cn' ? '#FFF4C8' : '#FCE4D4',
                  border: '1px solid rgba(92,67,50,0.5)',
                  borderRadius: 3,
                  transform: `rotate(${pos.rotateDeg}deg)`,
                  boxShadow: '0 1px 3px rgba(74,53,40,0.18)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  gap: 3,
                  padding: '4px 5px',
                }}
              >
                <span style={{ height: 1.5, background: 'rgba(92,67,50,0.45)', borderRadius: 2 }} />
                <span style={{ height: 1.5, width: '75%', background: 'rgba(92,67,50,0.35)', borderRadius: 2 }} />
              </span>
            );
          })}
          {fridgeStamps.map((n, i) => {
            if (!n.stampId) return null;
            const pos = SCENE_PROPS.fridge.stamps[i % SCENE_PROPS.fridge.stamps.length];
            return (
              <img
                key={n.id}
                src={getAssetUrl(n.stampId)}
                alt={n.stampId}
                style={{
                  position: 'absolute',
                  left: pos.x - SCENE_PROPS.fridge.hotspot.x,
                  top: pos.y - SCENE_PROPS.fridge.hotspot.y,
                  width: pos.size,
                  height: pos.size,
                  objectFit: 'contain',
                }}
              />
            );
          })}
        </button>

        {/* 6. Kitchen Stovetop & Cutting Board */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Kitchen Stovetop"
          onClick={onOpenKitchen}
          style={{
            left: SCENE_PROPS.kitchenStove.x,
            top: SCENE_PROPS.kitchenStove.y,
            width: SCENE_PROPS.kitchenStove.width,
            height: SCENE_PROPS.kitchenStove.height,
            pointerEvents: 'auto',
          }}
        />

        {/* 7. Independent Slow Cooker / Relay Pot (NO duplicate pot when idle!) */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Relay Slow Cooker"
          onClick={onOpenRelay}
          style={{
            left: SCENE_PROPS.relayPot.hotspot.x,
            top: SCENE_PROPS.relayPot.hotspot.y,
            width: SCENE_PROPS.relayPot.hotspot.width,
            height: SCENE_PROPS.relayPot.hotspot.height,
            pointerEvents: 'auto',
          }}
        >
          {isRelayActive && (
            <img
              src={getAssetUrl('obj_pot_cooking')}
              alt="Cooking slow cooker"
              className={isRelayWarming ? 'pot-warming-anim' : 'pot-cooking-anim'}
              style={{
                position: 'absolute',
                left:
                  SCENE_PROPS.relayPot.activeOverlay.cx -
                  SCENE_PROPS.relayPot.hotspot.x -
                  SCENE_PROPS.relayPot.activeOverlay.width / 2,
                top:
                  SCENE_PROPS.relayPot.activeOverlay.bottom -
                  SCENE_PROPS.relayPot.hotspot.y -
                  SCENE_PROPS.relayPot.activeOverlay.width,
                width: SCENE_PROPS.relayPot.activeOverlay.width,
                height: SCENE_PROPS.relayPot.activeOverlay.width,
                objectFit: 'contain',
              }}
            />
          )}
          {isRelayWarming && relayJob?.startedBy !== seat && (
            <span
              style={{
                position: 'absolute',
                top: -8,
                right: 2,
                background: '#FFE4A8',
                color: '#4A3528',
                border: '1.2px solid #5C4332',
                borderRadius: 999,
                padding: '1px 6px',
                fontSize: 9.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                animation: 'gentlePulse 2s ease-in-out infinite',
              }}
            >
              {locale === 'es-CL' ? '¡Destapar!' : '可揭盖'}
            </span>
          )}
        </button>

        {/* 8. Kitchen Windowsill Herbs (healthy / harvestable / thirsty) */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Windowsill Herbs"
          onClick={onClickHerbs}
          style={{
            left: SCENE_PROPS.herbs.hotspot.x,
            top: SCENE_PROPS.herbs.hotspot.y,
            width: SCENE_PROPS.herbs.hotspot.width,
            height: SCENE_PROPS.herbs.hotspot.height,
            pointerEvents: 'auto',
          }}
        >
          <img
            src={getAssetUrl(herbAsset)}
            alt="Kitchen herbs"
            style={{
              position: 'absolute',
              left: SCENE_PROPS.herbs.cx - SCENE_PROPS.herbs.hotspot.x - SCENE_PROPS.herbs.width / 2,
              top: SCENE_PROPS.herbs.bottom - SCENE_PROPS.herbs.hotspot.y - SCENE_PROPS.herbs.width,
              width: SCENE_PROPS.herbs.width,
              height: SCENE_PROPS.herbs.width,
              objectFit: 'contain',
            }}
          />
          {snapshot.care.herbStatus === 'harvestable' && (
            <span
              style={{
                position: 'absolute',
                top: 2,
                right: 4,
                width: 11,
                height: 11,
                borderRadius: '50%',
                background: '#8CB85E',
                border: '1.5px solid #FAF3E3',
                animation: 'gentlePulse 2.4s ease-in-out infinite',
              }}
            />
          )}
          {snapshot.care.herbStatus === 'thirsty' && (
            <span
              style={{
                position: 'absolute',
                top: 0,
                right: 2,
                background: '#DCEEFF',
                color: '#2A4E6E',
                border: '1px solid #5C4332',
                borderRadius: 999,
                padding: '0 5px',
                fontSize: 9,
                fontWeight: 700,
              }}
            >
              {locale === 'es-CL' ? 'Regar' : '浇水'}
            </span>
          )}
        </button>

        {/* 9. Dining Table Cloche & Attracting Dish */}
        <button
          type="button"
          className="scene-hotspot"
          aria-label="Dining Table Meal Cloche"
          onClick={onOpenCloche}
          style={{
            left: SCENE_PROPS.diningTable.hotspot.x,
            top: SCENE_PROPS.diningTable.hotspot.y,
            width: SCENE_PROPS.diningTable.hotspot.width,
            height: SCENE_PROPS.diningTable.hotspot.height,
            pointerEvents: 'auto',
            zIndex: 18,
          }}
        >
          {snapshot.attractingDish && !showCloche && (
            <img
              src={getAssetUrl(RECIPES[snapshot.attractingDish.recipeId].dishAssetId)}
              alt="Attracting dish"
              style={{
                position: 'absolute',
                left:
                  SCENE_PROPS.diningTable.attractingDish.cx -
                  SCENE_PROPS.diningTable.hotspot.x -
                  SCENE_PROPS.diningTable.attractingDish.width / 2,
                top:
                  SCENE_PROPS.diningTable.attractingDish.bottom -
                  SCENE_PROPS.diningTable.hotspot.y -
                  SCENE_PROPS.diningTable.attractingDish.width,
                width: SCENE_PROPS.diningTable.attractingDish.width,
                height: SCENE_PROPS.diningTable.attractingDish.width,
                objectFit: 'contain',
              }}
            />
          )}
          {showCloche && (
            <>
              <img
                data-prop="meal-cloche"
                src={getAssetUrl('obj_meal_cloche')}
                alt="Glass meal cloche"
                style={{
                  position: 'absolute',
                  left:
                    SCENE_PROPS.diningTable.cloche.cx -
                    SCENE_PROPS.diningTable.hotspot.x -
                    SCENE_PROPS.diningTable.cloche.width / 2,
                  top:
                    SCENE_PROPS.diningTable.cloche.bottom -
                    SCENE_PROPS.diningTable.hotspot.y -
                    SCENE_PROPS.diningTable.cloche.width,
                  width: SCENE_PROPS.diningTable.cloche.width,
                  height: SCENE_PROPS.diningTable.cloche.width,
                  objectFit: 'contain',
                  filter: incomingMeal
                    ? 'drop-shadow(0 0 10px rgba(255, 224, 155, 0.7))'
                    : 'drop-shadow(0 2px 4px rgba(74, 53, 40, 0.25))',
                }}
              />
              {incomingMeal && (
                <span
                  style={{
                    position: 'absolute',
                    top: -28,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    background: '#FFF2D6',
                    color: '#4A3528',
                    border: '1.2px solid #5C4332',
                    borderRadius: 999,
                    padding: '1px 7px',
                    fontSize: 9.5,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    animation: 'gentlePulse 2.1s ease-in-out infinite',
                  }}
                >
                  {locale === 'es-CL' ? '¡Te dejaron comida!' : 'TA 给你留饭啦'}
                </span>
              )}
            </>
          )}
        </button>

        {/* 10. Entryway Morning Baskets (CN & CL) */}
        {cnBaskets.length > 0 && (
          <button
            type="button"
            className="scene-hotspot"
            aria-label="China Morning Basket"
            onClick={onOpenBaskets}
            style={{
              left: SCENE_PROPS.baskets.cn.cx - SCENE_PROPS.baskets.cn.width / 2,
              top: SCENE_PROPS.baskets.cn.bottom - SCENE_PROPS.baskets.cn.width,
              width: SCENE_PROPS.baskets.cn.width,
              height: SCENE_PROPS.baskets.cn.width,
              pointerEvents: 'auto',
              zIndex: 25,
            }}
          >
            <img
              src={getAssetUrl('obj_basket_china')}
              alt="China morning basket"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
            {cnBaskets.length > 1 && (
              <span
                style={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  background: '#4A3528',
                  color: '#FAF3E3',
                  borderRadius: 999,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '0 5px',
                }}
              >
                ×{cnBaskets.length}
              </span>
            )}
          </button>
        )}

        {clBaskets.length > 0 && (
          <button
            type="button"
            className="scene-hotspot"
            aria-label="Chile Morning Basket"
            onClick={onOpenBaskets}
            style={{
              left: SCENE_PROPS.baskets.cl.cx - SCENE_PROPS.baskets.cl.width / 2,
              top: SCENE_PROPS.baskets.cl.bottom - SCENE_PROPS.baskets.cl.width,
              width: SCENE_PROPS.baskets.cl.width,
              height: SCENE_PROPS.baskets.cl.width,
              pointerEvents: 'auto',
              zIndex: 26,
            }}
          >
            <img
              src={getAssetUrl('obj_basket_chile')}
              alt="Chile morning basket"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
            {clBaskets.length > 1 && (
              <span
                style={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  background: '#4A3528',
                  color: '#FAF3E3',
                  borderRadius: 999,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '0 5px',
                }}
              >
                ×{clBaskets.length}
              </span>
            )}
          </button>
        )}

        {/* 11. 48h+ Sofa Paw Note */}
        {snapshot.care.pawNoteActive && (
          <button
            type="button"
            className="scene-hotspot"
            aria-label="Paw Note on Sofa"
            onClick={onOpenPawNote}
            style={{
              left: SCENE_PROPS.sofaPawNote.cx - SCENE_PROPS.sofaPawNote.width / 2,
              top: SCENE_PROPS.sofaPawNote.bottom - SCENE_PROPS.sofaPawNote.width,
              width: SCENE_PROPS.sofaPawNote.width,
              height: SCENE_PROPS.sofaPawNote.width,
              pointerEvents: 'auto',
              zIndex: 20,
            }}
          >
            <img
              src={getAssetUrl('obj_paw_note')}
              alt="Paw note"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </button>
        )}

        {/* 12. 24h+ Floor Dust Bunnies */}
        {snapshot.care.dustBunnies.map((dust) => (
          <button
            key={dust.id}
            type="button"
            className="scene-hotspot"
            aria-label="Sweep Dust Bunny"
            onClick={() => onCleanDust(dust.id)}
            style={{
              left: dust.x - 26,
              top: dust.y - 42,
              width: 52,
              height: 52,
              pointerEvents: 'auto',
              zIndex: Math.round(dust.y),
            }}
          >
            <img
              src={getAssetUrl('obj_dust_bunny')}
              alt="Dust bunny"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </button>
        ))}
      </div>
    );
  }
);

import React from 'react';
import { getAssetUrl, getLayerAssetUrl } from '@/data/assets';
import { PLAYERS, SPACES } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import {
  FESTIVE_SCENE_LAYOUT,
  SCENE_PROPS,
  getPlacedGoodLayout,
} from '@/data/sceneLayout';
import {
  CORKBOARD_PINNABLE_INNER_RECT_NORM,
  getV22AssetUrl,
  getWinterTreeAssetId,
  type V22AssetId,
  type V22WinterTreeStage,
} from '@/data/v22/assets';
import { PLACEABLE_GOODS } from '@/data/v22/goods';
import { SERIES_1_BY_ID } from '@/data/v2Series';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { computePetCanvasPx, getPetPoseAnchor } from '@/game/pets/petRig';
import { PetRig } from '@/components/pets/PetRig';
import {
  getStockingUnreadCount,
  getVisibleSecretGifts,
  isSeasonStarted,
} from '@/game/v22/christmasEngine';
import { MealClocheVisual } from '@/components/kitchen/MealClocheVisual';
import { pickText, t } from '@/i18n';
import '@/styles/v22Goods.css';
import type {
  Locale,
  PlaceableGoodId,
  PlayerId,
  RoomSlotId,
  RoomSnapshot,
} from '@/types/game';
import type { WorldTimeSnapshot } from '@/services/time/gameClock';

interface ScenePropsLayerProps {
  snapshot: RoomSnapshot;
  worldTime: WorldTimeSnapshot;
  seat: PlayerId;
  locale: Locale;
  mailboxPopping: boolean;
  hasUnreadDiary: boolean;
  showGuidePlaques: boolean;
  entryPackCount: number;
  mailboxPackCount: number;
  onOpenPacks: () => void;
  onOpenBaskets: () => void;
  onOpenFridge: () => void;
  onOpenKitchen: () => void;
  onOpenRelay: () => void;
  onOpenCloche: (recipient: PlayerId) => void;
  onOpenTimeline?: () => void;
  hasPartnerReply?: boolean;
  onOpenGoods?: () => void;
  onInteractGood?: (goodId: PlaceableGoodId) => void;
  onOpenChristmas?: (tab?: 'tree' | 'gifts' | 'stockings' | 'kitchen' | 'album' | 'eggs') => void;
  onOpenCatchGame?: () => void;
  onOpenVisitor?: () => void;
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
    showGuidePlaques,
    entryPackCount,
    mailboxPackCount,
    onOpenPacks,
    onOpenBaskets,
    onOpenFridge,
    onOpenKitchen,
    onOpenRelay,
    onOpenCloche,
    onOpenTimeline,
    hasPartnerReply = false,
    onOpenGoods,
    onInteractGood,
    onOpenChristmas,
    onOpenCatchGame,
    onOpenVisitor,
    onOpenMailbox,
    onOpenHooks,
    onOpenCabinet,
    onOpenPawNote,
    onClickHerbs,
    onCleanDust,
    onClickFutureSpace,
  }) => {
    const cnBaskets = getUnclaimedBaskets(snapshot, 'cn');
    const clBaskets = getUnclaimedBaskets(snapshot, 'cl');
    // The two entryway baskets sit only 46 scene-units apart; lift the second label
    // when both are present so their long Spanish bubbles never overlap.
    const clBasketBubbleTop = cnBaskets.length > 0 ? -46 : -18;

    // Reverse-season hooks: automatically swap sides when CN/CL seasons invert!
    const cnIsCold = worldTime.cn.season === 'winter' || worldTime.cn.season === 'autumn';
    const leftHookAsset = cnIsCold ? 'obj_hook_winter' : 'obj_hook_summer';
    const rightHookAsset = cnIsCold ? 'obj_hook_summer' : 'obj_hook_winter';

    // Meal cloche: prioritize showing incoming meal for current seat, else outgoing meal waiting for partner
    const mealSlots: PlayerId[] = (['cn', 'cl'] as PlayerId[]).filter(
      (recipient) => snapshot.leftMeals[recipient] !== null
    );
    const showCloche = mealSlots.length > 0;
    const showClocheSplit = mealSlots.length === 2;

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

    // Subtle night ambient tint so placed V2.2 home goods & festive decor sit inside the room.
    const nightBlend = Math.max(0, Math.min(1, worldTime.roomNightBlend));
    const roomPropFilter =
      nightBlend > 0.05
        ? `brightness(${(1 - nightBlend * 0.24).toFixed(3)}) saturate(${(1 - nightBlend * 0.1).toFixed(3)}) drop-shadow(0 1px 2px rgba(18, 22, 36, 0.36))`
        : 'drop-shadow(0 1px 2px rgba(74, 53, 40, 0.24))';
    const litPropFilter =
      nightBlend > 0.05
        ? `brightness(${(1 - nightBlend * 0.06).toFixed(3)}) drop-shadow(0 0 8px rgba(255, 222, 146, 0.45))`
        : 'drop-shadow(0 1px 2px rgba(74, 53, 40, 0.2))';

    // Placed V2.2 goods across the 8 fixed room slots.
    const placedSlots = Object.entries(snapshot.goods?.slots ?? {})
      .filter((entry): entry is [RoomSlotId, NonNullable<(typeof entry)[1]> & { goodId: PlaceableGoodId }] =>
        Boolean(entry[1]?.goodId)
      );

    // V2.2 festive Christmas layer: only shown after season starts AND viewer has visuals enabled.
    const showFestive =
      Boolean(snapshot.christmas) &&
      isSeasonStarted(snapshot) &&
      snapshot.christmas.visualEnabled?.[seat] !== false;
    const cnSockUnread = snapshot.christmas ? getStockingUnreadCount(snapshot, 'cn') : 0;
    const clSockUnread = snapshot.christmas ? getStockingUnreadCount(snapshot, 'cl') : 0;
    const treeStage = (snapshot.christmas?.tree.stage ?? 1) as V22WinterTreeStage;
    const visibleGifts = getVisibleSecretGifts(snapshot)
      .filter((g) => g.isUnopened || g.placedAt !== null)
      .slice(0, FESTIVE_SCENE_LAYOUT.giftsUnderTree.length);
    const hasPendingCatchChallenge = Boolean(
      snapshot.catchGame?.challenges?.some((c) => c.targetSeat === seat && c.response === null)
    );

    // V2.2.1 active doorway visitor (never mixed into adopted pet rotation!).
    const activeVisitor = (() => {
      const v = snapshot.petPacing?.activeVisitor ?? null;
      if (!v) return null;
      if (snapshot.pets[v.petId]?.unlockedAt !== null) return null;
      return v;
    })();

    const resolveGoodAssetId = (goodId: PlaceableGoodId): V22AssetId => {
      switch (goodId) {
        case 'home_moon_lamp':
          return snapshot.goods.moonLamp.isOn ? 'home_moon_lamp_on' : 'home_moon_lamp';
        case 'home_mug_pair': {
          const ownDrink = snapshot.goods.mugPair[seat];
          const otherDrink = snapshot.goods.mugPair[seat === 'cn' ? 'cl' : 'cn'];
          const shown = ownDrink ?? otherDrink;
          if (!shown) return 'home_mug_pair';
          return shown.visualState === 'cold' ? 'home_mug_pair_cold' : 'home_mug_pair_hot';
        }
        case 'home_andes_globe': {
          const shakenAt = snapshot.goods.snowGlobe.lastShakenAt;
          const isSnowing = shakenAt !== null && worldTime.epochMs - shakenAt < 60_000;
          return isSnowing ? 'home_andes_globe_snow' : 'home_andes_globe';
        }
        case 'home_cookie_jar':
          return snapshot.goods.cookieJar.count > 0 ? 'home_cookie_jar' : 'home_cookie_jar_empty';
        case 'home_handheld':
          return hasPendingCatchChallenge || snapshot.christmas?.cartridgeUnlocked
            ? 'home_handheld_on'
            : 'home_handheld';
        default:
          return PLACEABLE_GOODS[goodId].roomAssetId as V22AssetId;
      }
    };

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
          const slots = SCENE_PROPS.displayCabinet.cabinetSlots;
          const slot = slots[col.shelfSlot % slots.length];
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
          {mailboxPackCount > 0 && (
            <span className="scene-task-bubble" style={{ top: -20, left: '50%', transform: 'translateX(-50%)' }}>
              {t(locale, 'scene.bubble.unopenedPack')}
            </span>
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
            <>
              {/* V2.1: the painted background pot is the ONLY pot body. Only clean steam and sparkle overlays are added. */}
              <img
                data-prop="relay-steam"
                src={getLayerAssetUrl('obj_pot_steam')}
                alt=""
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
                  opacity: isRelayWarming ? 0.78 : 0.95,
                }}
              />
              <img
                data-prop="relay-sparkles"
                src={getLayerAssetUrl('obj_pot_sparkles')}
                alt=""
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
                  opacity: isRelayWarming ? 0.62 : 0.95,
                }}
              />
            </>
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
            <>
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
              <span className="scene-task-bubble" style={{ top: -18, left: '50%', transform: 'translateX(-50%)' }}>
                {t(locale, 'scene.bubble.herbs')}
              </span>
            </>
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

        {/* 9. Dining Table: up to two independent layered meal cloches */}
        {snapshot.attractingDish && !showCloche && (
          <img
            src={getAssetUrl(RECIPES[snapshot.attractingDish.recipeId].dishAssetId)}
            alt=""
            aria-hidden="true"
            style={{
              position: 'absolute',
              left:
                SCENE_PROPS.diningTable.attractingDish.cx -
                SCENE_PROPS.diningTable.attractingDish.width / 2,
              top:
                SCENE_PROPS.diningTable.attractingDish.bottom -
                SCENE_PROPS.diningTable.attractingDish.width,
              width: SCENE_PROPS.diningTable.attractingDish.width,
              height: SCENE_PROPS.diningTable.attractingDish.width,
              objectFit: 'contain',
              pointerEvents: 'none',
            }}
          />
        )}
        {mealSlots.map((recipient) => {
          const meal = snapshot.leftMeals[recipient]!;
          const slot = showClocheSplit
            ? SCENE_PROPS.diningTable.clocheSlots[recipient]
            : SCENE_PROPS.diningTable.cloche;
          const isIncoming = recipient === seat;
          return (
            <button
              key={recipient}
              type="button"
              className="scene-hotspot meal-cloche-hotspot"
              data-cloche-slot={recipient}
              data-meal-direction={isIncoming ? 'incoming' : 'outgoing'}
              aria-label={t(locale, 'scene.meal.forSeat', {
                actor: pickText(PLAYERS[recipient].shortLabel, locale),
              })}
              onClick={() => onOpenCloche(recipient)}
              style={{
                left: slot.cx - slot.width / 2,
                top: slot.bottom - slot.width,
                width: slot.width,
                height: slot.width,
                pointerEvents: 'auto',
                // The incoming prompt bubble must sit above the optional guide plaques.
                zIndex: isIncoming ? 31 : 20,
              }}
            >
              <MealClocheVisual recipeId={meal.recipeId} glowing={isIncoming} />
              {isIncoming && (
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
                    animation: 'clocheBubblePulse 2.1s ease-in-out infinite',
                  }}
                >
                  {locale === 'es-CL' ? '¡Te dejaron comida!' : 'TA 给你留饭啦'}
                </span>
              )}
            </button>
          );
        })}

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
            <span className="scene-task-bubble" style={{ top: -18, left: '50%', transform: 'translateX(-50%)' }}>
              {t(locale, 'scene.bubble.basket')}
            </span>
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
            <span className="scene-task-bubble" style={{ top: clBasketBubbleTop, left: '50%', transform: 'translateX(-50%)' }}>
              {t(locale, 'scene.bubble.basket')}
            </span>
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

        {/* 11b. Entryway gift parcel(s) from partner packs (never covers the dining cloche) */}
        {entryPackCount > 0 && (
          <button
            type="button"
            className="scene-hotspot"
            aria-label={t(locale, 'scene.bubble.unopenedPack')}
            onClick={onOpenPacks}
            style={{
              left: SCENE_PROPS.entrywayParcelGift.hotspot.x,
              top: SCENE_PROPS.entrywayParcelGift.hotspot.y,
              width: SCENE_PROPS.entrywayParcelGift.hotspot.width,
              height: SCENE_PROPS.entrywayParcelGift.hotspot.height,
              pointerEvents: 'auto',
              zIndex: 24,
            }}
          >
            <img
              src={getAssetUrl('obj_parcel_gift')}
              alt="Gift pack"
              style={{
                position: 'absolute',
                left:
                  SCENE_PROPS.entrywayParcelGift.cx -
                  SCENE_PROPS.entrywayParcelGift.hotspot.x -
                  SCENE_PROPS.entrywayParcelGift.width / 2,
                top:
                  SCENE_PROPS.entrywayParcelGift.bottom -
                  SCENE_PROPS.entrywayParcelGift.hotspot.y -
                  SCENE_PROPS.entrywayParcelGift.width,
                width: SCENE_PROPS.entrywayParcelGift.width,
                height: SCENE_PROPS.entrywayParcelGift.width,
                objectFit: 'contain',
              }}
            />
            <span className="scene-task-bubble" style={{ top: -21, left: '50%', transform: 'translateX(-50%)' }}>
              {t(locale, 'scene.bubble.pack')}
            </span>
            {entryPackCount > 1 && (
              <span className="scene-count-badge">×{entryPackCount}</span>
            )}
          </button>
        )}

        {onOpenTimeline && (
          <button
            type="button"
            className={`scene-hotspot clock-trail-entry ${hasPartnerReply ? 'has-reply' : ''}`}
            data-clock-timeline-entry="true"
            aria-label={t(locale, 'scene.timelineEntry')}
            title={t(locale, 'scene.timelineEntry')}
            onClick={onOpenTimeline}
            style={{
              left: SCENE_PROPS.timelineEntry.x,
              top: SCENE_PROPS.timelineEntry.y,
              width: SCENE_PROPS.timelineEntry.width,
              height: SCENE_PROPS.timelineEntry.height,
              pointerEvents: 'auto',
              zIndex: 27,
            }}
          >
            <span className="clock-trail-glow" aria-hidden="true" />
            <span className="clock-trail-text">{t(locale, 'scene.timelineEntry')}</span>
            {hasPartnerReply && <span className="clock-trail-reply" aria-hidden="true" />}
          </button>
        )}

        {showGuidePlaques && (
          <div className="scene-layer guide-plaque-layer" aria-hidden="true">
            {[
              { key: 'clocks', x: 995, y: 292 },
              { key: 'hooks', x: 730, y: 318 },
              { key: 'mailbox', x: 688, y: 430 },
              { key: 'baskets', x: 666, y: 576 },
              { key: 'fridge', x: 860, y: 320 },
              { key: 'kitchen', x: 985, y: 420 },
              { key: 'relay', x: 1148, y: 400 },
              { key: 'herbs', x: 1148, y: 342 },
              { key: 'table', x: 930, y: 465 },
            ]
              .filter((mark) => {
                // Avoid stacking a wooden plaque under a live task bubble.
                if (mark.key === 'baskets' && (cnBaskets.length > 0 || clBaskets.length > 0)) return false;
                if (mark.key === 'mailbox' && (mailboxPackCount > 0 || hasUnreadDiary)) return false;
                if (mark.key === 'table' && showCloche) return false;
                if (mark.key === 'relay' && isRelayActive) return false;
                if (mark.key === 'herbs' && snapshot.care.herbStatus === 'harvestable') return false;
                return true;
              })
              .map((mark) => (
              <span key={mark.key} className="guide-plaque" style={{ left: mark.x, top: mark.y }}>
                {t(locale, `guide.label.${mark.key}` as
                  | 'guide.label.clocks'
                  | 'guide.label.hooks'
                  | 'guide.label.mailbox'
                  | 'guide.label.baskets'
                  | 'guide.label.fridge'
                  | 'guide.label.kitchen'
                  | 'guide.label.relay'
                  | 'guide.label.herbs'
                  | 'guide.label.table')}
              </span>
            ))}
          </div>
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

        {/* 13. V2.2 Placed Home Goods & Expanded Decor (non-occluding, pointer-events: none images) */}
        {placedSlots.map(([slotId, slot]) => {
          const goodId = slot.goodId;
          const def = PLACEABLE_GOODS[goodId];
          if (!def) return null;
          const box = getPlacedGoodLayout(slotId, goodId);
          const assetId = resolveGoodAssetId(goodId);
          const hs = box.hotspot ?? {
            x: box.left,
            y: box.top,
            width: box.width,
            height: box.height,
          };
          const isLitLamp = goodId === 'home_moon_lamp' && snapshot.goods.moonLamp.isOn;
          const isLitLights =
            goodId === 'card_s1_decor_fairy_lights' && snapshot.goods.decor.fairyLightsOn;
          const isVinylSpinning =
            goodId === 'card_s1_decor_vinyl' && snapshot.goods.decor.vinylPlaying;
          const isCorkboard = goodId === 'card_s1_decor_corkboard';
          const pinnedCards = isCorkboard
            ? (snapshot.goods.decor.corkboardPinnedCardIds ?? [])
                .filter((cid) => Boolean(SERIES_1_BY_ID[cid]))
                .slice(0, 6)
            : [];
          const hasMoonUnread =
            goodId === 'home_moon_lamp' &&
            Boolean(snapshot.goods.moonLamp.note) &&
            snapshot.goods.moonLamp.noteAuthor !== seat &&
            !snapshot.goods.moonLamp.reply;
          const hasDrinkForMe =
            goodId === 'home_mug_pair' &&
            Boolean(snapshot.goods.mugPair[seat] && snapshot.goods.mugPair[seat]?.claimedAt === null);
          const cookieCount =
            goodId === 'home_cookie_jar' ? snapshot.goods.cookieJar.count : 0;

          const handleGoodClick = () => {
            if (goodId === 'home_handheld' && !onInteractGood && onOpenCatchGame) {
              onOpenCatchGame();
              return;
            }
            if (onInteractGood) {
              onInteractGood(goodId);
            } else {
              onOpenGoods?.();
            }
          };

          return (
            <React.Fragment key={`${slotId}:${goodId}`}>
              {/* Warm lamp halo when moon lamp is turned on */}
              {isLitLamp && (
                <div
                  className="v22-moon-halo"
                  aria-hidden="true"
                  style={{
                    left: box.left + box.width / 2 - 68,
                    top: box.top + box.height / 2 - 68,
                    width: 136,
                    height: 136,
                    opacity: 0.45 + nightBlend * 0.45,
                    zIndex: (box.zIndex ?? 16) - 1,
                  }}
                />
              )}

              {/* Warm fairy light shimmer */}
              {isLitLights && (
                <div
                  className="v22-lights-glow"
                  aria-hidden="true"
                  style={{
                    left: box.left + 12,
                    top: box.top + 18,
                    width: box.width - 24,
                    height: 76,
                    opacity: 0.36 + nightBlend * 0.56,
                    zIndex: (box.zIndex ?? 12) - 1,
                  }}
                />
              )}

              {/* Pure decor image (pointer-events: none) */}
              <img
                src={getV22AssetUrl(assetId)}
                alt={pickText(def.name, locale)}
                draggable={false}
                data-v22-good={goodId}
                data-v22-slot={slotId}
                className={`v22-scene-prop-img ${isVinylSpinning ? 'v22-vinyl-spin' : ''}`}
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                  filter: isLitLamp || isLitLights ? litPropFilter : roomPropFilter,
                  opacity:
                    goodId === 'card_s1_decor_fairy_lights' && !isLitLights
                      ? 0.72
                      : 1,
                  zIndex: box.zIndex ?? 14,
                }}
              />

              {/* Pinned postcard thumbnails inside corkboard inner safe rect */}
              {isCorkboard && pinnedCards.length > 0 && (
                <div
                  className="v22-corkboard-pins"
                  aria-hidden="true"
                  style={{
                    left: box.left + box.width * CORKBOARD_PINNABLE_INNER_RECT_NORM.x,
                    top: box.top + box.height * CORKBOARD_PINNABLE_INNER_RECT_NORM.y,
                    width: box.width * CORKBOARD_PINNABLE_INNER_RECT_NORM.w,
                    height: box.height * CORKBOARD_PINNABLE_INNER_RECT_NORM.h,
                    zIndex: (box.zIndex ?? 11) + 1,
                  }}
                >
                  {pinnedCards.map((cid) => (
                    <img
                      key={cid}
                      src={getAssetUrl(SERIES_1_BY_ID[cid].assetId)}
                      alt=""
                      className="v22-corkboard-thumb"
                      draggable={false}
                    />
                  ))}
                </div>
              )}

              {/* Separate non-overlapping interactive hotspot */}
              <button
                type="button"
                className="scene-hotspot v22-good-hotspot"
                data-v22-hotspot={goodId}
                aria-label={pickText(def.name, locale)}
                title={pickText(def.name, locale)}
                onClick={handleGoodClick}
                style={{
                  left: hs.x,
                  top: hs.y,
                  width: hs.width,
                  height: hs.height,
                  pointerEvents: 'auto',
                  zIndex: (box.zIndex ?? 14) + 2,
                }}
              >
                {hasMoonUnread && <span className="v22-mini-dot warm">☽</span>}
                {hasDrinkForMe && <span className="v22-mini-dot">☕</span>}
                {cookieCount > 0 && <span className="v22-mini-dot warm">{cookieCount}</span>}
                {goodId === 'home_handheld' && hasPendingCatchChallenge && (
                  <span className="v22-mini-dot">!</span>
                )}
              </button>
            </React.Fragment>
          );
        })}

        {/* 14. V2.2 Christmas Festive Scene Decor (only after season starts & viewer enabled) */}
        {showFestive && (
          <>
            {/* Pure decor garland above the big living window */}
            <img
              src={getV22AssetUrl('winter_garland')}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v22-fest="winter_garland"
              className="v22-scene-prop-img"
              style={{
                left: FESTIVE_SCENE_LAYOUT.garland.left,
                top: FESTIVE_SCENE_LAYOUT.garland.top,
                width: FESTIVE_SCENE_LAYOUT.garland.width,
                height: FESTIVE_SCENE_LAYOUT.garland.height,
                filter: roomPropFilter,
                zIndex: FESTIVE_SCENE_LAYOUT.garland.zIndex,
              }}
            />

            {/* Wreath above reverse-season hook rail */}
            <img
              src={getV22AssetUrl('winter_wreath')}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v22-fest="winter_wreath"
              className="v22-scene-prop-img"
              style={{
                left: FESTIVE_SCENE_LAYOUT.wreath.left,
                top: FESTIVE_SCENE_LAYOUT.wreath.top,
                width: FESTIVE_SCENE_LAYOUT.wreath.width,
                height: FESTIVE_SCENE_LAYOUT.wreath.height,
                filter: roomPropFilter,
                zIndex: FESTIVE_SCENE_LAYOUT.wreath.zIndex,
              }}
            />
            <button
              type="button"
              className="scene-hotspot v22-fest-hotspot"
              data-v22-hotspot="winter_wreath"
              aria-label={pickText({ 'zh-CN': '圣诞活动', 'es-CL': 'Evento de Navidad' }, locale)}
              onClick={() => onOpenChristmas?.('tree')}
              style={{
                left: FESTIVE_SCENE_LAYOUT.wreath.hotspot.x,
                top: FESTIVE_SCENE_LAYOUT.wreath.hotspot.y,
                width: FESTIVE_SCENE_LAYOUT.wreath.hotspot.width,
                height: FESTIVE_SCENE_LAYOUT.wreath.hotspot.height,
                pointerEvents: 'auto',
                zIndex: FESTIVE_SCENE_LAYOUT.wreath.zIndex + 2,
              }}
            />

            {/* CN Stocking (left of wreath, clear of door & hooks) */}
            <img
              src={getV22AssetUrl(cnSockUnread > 0 ? 'sock_cn_full' : 'sock_cn_empty')}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v22-fest="sock_cn"
              className="v22-scene-prop-img"
              style={{
                left: FESTIVE_SCENE_LAYOUT.sockCn.left,
                top: FESTIVE_SCENE_LAYOUT.sockCn.top,
                width: FESTIVE_SCENE_LAYOUT.sockCn.width,
                height: FESTIVE_SCENE_LAYOUT.sockCn.height,
                filter: roomPropFilter,
                zIndex: FESTIVE_SCENE_LAYOUT.sockCn.zIndex,
              }}
            />
            <button
              type="button"
              className="scene-hotspot v22-fest-hotspot"
              data-v22-hotspot="sock_cn"
              aria-label={pickText({ 'zh-CN': '上海圣诞袜', 'es-CL': 'Bota de Shanghái' }, locale)}
              onClick={() => onOpenChristmas?.('stockings')}
              style={{
                left: FESTIVE_SCENE_LAYOUT.sockCn.hotspot.x,
                top: FESTIVE_SCENE_LAYOUT.sockCn.hotspot.y,
                width: FESTIVE_SCENE_LAYOUT.sockCn.hotspot.width,
                height: FESTIVE_SCENE_LAYOUT.sockCn.hotspot.height,
                pointerEvents: 'auto',
                zIndex: FESTIVE_SCENE_LAYOUT.sockCn.zIndex + 2,
              }}
            >
              {cnSockUnread > 0 && <span className="v22-mini-dot">{cnSockUnread}</span>}
            </button>

            {/* CL Stocking (right of wreath, clear of fridge & hooks) */}
            <img
              src={getV22AssetUrl(clSockUnread > 0 ? 'sock_cl_full' : 'sock_cl_empty')}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v22-fest="sock_cl"
              className="v22-scene-prop-img"
              style={{
                left: FESTIVE_SCENE_LAYOUT.sockCl.left,
                top: FESTIVE_SCENE_LAYOUT.sockCl.top,
                width: FESTIVE_SCENE_LAYOUT.sockCl.width,
                height: FESTIVE_SCENE_LAYOUT.sockCl.height,
                filter: roomPropFilter,
                zIndex: FESTIVE_SCENE_LAYOUT.sockCl.zIndex,
              }}
            />
            <button
              type="button"
              className="scene-hotspot v22-fest-hotspot"
              data-v22-hotspot="sock_cl"
              aria-label={pickText({ 'zh-CN': '圣地亚哥圣诞袜', 'es-CL': 'Bota de Santiago' }, locale)}
              onClick={() => onOpenChristmas?.('stockings')}
              style={{
                left: FESTIVE_SCENE_LAYOUT.sockCl.hotspot.x,
                top: FESTIVE_SCENE_LAYOUT.sockCl.hotspot.y,
                width: FESTIVE_SCENE_LAYOUT.sockCl.hotspot.width,
                height: FESTIVE_SCENE_LAYOUT.sockCl.hotspot.height,
                pointerEvents: 'auto',
                zIndex: FESTIVE_SCENE_LAYOUT.sockCl.zIndex + 2,
              }}
            >
              {clSockUnread > 0 && <span className="v22-mini-dot">{clSockUnread}</span>}
            </button>

            {/* Stage 5 tree warm halo */}
            {treeStage === 5 && (
              <div
                className="v22-tree-glow"
                aria-hidden="true"
                style={{
                  left: FESTIVE_SCENE_LAYOUT.tree.cssAnchorX - 88,
                  top: FESTIVE_SCENE_LAYOUT.tree.top - 12,
                  width: 176,
                  height: 192,
                  opacity: 0.45 + nightBlend * 0.45,
                  zIndex: FESTIVE_SCENE_LAYOUT.tree.zIndex - 1,
                }}
              />
            )}

            {/* Shared Christmas Tree on cabinet top (locked shared anchor [0.5, 0.957]) */}
            <img
              src={getV22AssetUrl(getWinterTreeAssetId(treeStage))}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v22-fest="winter_tree"
              data-tree-stage={treeStage}
              className="v22-scene-prop-img"
              style={{
                left: FESTIVE_SCENE_LAYOUT.tree.left,
                top: FESTIVE_SCENE_LAYOUT.tree.top,
                width: FESTIVE_SCENE_LAYOUT.tree.width,
                height: FESTIVE_SCENE_LAYOUT.tree.height,
                transformOrigin: `${FESTIVE_SCENE_LAYOUT.tree.anchor[0] * 100}% ${
                  FESTIVE_SCENE_LAYOUT.tree.anchor[1] * 100
                }%`,
                filter: treeStage === 5 ? litPropFilter : roomPropFilter,
                zIndex: FESTIVE_SCENE_LAYOUT.tree.zIndex,
              }}
            />
            <button
              type="button"
              className="scene-hotspot v22-fest-hotspot"
              data-v22-hotspot="winter_tree"
              aria-label={pickText({ 'zh-CN': '共同圣诞树', 'es-CL': 'Árbol compartido' }, locale)}
              onClick={() => onOpenChristmas?.('tree')}
              style={{
                left: FESTIVE_SCENE_LAYOUT.tree.hotspot.x,
                top: FESTIVE_SCENE_LAYOUT.tree.hotspot.y,
                width: FESTIVE_SCENE_LAYOUT.tree.hotspot.width,
                height: FESTIVE_SCENE_LAYOUT.tree.hotspot.height,
                pointerEvents: 'auto',
                zIndex: FESTIVE_SCENE_LAYOUT.tree.zIndex + 2,
              }}
            />

            {/* Secret wrapped gift boxes under tree (zero leak: only wrap box art rendered) */}
            {visibleGifts.map((gift, idx) => {
              const spot = FESTIVE_SCENE_LAYOUT.giftsUnderTree[idx];
              const isUnopenedForMe = gift.isUnopened && gift.recipient === seat;
              return (
                <React.Fragment key={gift.id}>
                  <img
                    src={getV22AssetUrl(gift.wrapId as V22AssetId)}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="v22-gift-under-tree"
                    style={{
                      left: spot.left,
                      top: spot.top,
                      width: spot.width,
                      height: spot.height,
                      filter: roomPropFilter,
                      zIndex: FESTIVE_SCENE_LAYOUT.tree.zIndex + 3,
                    }}
                  />
                  <button
                    type="button"
                    className="scene-hotspot v22-fest-hotspot"
                    data-v22-hotspot={`gift_${gift.id}`}
                    aria-label={pickText(
                      { 'zh-CN': '树下秘密礼物', 'es-CL': 'Regalo bajo el árbol' },
                      locale
                    )}
                    onClick={() => onOpenChristmas?.('gifts')}
                    style={{
                      left: spot.left - 2,
                      top: spot.top - 2,
                      width: spot.width + 4,
                      height: spot.height + 4,
                      pointerEvents: 'auto',
                      zIndex: FESTIVE_SCENE_LAYOUT.tree.zIndex + 4,
                    }}
                  >
                    {isUnopenedForMe && <span className="v22-mini-dot">✦</span>}
                  </button>
                </React.Fragment>
              );
            })}
          </>
        )}
        {/* 15. V2.2.1 Entryway Visitor Trace / Visiting Pet (clear of baskets, mailbox, parcel, cloches) */}
        {activeVisitor && activeVisitor.stage === 'trace' && (
          <>
            <img
              src={getAssetUrl('obj_paw_note')}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-v221-visitor-stage="trace"
              className="v221-visitor-trace-img"
              style={{
                left: 568,
                top: 538,
                width: 28,
                height: 28,
                zIndex: 552,
              }}
            />
            <button
              type="button"
              className="scene-hotspot v221-visitor-hotspot"
              data-v221-hotspot="visitor"
              aria-label={pickText(
                { 'zh-CN': '玄关的新踪迹', 'es-CL': 'Una pista en la puerta' },
                locale
              )}
              title={pickText(
                { 'zh-CN': '门口好像有新朋友留下的踪迹', 'es-CL': 'Parece que pasó un amigo nuevo' },
                locale
              )}
              onClick={() => onOpenVisitor?.()}
              style={{
                left: 564,
                top: 532,
                width: 36,
                height: 40,
                pointerEvents: 'auto',
                zIndex: 554,
              }}
            />
          </>
        )}

        {activeVisitor &&
          (activeVisitor.stage === 'visiting' || activeVisitor.stage === 'ready_to_welcome') &&
          (() => {
            const vPose = activeVisitor.stage === 'ready_to_welcome' ? 'happy' : 'idle';
            const vScale = activeVisitor.stage === 'ready_to_welcome' ? 0.94 : 0.88;
            const vCanvasPx = computePetCanvasPx(activeVisitor.petId, vPose) * vScale;
            const vAnchor = getPetPoseAnchor(activeVisitor.petId, vPose);
            // Nudged left of morning baskets (cn basket left = 615) so real-mouse hitboxes never overlap.
            const vFootX = 562;
            const vFootY = 584;
            const vOffsetX = vCanvasPx * vAnchor.groundAnchor.norm.x;
            const vOffsetY = vCanvasPx * vAnchor.groundAnchor.norm.y;
            const scaleToScene = vCanvasPx / vAnchor.canvasSize.height;
            const visLeft = vAnchor.visibleBoundingBox.x * scaleToScene - vOffsetX;
            const visTop = vAnchor.visibleBoundingBox.y * scaleToScene - vOffsetY;
            const visWidth = vAnchor.visibleBoundingBox.width * scaleToScene;
            const visHeight = vAnchor.visibleBoundingBox.height * scaleToScene;
            const clampedRight = Math.min(visLeft + visWidth, 611 - vFootX);
            const hitWidth = Math.max(36, clampedRight - visLeft);
            const isReady = activeVisitor.stage === 'ready_to_welcome';
            const vLabel = isReady
              ? pickText({ 'zh-CN': '愿意留下啦', 'es-CL': 'Quiere quedarse' }, locale)
              : pickText({ 'zh-CN': '门口有访客', 'es-CL': 'Visita' }, locale);
            return (
              <div
                data-v221-visitor-stage={activeVisitor.stage}
                data-v221-visitor-pet={activeVisitor.petId}
                style={{
                  position: 'absolute',
                  left: vFootX,
                  top: vFootY,
                  zIndex: 568,
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: -24,
                    top: -6,
                    width: 48,
                    height: 12,
                    borderRadius: '50%',
                    background:
                      'radial-gradient(ellipse at center, rgba(64, 42, 26, 0.28) 0%, rgba(64, 42, 26, 0) 76%)',
                    pointerEvents: 'none',
                  }}
                />
                {/* Pure visitor sprite (pointer-events: none) so transparent padding never hits baskets */}
                <div
                  style={{
                    position: 'absolute',
                    left: -vOffsetX,
                    top: -vOffsetY,
                    width: vCanvasPx,
                    height: vCanvasPx,
                    pointerEvents: 'none',
                    filter: roomPropFilter,
                  }}
                >
                  <PetRig petId={activeVisitor.petId} pose={vPose} alt="" />
                </div>
                {/* Tight hitbox matching visible silhouette and clamped left of cn basket (x<615) */}
                <button
                  type="button"
                  className="scene-hotspot v221-visitor-hotspot"
                  data-v221-hotspot="visitor"
                  aria-label={vLabel}
                  onClick={() => onOpenVisitor?.()}
                  style={{
                    left: visLeft,
                    top: visTop,
                    width: hitWidth,
                    height: visHeight,
                    pointerEvents: 'auto',
                  }}
                />
                <button
                  type="button"
                  className={`v221-visitor-pill ${isReady ? 'is-ready' : ''}`}
                  onClick={() => onOpenVisitor?.()}
                >
                  {vLabel}
                </button>
              </div>
            );
          })()}
      </div>
    );
  }
);

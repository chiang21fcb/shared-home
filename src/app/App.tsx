import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PLAYERS, SPACES, getPartnerId } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { PETS } from '@/data/pets';
import { Floor1Scene, type CameraControlApi } from '@/scenes/floor1/Floor1Scene';
import { OnboardingGate } from '@/components/ui/OnboardingGate';
import { ClockAndSeasonsDrawer } from '@/components/room/ClockAndSeasonsDrawer';
import { BasketsDrawer } from '@/components/kitchen/BasketsDrawer';
import { FridgeDrawer } from '@/components/kitchen/FridgeDrawer';
import { KitchenDrawer } from '@/components/kitchen/KitchenDrawer';
import { ClocheDrawer } from '@/components/kitchen/ClocheDrawer';
import { MailboxDrawer } from '@/components/diary/MailboxDrawer';
import { CodexDrawer } from '@/components/collection/CodexDrawer';
import { PetDetailDrawer } from '@/components/pets/PetDetailDrawer';
import { SettingsDrawer } from '@/components/ui/SettingsDrawer';
import { PawNoteDrawer } from '@/components/ui/PawNoteDrawer';
import { PwaUpdateNotice } from '@/components/ui/PwaUpdateNotice';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { selectUnreadPartnerEvents } from '@/game/diary/diaryEngine';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { formatClockTime } from '@/services/time/gameClock';
import { useGameStore } from '@/stores/useGameStore';
import { pickText, t } from '@/i18n';
import type { IngredientId, PetId } from '@/types/game';

// Strictly stripped out of production builds via import.meta.env.DEV gate!
const DevTimezonePanel = import.meta.env.DEV
  ? React.lazy(() => import('@/devtools/DevTimezonePanel'))
  : null;

export const App: React.FC = () => {
  const store = useGameStore();
  const cameraApiRef = useRef<CameraControlApi | null>(null);
  const [lastFedEvent, setLastFedEvent] = useState<{ petId: PetId; ts: number } | null>(null);
  const [isOverviewMode, setIsOverviewMode] = useState(false);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    void store.init().then((fn) => {
      if (active) {
        cleanup = fn;
      } else {
        fn();
      }
    });
    return () => {
      active = false;
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const {
    initialized,
    seat,
    perspective,
    locale,
    snapshot,
    worldTime,
    presence,
    devForceBothOnline,
    devForcedPetIds,
    devForcedPetPose,
    activeDrawer,
    selectedPetId,
    codexInitialTab,
    pendingCookedRecipeId,
    mailboxPopping,
    toasts,
    isOffline,
  } = store;

  const bothOnline = presence.bothOnline || devForceBothOnline;

  const unreadDiaryCount = useMemo(() => {
    if (!snapshot || !seat) return 0;
    return selectUnreadPartnerEvents(snapshot, seat).length;
  }, [snapshot, seat]);

  const unclaimedBasketCount = useMemo(() => {
    if (!snapshot) return 0;
    return getUnclaimedBaskets(snapshot).length;
  }, [snapshot]);

  if (!initialized) {
    return (
      <div className="home-shell is-day" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: '#5C4332' }}>
          {store.repository.mode === 'supabase'
            ? t(locale, 'cloud.checking')
            : `${t(locale, 'app.name')} · …`}
        </div>
      </div>
    );
  }

  if (!seat || !snapshot) {
    return (
      <>
        <OnboardingGate
          storageMode={store.repository.mode}
          pendingInviteToken={store.pendingInviteToken}
          invitePreview={store.invitePreview}
          inviteError={store.inviteError}
          busy={store.authBusy}
          onConfirmSeat={(pid) => void store.selectSeat(pid, true)}
          onRedeemInvite={(token) => void store.redeemPendingInvite(token)}
          onPreviewManualToken={(raw) => void store.previewManualInvite(raw)}
        />
        <PwaUpdateNotice locale={locale} />
      </>
    );
  }

  const partnerId = getPartnerId(seat);
  const viewingPartner = perspective !== seat;
  const isNightShell = worldTime.roomNightBlend >= 0.55;

  const handlePatPet = async (petId: PetId) => {
    const res = await store.patPet(petId);
    const name = getPetDisplayName(petId, snapshot, locale);
    if (res.keepsakeUnlocked) {
      store.pushToast(
        t(locale, 'pet.keepsakeUnlocked', { title: pickText(PETS[petId].keepsake.title, locale) }),
        'celebrate'
      );
    } else if (res.bondGain > 0) {
      store.pushToast(t(locale, 'pet.patBondGain', { name, gain: res.bondGain }));
    } else {
      store.pushToast(t(locale, 'pet.patToast', { name }));
    }
  };

  const handleClickHerbs = async () => {
    if (snapshot.care.herbStatus === 'thirsty') {
      await store.waterHerbs();
      store.pushToast(t(locale, 'care.waterToast'));
    } else if (snapshot.care.herbStatus === 'harvestable') {
      await store.harvestHerbs();
      store.pushToast(t(locale, 'care.harvestToast'));
    } else {
      store.pushToast(t(locale, 'care.herbsHealthy'));
    }
  };

  const handleCleanDust = async (dustId: string) => {
    await store.cleanDust(dustId);
    store.pushToast(t(locale, 'care.dustToast'));
  };

  const handleFutureSpace = (spaceId: 'floor2' | 'backyard') => {
    const hint = SPACES[spaceId].comingSoonHint;
    if (hint) store.pushToast(pickText(hint, locale), 'gentle');
  };

  return (
    <div className={`home-shell ${isNightShell ? 'is-night' : 'is-day'}`}>
      {/* Minimal Top Floating Storybook Ribbon */}
      <header className="top-ribbon">
        <div className="ribbon-cluster">
          <button
            type="button"
            className={`wood-pill ${worldTime.isSunsetConvergence ? 'warm-glow' : ''}`}
            onClick={() => store.openDrawer('clocks')}
          >
            <span>
              {pickText(PLAYERS.cn.shortLabel, locale)} {formatClockTime(worldTime.cn.hour, worldTime.cn.minute)}
            </span>
            <span style={{ opacity: 0.45 }}>·</span>
            <span>
              {pickText(PLAYERS.cl.shortLabel, locale)} {formatClockTime(worldTime.cl.hour, worldTime.cl.minute)}
            </span>
            {worldTime.isSunsetConvergence && (
              <span style={{ color: '#B45B3A' }}>· {t(locale, 'time.sunsetConvergence')}</span>
            )}
          </button>

          {isOffline && (
            <span className="wood-pill" style={{ background: '#F6E3D7' }}>
              {t(locale, 'hud.offlineBadge')}
            </span>
          )}
        </div>

        <div className="ribbon-cluster">
          <button
            type="button"
            className={`wood-pill ${viewingPartner ? 'accent' : ''}`}
            onClick={() => store.setPerspective(viewingPartner ? seat : partnerId)}
          >
            {t(locale, viewingPartner ? 'hud.returnMyView' : 'hud.switchPerspective')}
          </button>

          <button
            type="button"
            className="wood-pill"
            onClick={() => {
              if (isOverviewMode) {
                cameraApiRef.current?.resetToDefault();
                setIsOverviewMode(false);
              } else {
                cameraApiRef.current?.fitOverview();
                setIsOverviewMode(true);
              }
            }}
          >
            {t(locale, isOverviewMode ? 'hud.focusHome' : 'hud.overview')}
          </button>

          <button
            type="button"
            className="wood-pill"
            onClick={() => store.openDrawer('settings')}
          >
            {t(locale, 'hud.settings')}
          </button>
        </div>
      </header>

      {/* Gentle Floating Toasts */}
      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast-item ${toast.tone === 'celebrate' ? 'celebrate' : ''}`}
              onClick={() => store.dismissToast(toast.id)}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}

      {/* Main Interactive 1F Hand-Drawn Cutaway Space */}
      <Floor1Scene
        snapshot={snapshot}
        worldTime={worldTime}
        seat={seat}
        locale={locale}
        bothOnline={bothOnline}
        mailboxPopping={mailboxPopping}
        hasUnreadDiary={unreadDiaryCount > 0}
        forcedPetIds={devForcedPetIds}
        forcedPetPose={devForcedPetPose}
        lastFedEvent={lastFedEvent}
        cameraApiRef={cameraApiRef}
        onOpenClocks={() => store.openDrawer('clocks')}
        onOpenHooks={() => store.openDrawer('hooks')}
        onOpenBaskets={() => store.openDrawer('baskets')}
        onOpenFridge={() => store.openDrawer('fridge')}
        onOpenKitchen={() => store.openDrawer('kitchen')}
        onOpenRelay={() => store.openDrawer('relay')}
        onOpenCloche={() => store.openDrawer('cloche')}
        onOpenMailbox={() => store.openDrawer('mailbox')}
        onOpenCabinet={() => store.openDrawer('codex', { codexTab: 'cabinet' })}
        onOpenPawNote={() => store.openDrawer('paw_note')}
        onClickHerbs={() => void handleClickHerbs()}
        onCleanDust={(id) => void handleCleanDust(id)}
        onPatPet={(pid) => void handlePatPet(pid)}
        onOpenPetDetail={(pid) => store.openDrawer('pet_detail', { petId: pid })}
        onClickFutureSpace={handleFutureSpace}
      />

      {/* Compact Bottom Storybook Dock (quick fallback alongside direct room touch!) */}
      <nav className="bottom-dock" aria-label="Room Shortcuts">
        <button
          type="button"
          className={`dock-btn ${activeDrawer === 'mailbox' ? 'active' : ''}`}
          onClick={() => store.openDrawer('mailbox')}
        >
          {t(locale, 'hud.diary')}
          {unreadDiaryCount > 0 && <span className="mini-dot" />}
        </button>
        <button
          type="button"
          className={`dock-btn ${activeDrawer === 'baskets' ? 'active' : ''}`}
          onClick={() => store.openDrawer('baskets')}
        >
          {t(locale, 'hud.baskets')}
          {unclaimedBasketCount > 0 && <span className="mini-dot" />}
        </button>
        <button
          type="button"
          className={`dock-btn ${activeDrawer === 'fridge' ? 'active' : ''}`}
          onClick={() => store.openDrawer('fridge')}
        >
          {t(locale, 'hud.fridge')}
        </button>
        <button
          type="button"
          className={`dock-btn ${activeDrawer === 'kitchen' || activeDrawer === 'relay' ? 'active' : ''}`}
          onClick={() => store.openDrawer('kitchen')}
        >
          {t(locale, 'hud.kitchen')}
        </button>
        <button
          type="button"
          className={`dock-btn ${activeDrawer === 'codex' ? 'active' : ''}`}
          onClick={() => store.openDrawer('codex', { codexTab: 'pets' })}
        >
          {t(locale, 'hud.codex')}
        </button>
      </nav>

      {/* Storybook Interactive Drawers */}
      {(activeDrawer === 'clocks' || activeDrawer === 'hooks') && (
        <ClockAndSeasonsDrawer
          mode={activeDrawer}
          worldTime={worldTime}
          seat={seat}
          perspective={perspective}
          locale={locale}
          onSwitchPerspective={store.setPerspective}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'baskets' && (
        <BasketsDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onClaimBasket={async (basketId, isHelp) => {
            await store.claimBasket(basketId);
            store.pushToast(t(locale, isHelp ? 'basket.helpToast' : 'basket.claimedToast'));
          }}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'fridge' && (
        <FridgeDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onPostSticky={(content, stamp) => store.postNote('fridge', content, stamp, null)}
          onReplyRescueStamp={(st) => store.replyRescueStamp(st)}
          onClose={store.closeDrawer}
        />
      )}

      {(activeDrawer === 'kitchen' || activeDrawer === 'relay') && (
        <KitchenDrawer
          initialTab={activeDrawer === 'relay' ? 'relay' : 'daily'}
          snapshot={snapshot}
          nowMs={worldTime.epochMs}
          seat={seat}
          locale={locale}
          pendingCookedRecipeId={pendingCookedRecipeId}
          onCookDish={store.cookDish}
          onFeedPet={async (petId, recipeId) => {
            const res = await store.feedPet(petId, recipeId);
            setLastFedEvent({ petId, ts: Date.now() });
            const name = getPetDisplayName(petId, snapshot, locale);
            store.pushToast(
              `${t(locale, 'pet.feedToast', { name, gain: res.bondGain })}${
                res.hadTurnBonus ? ` · ${t(locale, 'pet.feedTurnBonus')}` : ''
              }`
            );
            if (res.droppedIngredient) {
              const item = pickText(INGREDIENTS[res.droppedIngredient as IngredientId].name, locale);
              store.pushToast(t(locale, 'pet.broughtGift', { name, item }), 'celebrate');
            }
          }}
          onPlaceAttracting={async (recipeId) => {
            await store.placeAttractingDish(recipeId);
            store.closeDrawer();
          }}
          onLeaveMeal={async (recipeId, msg, stamp) => {
            const ok = await store.leaveMeal(recipeId, msg, stamp);
            if (ok) store.closeDrawer();
            return ok;
          }}
          onClearPendingDish={() => store.setPendingCookedRecipe(null)}
          onStartRelay={store.startRelay}
          onCollectRelay={store.collectRelay}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'cloche' && (
        <ClocheDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onClaimMeal={async (replyStamp) => {
            const ok = await store.claimMeal(replyStamp);
            if (ok) store.pushToast(t(locale, 'cloche.claimedToast'), 'celebrate');
            return ok;
          }}
          onGoToKitchen={() => store.openDrawer('kitchen')}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'mailbox' && (
        <MailboxDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onMarkDiaryRead={(evtId) => void store.markDiaryRead(evtId)}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'codex' && (
        <CodexDrawer
          initialTab={codexInitialTab}
          snapshot={snapshot}
          locale={locale}
          onSelectPet={(pid) => store.openDrawer('pet_detail', { petId: pid })}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'pet_detail' && selectedPetId && (
        <PetDetailDrawer
          petId={selectedPetId}
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onPatPet={(pid) => void handlePatPet(pid)}
          onRenamePet={store.renamePet}
          onSendCollarNote={(pid, content, st) => store.postNote('collar', content, st, pid)}
          onMarkNoteRead={store.markNoteRead}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'paw_note' && (
        <PawNoteDrawer
          snapshot={snapshot}
          locale={locale}
          onGoToKitchen={() => store.openDrawer('kitchen')}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'settings' && (
        <SettingsDrawer
          seat={seat}
          perspective={perspective}
          locale={locale}
          storageMode={store.repository.mode}
          onSetLocale={store.setLocale}
          onSetPerspective={store.setPerspective}
          onResetSeat={() => void store.resetSeat()}
          onClose={store.closeDrawer}
        />
      )}

      {/* Gentle PWA update prompt (appears only when a fresh deployed build is ready) */}
      <PwaUpdateNotice locale={locale} />

      {/* DEV-only Timezone & Gameplay Debugger (lazy loaded, stripped in production build!) */}
      {DevTimezonePanel && (
        <Suspense fallback={null}>
          <DevTimezonePanel />
        </Suspense>
      )}
    </div>
  );
};

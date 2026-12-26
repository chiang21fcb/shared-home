import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PLAYERS, SPACES, getPartnerId } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { PETS, PET_IDS } from '@/data/pets';
import { SCENE_PROPS } from '@/data/sceneLayout';
import { Floor1Scene, type CameraControlApi } from '@/scenes/floor1/Floor1Scene';
import { DailyNote, type DailyAction } from '@/components/ui/DailyNote';
import { TutorialCard } from '@/components/ui/TutorialCard';
import { NamingModal } from '@/components/pets/NamingModal';
import { TogetherDrawer, type TogetherTab } from '@/components/together/TogetherPanels';
import { OnboardingGate } from '@/components/ui/OnboardingGate';
import { ClockAndSeasonsDrawer } from '@/components/room/ClockAndSeasonsDrawer';
import { BasketsDrawer } from '@/components/kitchen/BasketsDrawer';
import { FridgeDrawer } from '@/components/kitchen/FridgeDrawer';
import { KitchenDrawer } from '@/components/kitchen/KitchenDrawer';
import { ClocheDrawer } from '@/components/kitchen/ClocheDrawer';
import { MailboxDrawer, type MailboxTab } from '@/components/diary/MailboxDrawer';
import { CodexDrawer } from '@/components/collection/CodexDrawer';
import { PetDetailDrawer } from '@/components/pets/PetDetailDrawer';
import { SettingsDrawer } from '@/components/ui/SettingsDrawer';
import { PawNoteDrawer } from '@/components/ui/PawNoteDrawer';
import { PwaUpdateNotice } from '@/components/ui/PwaUpdateNotice';
import {
  CloudMissingConfigScreen,
  CloudStatusBanner,
} from '@/components/ui/CloudStatusBanner';
import { GoodsWarehouseDrawer } from '@/components/v22/GoodsWarehouseDrawer';
import { HomeGoodInteractDrawer } from '@/components/v22/HomeGoodInteractDrawer';
import { WeatherEffectOverlay } from '@/components/v22/WeatherEffectOverlay';
import { ChristmasHubDrawer, type ChristmasTab } from '@/components/v22/ChristmasHubDrawer';
import { CatchGameModal, type CatchGameChallengeInput } from '@/components/v22/CatchGameModal';
import { VisitorPetDrawer } from '@/components/v22/VisitorPetDrawer';
import { IS_OFFLINE_APP } from '@/services/runtime/offlineEntry';
import { getUnclaimedBaskets } from '@/game/baskets/basketEngine';
import { selectUnreadPartnerEvents } from '@/game/diary/diaryEngine';
import { findLatestPartnerReplyGroupId } from '@/game/v2/timeline';
import { resolveTutorialStep8Phase } from '@/game/v2/tutorial';
import { isGoodOwned } from '@/game/v22/goodsEngine';
import { getStockingUnreadCount, isSeasonStarted } from '@/game/v22/christmasEngine';
import { toCatchRunInput, type CatchGameRunSummary } from '@/game/v22/catchGameEngine';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { formatClockTime } from '@/services/time/gameClock';
import { useGameStore } from '@/stores/useGameStore';
import { pickText, t, type MessageKey } from '@/i18n';
import type {
  IngredientId,
  MugDrinkId,
  PetId,
  PlaceableGoodId,
  PlayerId,
  SeriesCardId,
} from '@/types/game';

// Strictly stripped out of production builds via import.meta.env.DEV gate!
const DevTimezonePanel = import.meta.env.DEV
  ? React.lazy(() => import('@/devtools/DevTimezonePanel'))
  : null;

export const App: React.FC = () => {
  const store = useGameStore();
  const cameraApiRef = useRef<CameraControlApi | null>(null);
  const [lastFedEvent, setLastFedEvent] = useState<{ petId: PetId; ts: number } | null>(null);
  const [isOverviewMode, setIsOverviewMode] = useState(false);
  const [clocheFocusSlot, setClocheFocusSlot] = useState<PlayerId | null>(null);
  const [mailboxInitialTab, setMailboxInitialTab] = useState<MailboxTab>('diary');
  const [mailboxFocusCardKey, setMailboxFocusCardKey] = useState<string | null>(null);
  const [togetherInitialTab, setTogetherInitialTab] = useState<TogetherTab>('stamp');
  const [christmasInitialTab, setChristmasInitialTab] = useState<ChristmasTab>('tree');
  const [goodsInitialFilter, setGoodsInitialFilter] = useState<'all' | 'placed' | 'stored'>('all');
  const [activeGoodId, setActiveGoodId] = useState<PlaceableGoodId | null>(null);
  const [visitorDrawerOpen, setVisitorDrawerOpen] = useState(false);
  const [namingSessionLimitHit, setNamingSessionLimitHit] = useState(false);
  const [manualWeatherEffect, setManualWeatherEffect] = useState<
    'snow' | 'petals' | 'tree_light' | 'dual_star' | null
  >(null);
  const [catchDebugShowHitboxes, setCatchDebugShowHitboxes] = useState(false);
  const [catchForcedSeed, setCatchForcedSeed] = useState<number | null>(null);
  const catchFinishPromiseRef = useRef<Promise<unknown> | null>(null);
  const lastTreeReplayRef = useRef<number | null>(null);
  const lastDualStarRef = useRef<number | null>(null);

  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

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
    namingDismissedPetIds,
    activeDrawer,
    selectedPetId,
    codexInitialTab,
    pendingCookedRecipeId,
    mailboxPopping,
    toasts,
    isOffline,
    cloudState,
    cloudConfigMissing,
    cloudPendingWrites,
    cloudCapabilities,
    cloudRetrySync,
  } = store;

  const isCloudMode = store.repository.mode === 'supabase';
  const bothOnline = presence.bothOnline || devForceBothOnline;
  // Touch cloudCapabilities so React re-renders as soon as dynamic capability negotiation resolves.
  const v2Enabled = isCloudMode
    ? Boolean(cloudCapabilities?.supportsV2)
    : store.repository.supportsV2 === true;
  const deferPwaUpdate =
    activeDrawer === 'catch_game' || cloudPendingWrites > 0 || cloudState === 'syncing';
  const currentMember = seat && snapshot ? snapshot.members[seat] : null;
  const dayCount = snapshot ? (worldTime.epochMs - snapshot.createdAt) / (24 * 60 * 60 * 1000) : 0;
  const autoMap = dayCount < 3;
  const mapEnabled = currentMember
    ? currentMember.mapPlaques === null
      ? autoMap
      : currentMember.mapPlaques
    : autoMap;
  const entryPackCount = snapshot
    ? snapshot.packs.filter((pack) => pack.status === 'unopened' && pack.location === 'entry').length
    : 0;
  const mailboxPackCount =
    seat && snapshot
      ? snapshot.packs.filter(
          (pack) => pack.status === 'unopened' && pack.location === 'mailbox' && pack.recipient === seat
        ).length
      : 0;

  const namingQueue = useMemo(() => {
    if (!snapshot || !seat) return [] as PetId[];
    return PET_IDS.filter((petId) => {
      const progress = snapshot.pets[petId];
      return (
        progress.unlockedAt !== null &&
        progress.unlockedBy === seat &&
        !progress.customName &&
        !namingDismissedPetIds.includes(petId)
      );
    });
  }, [snapshot, seat, namingDismissedPetIds]);
  const namingPetId = namingSessionLimitHit ? null : (namingQueue[0] ?? null);

  const focusScenePoint = (x: number, y: number, scale?: number) => {
    cameraApiRef.current?.focusPoint(x, y, scale);
  };

  const openMailbox = (tab: MailboxTab = 'diary', focusCardKey: string | null = null) => {
    setMailboxInitialTab(tab);
    setMailboxFocusCardKey(focusCardKey);
    store.openDrawer('mailbox');
  };

  const openTogether = (tab: TogetherTab = 'stamp') => {
    setTogetherInitialTab(tab);
    store.openDrawer('together');
  };

  const openGoods = (filter: 'all' | 'placed' | 'stored' = 'all') => {
    setActiveGoodId(null);
    setGoodsInitialFilter(filter);
    store.openDrawer('goods');
  };

  const openChristmas = (tab: ChristmasTab = 'tree') => {
    setActiveGoodId(null);
    setChristmasInitialTab(tab);
    store.openDrawer('christmas');
  };

  const openCatchGame = () => {
    setActiveGoodId(null);
    store.openDrawer('catch_game');
  };

  useEffect(() => {
    if (!snapshot) return;
    const replayAt = snapshot.christmas.tree.lastReplayAt;
    if (replayAt !== null && lastTreeReplayRef.current !== null && replayAt !== lastTreeReplayRef.current) {
      setManualWeatherEffect('tree_light');
    }
    lastTreeReplayRef.current = replayAt;
  }, [snapshot?.christmas.tree.lastReplayAt]);

  useEffect(() => {
    if (!snapshot) return;
    const shimmerAt = snapshot.christmas.dualStarShimmerAt;
    if (shimmerAt !== null && lastDualStarRef.current !== null && shimmerAt !== lastDualStarRef.current) {
      setManualWeatherEffect('dual_star');
    }
    lastDualStarRef.current = shimmerAt;
  }, [snapshot?.christmas.dualStarShimmerAt]);

  const latestPartnerReplyGroupId = useMemo(() => {
    if (!v2Enabled || !snapshot || !seat) return null;
    return findLatestPartnerReplyGroupId(snapshot, seat, worldTime.epochMs);
  }, [v2Enabled, snapshot, seat, worldTime.epochMs]);

  const openLatestReplyTimeline = () => {
    openMailbox('timeline', latestPartnerReplyGroupId);
  };

  const handleDailyAction = (action: DailyAction) => {
    switch (action) {
      case 'basket':
        focusScenePoint(SCENE_PROPS.baskets.cn.cx, SCENE_PROPS.baskets.cn.bottom - 30, 1.55);
        store.openDrawer('baskets');
        break;
      case 'fridge':
        focusScenePoint(SCENE_PROPS.fridge.hotspot.x + 50, SCENE_PROPS.fridge.hotspot.y + 100, 1.5);
        store.openDrawer('fridge');
        break;
      case 'kitchen':
        focusScenePoint(SCENE_PROPS.kitchenStove.x + 60, SCENE_PROPS.kitchenStove.y + 10, 1.5);
        store.openDrawer('kitchen');
        break;
      case 'relay':
        focusScenePoint(SCENE_PROPS.relayPot.hotspot.x + 42, SCENE_PROPS.relayPot.hotspot.y + 30, 1.55);
        store.openDrawer('relay');
        break;
      case 'cloche':
        focusScenePoint(SCENE_PROPS.diningTable.cloche.cx, SCENE_PROPS.diningTable.cloche.bottom - 35, 1.6);
        setClocheFocusSlot(null);
        store.openDrawer('cloche');
        break;
      case 'mailbox':
        focusScenePoint(SCENE_PROPS.mailbox.x + 21, SCENE_PROPS.mailbox.y + 20, 1.6);
        openMailbox('diary');
        break;
      case 'packs':
        focusScenePoint(SCENE_PROPS.mailbox.x + 21, SCENE_PROPS.mailbox.y + 20, 1.6);
        openMailbox('packs');
        break;
      case 'orders':
        openTogether('orders');
        break;
      case 'timeline':
        openMailbox('timeline', latestPartnerReplyGroupId);
        break;
      case 'naming': {
        if (!snapshot || !seat) break;
        const pending = PET_IDS.filter((petId) => {
          const progress = snapshot.pets[petId];
          return (
            progress.unlockedAt !== null &&
            progress.unlockedBy === seat &&
            !progress.customName
          );
        });
        if (pending.length > 0) {
          setNamingSessionLimitHit(false);
          store.reopenNaming([pending[0]]);
          cameraApiRef.current?.focusPet(pending[0], 1.3);
        }
        break;
      }
      case 'pets':
        focusScenePoint(SCENE_PROPS.sofa.rect.x + 80, SCENE_PROPS.sofa.rect.y + 80, 1.35);
        store.openDrawer('codex', { codexTab: 'pets' });
        break;
      case 'care':
        focusScenePoint(SCENE_PROPS.herbs.cx, SCENE_PROPS.herbs.bottom - 20, 1.55);
        store.pushToast(t(locale, 'dailyNote.focusCare'), 'warm');
        break;
      case 'goods':
        openGoods('all');
        break;
      case 'christmas':
        openChristmas('tree');
        break;
      case 'xmas_gifts':
        openChristmas('gifts');
        break;
      case 'xmas_stockings':
        openChristmas('stockings');
        break;
      case 'xmas_dinner':
        openChristmas('kitchen');
        break;
      case 'catch':
        openCatchGame();
        break;
      case 'visitor':
        setVisitorDrawerOpen(true);
        break;
      case 'pet_milestones':
        openMailbox('diary');
        break;
      default:
        break;
    }
  };

  const handleTutorialFocus = (step: number) => {
    switch (step) {
      case 1: {
        const g01 = snapshot?.pets.g01;
        if (g01 && g01.unlockedBy === seat && !g01.customName) {
          store.reopenNaming(['g01']);
        }
        cameraApiRef.current?.focusPet('g01', 1.75);
        break;
      }
      case 2:
        focusScenePoint(995, 320, 1.55);
        store.openDrawer('clocks');
        break;
      case 3:
        focusScenePoint(SCENE_PROPS.baskets.cn.cx, SCENE_PROPS.baskets.cn.bottom - 20, 1.55);
        store.openDrawer('baskets');
        break;
      case 4:
        focusScenePoint(SCENE_PROPS.fridge.hotspot.x + 50, SCENE_PROPS.fridge.hotspot.y + 100, 1.5);
        store.openDrawer('fridge');
        break;
      case 5:
      case 6:
        focusScenePoint(SCENE_PROPS.kitchenStove.x + 60, SCENE_PROPS.kitchenStove.y, 1.5);
        store.openDrawer('kitchen');
        break;
      case 7:
        focusScenePoint(SCENE_PROPS.relayPot.hotspot.x + 42, SCENE_PROPS.relayPot.hotspot.y + 30, 1.6);
        store.openDrawer('relay');
        break;
      case 8: {
        if (snapshot && seat) {
          const phase = resolveTutorialStep8Phase(snapshot, seat);
          if (phase === 'inspect_good' || phase === 'try_place') {
            openGoods('stored');
            break;
          }
          if (phase === 'send_warmth') {
            if (isGoodOwned(snapshot, 'home_moon_lamp')) {
              setActiveGoodId('home_moon_lamp');
              break;
            }
            if (isGoodOwned(snapshot, 'home_mug_pair')) {
              setActiveGoodId('home_mug_pair');
              break;
            }
            openGoods('all');
            break;
          }
        }
        focusScenePoint(SCENE_PROPS.mailbox.x + 21, SCENE_PROPS.mailbox.y + 20, 1.6);
        openMailbox('packs');
        break;
      }
      default:
        break;
    }
  };

  const handleOpenPacks = () => {
    focusScenePoint(SCENE_PROPS.mailbox.x + 21, SCENE_PROPS.mailbox.y + 20, 1.6);
    openMailbox('packs');
  };

  const unreadDiaryCount = useMemo(() => {
    if (!snapshot || !seat) return 0;
    return selectUnreadPartnerEvents(snapshot, seat).length;
  }, [snapshot, seat]);

  const unclaimedBasketCount = useMemo(() => {
    if (!snapshot) return 0;
    return getUnclaimedBaskets(snapshot).length;
  }, [snapshot]);

  const incomingWeatherEffect = useMemo(() => {
    if (!snapshot || !seat) return null;
    return (
      snapshot.christmas.weatherEffects.find(
        (fx) => fx.toSeat === seat && fx.consumedAt === null
      ) ?? null
    );
  }, [snapshot, seat]);

  const pendingCatchChallenge = useMemo(() => {
    if (!snapshot || !seat) return null;
    return (
      snapshot.catchGame.challenges.find(
        (ch) => ch.targetSeat === seat && ch.response === null
      ) ?? null
    );
  }, [snapshot, seat]);

  const activeCatchChallengeInput = useMemo<CatchGameChallengeInput | null>(() => {
    if (!pendingCatchChallenge) return null;
    return {
      challengeId: pendingCatchChallenge.id,
      seed: pendingCatchChallenge.seed,
      rulesVersion: pendingCatchChallenge.rulesVersion,
      targetScore: pendingCatchChallenge.originScore,
      fromSeat: pendingCatchChallenge.challengerSeat,
      fromLabel: pickText(PLAYERS[pendingCatchChallenge.challengerSeat].shortLabel, locale),
      alreadyResponded: pendingCatchChallenge.response !== null,
    };
  }, [pendingCatchChallenge, locale]);

  if (cloudConfigMissing) {
    return (
      <CloudMissingConfigScreen
        locale={locale}
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!initialized) {
    return (
      <div className="home-shell is-day" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: '#5C4332' }}>
          {isCloudMode
            ? t(locale, 'cloud.checking')
            : `${t(locale, 'app.name')} · …`}
        </div>
      </div>
    );
  }

  if (!seat || !snapshot) {
    return (
      <>
        {isCloudMode && (
          <CloudStatusBanner
            cloudState={cloudState}
            locale={locale}
            onRetry={() => void cloudRetrySync()}
          />
        )}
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
        <PwaUpdateNotice locale={locale} deferUpdate={deferPwaUpdate} />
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
    } else if (res.capReason) {
      store.pushToast(t(locale, `pet.cap.${res.capReason}` as const, { name }), 'gentle');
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

  const handleNamingLater = () => {
    setNamingSessionLimitHit(true);
    if (namingPetId) {
      store.deferNaming([namingPetId]);
    }
  };

  const handleTutorialAdvance = (completedStep: number, nextStep: number, finish: boolean) => {
    void store.updateTutorial(
      { step: finish ? 8 : nextStep - 1, skipped: false, completed: finish },
      completedStep
    );
  };

  const handleTutorialSkip = () => {
    void store.updateTutorial({ skipped: true }, null);
  };

  const handleGrantTutorialKit = () => {
    void store.grantTutorialKit().then((granted) => {
      if (granted) store.pushToast(t(locale, 'tutorial.kitGranted'), 'celebrate');
    });
  };

  const handleTutorialHerbs = () => {
    cameraApiRef.current?.focusPoint(
      SCENE_PROPS.herbs.cx,
      SCENE_PROPS.herbs.bottom - 18,
      1.65
    );
    store.pushToast(t(locale, 'tutorial.herbsGuide'), 'warm');
  };

  const handleReplayTutorial = () => {
    void store.updateTutorial({ step: 0, skipped: false, completed: false }, null);
    store.closeDrawer();
    store.pushToast(t(locale, 'tutorial.replayStarted'), 'gentle');
  };

  const handleWishAction = (actionHint: 'basket' | 'fridge' | 'kitchen' | 'relay' | 'mailbox' | 'pets') => {
    switch (actionHint) {
      case 'basket':
        handleDailyAction('basket');
        break;
      case 'fridge':
        handleDailyAction('fridge');
        break;
      case 'kitchen':
        handleDailyAction('kitchen');
        break;
      case 'relay':
        handleDailyAction('relay');
        break;
      case 'mailbox':
        handleDailyAction('mailbox');
        break;
      case 'pets':
        handleDailyAction('pets');
        break;
      default:
        break;
    }
  };

  const handleToggleMap = () => {
    void store.setMapPlaques(!mapEnabled);
  };

  const christmasStarted = isSeasonStarted(snapshot);
  const christmasHasBadge =
    snapshot.christmas.gifts.some((g) => g.recipient === seat && g.openedAt === null) ||
    getStockingUnreadCount(snapshot, seat) > 0 ||
    Boolean(
      snapshot.christmas.dinner &&
        snapshot.christmas.dinner.readyAt !== null &&
        snapshot.christmas.dinner.enjoyedBy[seat] === null
    );

  const activeWeatherOverlay: 'snow' | 'petals' | 'tree_light' | 'dual_star' | null =
    manualWeatherEffect ??
    (incomingWeatherEffect
      ? incomingWeatherEffect.kind === 'snow'
        ? 'snow'
        : 'petals'
      : null);

  const handleDismissWeather = () => {
    if (manualWeatherEffect) {
      setManualWeatherEffect(null);
      return;
    }
    if (incomingWeatherEffect) {
      void store.consumeWeatherEffect(incomingWeatherEffect.id);
    }
  };

  const handlePlaceGood = async (goodId: PlaceableGoodId, slotId: keyof typeof snapshot.goods.slots) => {
    const expectedVersion = snapshot.goods.slots[slotId]?.slotVersion ?? 0;
    const res = await store.placeGood(slotId, goodId, expectedVersion);
    if (!res.ok && res.errorKey) {
      store.pushToast(t(locale, res.errorKey), 'gentle');
    }
    return res.ok;
  };

  const handleStoreGood = async (slotId: keyof typeof snapshot.goods.slots) => {
    const expectedVersion = snapshot.goods.slots[slotId]?.slotVersion ?? 0;
    const res = await store.storeGood(slotId, expectedVersion);
    if (!res.ok && res.errorKey) {
      store.pushToast(t(locale, res.errorKey), 'gentle');
    }
    return res.ok;
  };

  const handleFinishCatchRun = (summary: CatchGameRunSummary) => {
    const runInput = toCatchRunInput(summary, seat);
    const task =
      summary.mode === 'challenge' && summary.challengeId
        ? store.respondCatchChallenge(summary.challengeId, runInput).then((res) => {
            if (!res.ok && res.errorKey) {
              store.pushToast(t(locale, res.errorKey), 'gentle');
            }
            return res;
          })
        : store.recordCatchRun(runInput).then((res) => {
            if (!res.ok && res.errorKey) {
              store.pushToast(t(locale, res.errorKey), 'gentle');
            } else if (res.ok && res.data?.starAwarded) {
              store.pushToast(
                pickText({ 'zh-CN': '✨ 获得 1 颗圣诞树星星！', 'es-CL': '✨ ¡Ganaste 1 estrella para el árbol!' }, locale),
                'celebrate'
              );
            }
            return res;
          });
    catchFinishPromiseRef.current = task;
  };

  const handleSendCatchChallenge = async (summary: CatchGameRunSummary): Promise<boolean> => {
    if (catchFinishPromiseRef.current) {
      await catchFinishPromiseRef.current.catch(() => null);
    }
    const res = await store.createCatchChallenge(summary.runId);
    if (!res.ok && res.errorKey) {
      store.pushToast(t(locale, res.errorKey), 'gentle');
    }
    return res.ok;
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
          {v2Enabled && (
            <button
              type="button"
              className="wood-pill xmas-pill"
              onClick={() => openChristmas('tree')}
            >
              <span>{t(locale, 'hud.christmas')}</span>
              {christmasHasBadge && <span className="dot-soft" />}
            </button>
          )}
          {IS_OFFLINE_APP && (
            <span className="wood-pill local-v2-pill">{t(locale, 'hud.localV2')}</span>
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

      {/* Gentle Cloud Connection Banner (hidden when healthy connected or in offline local mode) */}
      {isCloudMode && (
        <CloudStatusBanner
          cloudState={cloudState}
          locale={locale}
          onRetry={() => void cloudRetrySync()}
        />
      )}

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
        showGuidePlaques={v2Enabled && mapEnabled}
        entryPackCount={entryPackCount}
        mailboxPackCount={mailboxPackCount}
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
        onOpenCloche={(recipient) => {
          setClocheFocusSlot(recipient);
          store.openDrawer('cloche');
        }}
        onOpenTimeline={v2Enabled ? openLatestReplyTimeline : undefined}
        hasPartnerReply={Boolean(latestPartnerReplyGroupId)}
        onOpenGoods={v2Enabled ? () => openGoods('all') : undefined}
        onInteractGood={v2Enabled ? (goodId) => setActiveGoodId(goodId) : undefined}
        onOpenChristmas={v2Enabled ? (tab) => openChristmas(tab ?? 'tree') : undefined}
        onOpenCatchGame={v2Enabled ? openCatchGame : undefined}
        onOpenVisitor={v2Enabled ? () => setVisitorDrawerOpen(true) : undefined}
        onOpenMailbox={() => openMailbox('diary')}
        onOpenPacks={handleOpenPacks}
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
          onClick={() => openMailbox('diary')}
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
        {v2Enabled && (
          <button
            type="button"
            className={`dock-btn ${activeDrawer === 'together' ? 'active' : ''}`}
            onClick={() => openTogether('stamp')}
          >
            {t(locale, 'hud.together')}
            <span className="dock-count">{snapshot.stampCard.slots.length}/10</span>
          </button>
        )}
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
            const claimed = await store.claimBasket(basketId);
            store.pushToast(
              t(locale, claimed ? (isHelp ? 'basket.helpToast' : 'basket.claimedToast') : 'basket.claimedAlready'),
              claimed ? 'warm' : 'gentle'
            );
          }}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'fridge' && (
        <FridgeDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          v2Enabled={v2Enabled}
          onPostSticky={(content, stamp) => store.postNote('fridge', content, stamp, null)}
          onReplyRescueStamp={(st) => store.replyRescueStamp(st)}
          onPlaceOrder={store.placeOrder}
          onWithdrawOrder={store.withdrawOrder}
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
            if (res.keepsakeUnlocked) {
              store.pushToast(
                t(locale, 'pet.keepsakeUnlocked', {
                  title: pickText(PETS[petId].keepsake.title, locale),
                }),
                'celebrate'
              );
            } else if (res.bondGain > 0) {
              store.pushToast(
                `${t(locale, 'pet.feedToast', { name, gain: res.bondGain })}${
                  res.hadTurnBonus ? ` · ${t(locale, 'pet.feedTurnBonus')}` : ''
                }`
              );
            } else if (res.capReason) {
              store.pushToast(t(locale, `pet.cap.${res.capReason}` as const, { name }), 'gentle');
            } else {
              store.pushToast(t(locale, 'pet.feedToast', { name, gain: 0 }));
            }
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
          focusSlot={clocheFocusSlot}
          onClose={() => {
            setClocheFocusSlot(null);
            store.closeDrawer();
          }}
        />
      )}

      {activeDrawer === 'mailbox' && (
        <MailboxDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          v2Enabled={v2Enabled}
          initialTab={mailboxInitialTab}
          initialFocusCardKey={mailboxFocusCardKey}
          onMarkDiaryRead={(evtId) => void store.markDiaryRead(evtId)}
          onSetTimelineStamp={store.setTimelineStamp}
          onOpenPack={store.openPack}
          onGiftPack={store.giftPack}
          onSetCardReview={store.setCardReview}
          onOpenGoodsForCard={() => openGoods('stored')}
          onAcknowledgePetMilestones={() => void store.acknowledgePetMilestones()}
          onOpenVisitor={() => setVisitorDrawerOpen(true)}
          onClose={store.closeDrawer}
        />
      )}

      {activeDrawer === 'codex' && (
        <CodexDrawer
          initialTab={codexInitialTab}
          snapshot={snapshot}
          locale={locale}
          onSelectPet={(pid) => store.openDrawer('pet_detail', { petId: pid })}
          onOpenGoods={v2Enabled ? () => openGoods('all') : undefined}
          onOpenVisitor={v2Enabled ? () => setVisitorDrawerOpen(true) : undefined}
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
          v2Enabled={v2Enabled}
          shareFootprints={currentMember?.shareFootprints !== false}
          mapPlaques={currentMember?.mapPlaques ?? null}
          onSetShareFootprints={(enabled) => void store.setShareFootprints(enabled)}
          onSetMapPlaques={(enabled) => void store.setMapPlaques(enabled)}
          christmasStarted={christmasStarted}
          christmasVisualEnabled={snapshot.christmas.visualEnabled[seat] !== false}
          onSetChristmasVisualEnabled={(enabled) => void store.setChristmasVisualEnabled(enabled)}
          onExportSnapshotCopy={store.exportSnapshotCopy}
          onImportMigratedCopy={store.importMigratedCopy}
          onReplayTutorial={handleReplayTutorial}
          onResetSeat={() => void store.resetSeat()}
          onClose={store.closeDrawer}
        />
      )}

      {v2Enabled && activeDrawer === 'goods' && !activeGoodId && (
        <GoodsWarehouseDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          initialFilter={goodsInitialFilter}
          onPlaceGood={handlePlaceGood}
          onStoreGood={handleStoreGood}
          onInteractGood={(goodId) => setActiveGoodId(goodId)}
          onOpenCatchGame={openCatchGame}
          onExportSnapshotCopy={async () => {
            const copy = await store.exportSnapshotCopy();
            if (!copy) return;
            const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `casa-manana-v22-copy-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            store.pushToast(t(locale, 'settings.migrationExported'), 'gentle');
          }}
          onImportSnapshotCopy={async (raw) => {
            try {
              const parsed: unknown = JSON.parse(raw);
              const res = await store.importMigratedCopy(parsed);
              if (res.ok) {
                store.pushToast(
                  t(locale, 'settings.migrationSuccess', {
                    cards: res.report.mappedCards,
                    packs: res.report.mappedPacks,
                  }),
                  'celebrate'
                );
              } else {
                store.pushToast(
                  res.errorKey ? t(locale, res.errorKey) : t(locale, 'settings.migrationFailed'),
                  'gentle'
                );
              }
            } catch {
              store.pushToast(t(locale, 'settings.migrationFailed'), 'gentle');
            }
          }}
          onClose={store.closeDrawer}
        />
      )}

      {v2Enabled && activeGoodId && (
        <HomeGoodInteractDrawer
          goodId={activeGoodId}
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          onSetMoonLamp={async (on, note, replyMorning) => {
            const res = await store.setMoonLampState(
              replyMorning ? { isOn: on, reply: note } : { isOn: on, note }
            );
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onSendMugDrink={async (drinkId, festiveMealId) => {
            const res = await store.sendMugDrink(drinkId as MugDrinkId, {
              festiveDishId: festiveMealId ?? null,
            });
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onClaimMugDrink={async (stamp) => {
            const res = await store.claimMugDrink(stamp ?? null);
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onShakeSnowGlobe={async (sendSnowToPartner) => {
            const res = await store.shakeSnowGlobe({ sendSnow: sendSnowToPartner });
            if (res.ok && sendSnowToPartner) {
              setManualWeatherEffect('snow');
            } else if (!res.ok && res.errorKey) {
              store.pushToast(t(locale, res.errorKey), 'gentle');
            }
            return res.ok;
          }}
          onHugPlush={async () => {
            const res = await store.hugGoldenPlush(null);
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onBakeCookies={async (ingredients, confirmOrderImpact) => {
            const res = await store.bakeCookies(ingredients, Boolean(confirmOrderImpact));
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onTakeCookie={async () => {
            const res = await store.takeCookie();
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onToggleFairyLights={async (on) => {
            const res = await store.toggleFairyLights(on);
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onUpdateVinyl={async (playing, wind, rain, _purr) => {
            const res = await store.updateVinylControls({
              vinylPlaying: playing,
              ambientWind: wind,
              ambientRain: rain,
              audioMuted: !playing,
            });
            return res.ok;
          }}
          onToggleCorkboardPin={async (cardId) => {
            const pinned = snapshot.goods.decor.corkboardPinnedCardIds.includes(
              cardId as SeriesCardId
            );
            const res = await store.toggleCorkboardPin(cardId as SeriesCardId, !pinned);
            if (!res.ok && res.errorKey) store.pushToast(t(locale, res.errorKey), 'gentle');
            return res.ok;
          }}
          onOpenCatchGame={openCatchGame}
          onPlaceOrStore={() => openGoods('all')}
          onClose={() => setActiveGoodId(null)}
        />
      )}

      {v2Enabled && activeDrawer === 'christmas' && (
        <ChristmasHubDrawer
          initialTab={christmasInitialTab}
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          bothOnline={bothOnline}
          onOpenCatchGame={openCatchGame}
          onClose={store.closeDrawer}
        />
      )}

      {v2Enabled && (
        <CatchGameModal
          isOpen={activeDrawer === 'catch_game'}
          locale={locale}
          playerSeat={seat}
          personalBest={snapshot.catchGame.personalBest[seat] ?? 0}
          partnerBest={snapshot.catchGame.personalBest[partnerId] ?? null}
          activeChallenge={activeCatchChallengeInput}
          forcedSeed={catchForcedSeed ?? undefined}
          requireServerRun={isCloudMode}
          onRequestRun={
            isCloudMode
              ? async (_mode, challengeId) => {
                  const res = await store.startCatchRun(challengeId ?? null);
                  if (!res.ok || !res.runId || !res.seed || !res.rulesVersion) {
                    const key = (res.errorKey ?? 'error.catchInvalidRun') as MessageKey;
                    store.pushToast(t(locale, key), 'gentle');
                    return null;
                  }
                  return {
                    runId: res.runId,
                    seed: res.seed,
                    rulesVersion: res.rulesVersion,
                  };
                }
              : undefined
          }
          debugShowHitboxes={catchDebugShowHitboxes}
          reducedMotion={prefersReducedMotion}
          onFinishRun={handleFinishCatchRun}
          onSendChallenge={handleSendCatchChallenge}
          onClose={store.closeDrawer}
        />
      )}

      {v2Enabled && visitorDrawerOpen && (
        <VisitorPetDrawer
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          onInteract={async (expectedPetId, kind) => {
            const res = await store.interactVisitor(expectedPetId, kind);
            if (!res.ok && res.errorKey) {
              store.pushToast(t(locale, res.errorKey), 'gentle');
            }
            return res;
          }}
          onWelcome={async (expectedPetId) => {
            const res = await store.welcomeVisitorPet(expectedPetId);
            if (res.ok && res.petId) {
              store.pushToast(
                t(locale, 'pet.arrivedToast', {
                  name: getPetDisplayName(res.petId, res.snapshot, locale),
                }),
                'celebrate'
              );
              setVisitorDrawerOpen(false);
            } else if (!res.ok && res.errorKey) {
              store.pushToast(t(locale, res.errorKey), 'gentle');
            }
            return res;
          }}
          onClose={() => setVisitorDrawerOpen(false)}
        />
      )}

      {v2Enabled && (
        <WeatherEffectOverlay
          activeEffect={activeWeatherOverlay}
          locale={locale}
          reducedMotion={prefersReducedMotion}
          onDismiss={handleDismissWeather}
        />
      )}

      {v2Enabled && activeDrawer === 'together' && (
        <TogetherDrawer
          initialTab={togetherInitialTab}
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={worldTime.epochMs}
          onPlaceOrder={store.placeOrder}
          onWithdrawOrder={store.withdrawOrder}
          onExchange={store.exchangeLeftovers}
          onWishAction={handleWishAction}
          onClose={store.closeDrawer}
        />
      )}

      {v2Enabled && (
        <>
          <DailyNote
            snapshot={snapshot}
            seat={seat}
            locale={locale}
            nowMs={worldTime.epochMs}
            mapEnabled={mapEnabled}
            onAction={handleDailyAction}
            onToggleMap={handleToggleMap}
          />
          <TutorialCard
            snapshot={snapshot}
            seat={seat}
            locale={locale}
            onFocusStep={handleTutorialFocus}
            onAdvance={handleTutorialAdvance}
            onSkip={handleTutorialSkip}
            onGrantKit={handleGrantTutorialKit}
            onFocusHerbs={handleTutorialHerbs}
            pendingCookedRecipeId={pendingCookedRecipeId}
          />
          {namingPetId && (
            <NamingModal
              petId={namingPetId}
              snapshot={snapshot}
              locale={locale}
              queueCount={namingQueue.length}
              onSave={async (petId, name) => {
                setNamingSessionLimitHit(true);
                await store.renamePet(petId, name, snapshot.pets[petId].memo);
              }}
              onLater={handleNamingLater}
            />
          )}
        </>
      )}

      {/* Gentle PWA update prompt (appears only when a fresh build is ready & safe to reload) */}
      <PwaUpdateNotice locale={locale} deferUpdate={deferPwaUpdate} />

      {/* DEV-only Timezone & Gameplay Debugger (lazy loaded, stripped in production build!) */}
      {DevTimezonePanel && (
        <Suspense fallback={null}>
          <DevTimezonePanel
            catchDebugShowHitboxes={catchDebugShowHitboxes}
            catchForcedSeed={catchForcedSeed}
            onSetCatchDebug={(patch) => {
              if (patch.showHitboxes !== undefined) setCatchDebugShowHitboxes(patch.showHitboxes);
              if (patch.forcedSeed !== undefined) setCatchForcedSeed(patch.forcedSeed);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

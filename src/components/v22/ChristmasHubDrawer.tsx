import React, { useEffect, useMemo, useState } from 'react';
import '@/styles/christmas.css';
import { getPartnerId, PLAYERS } from '@/data/config';
import { getV22AssetUrl } from '@/data/v22/assets';
import { CHRISTMAS_SEASON_TITLE } from '@/data/v22/christmas';
import { V22_CONFIG } from '@/data/v22/config';
import { MEMORY_LIST } from '@/data/v22/album';
import { formatStampLine } from '@/game/v2/format';
import {
  getStockingUnreadCount,
  getVisibleSecretGifts,
  isSeasonActive,
  isSeasonEnded,
  isSeasonStarted,
  getDeterministicPetEgg,
} from '@/game/v22/christmasEngine';
import { isGoodOwned } from '@/game/v22/goodsEngine';
import { getBasketLocalDate, getLocalTimeSnapshot } from '@/services/time/gameClock';
import { useGameStore } from '@/stores/useGameStore';
import { pickText } from '@/i18n';
import { ChristmasTreePanel } from '@/components/v22/ChristmasTreePanel';
import { SecretGiftPanel } from '@/components/v22/SecretGiftPanel';
import { StockingsPanel } from '@/components/v22/StockingsPanel';
import { FestiveKitchenPanel } from '@/components/v22/FestiveKitchenPanel';
import { MemoryAlbumPanel } from '@/components/v22/MemoryAlbumPanel';
import type {
  Locale,
  PlayerId,
  RoomSnapshot,
  V22ErrorKey,
} from '@/types/game';

export type ChristmasTab = 'tree' | 'gifts' | 'stockings' | 'kitchen' | 'album' | 'eggs';

export interface ChristmasHubDrawerProps {
  initialTab?: ChristmasTab;
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  bothOnline: boolean;
  onOpenCatchGame: () => void;
  onClose: () => void;
}

function formatErrorText(errorKey: V22ErrorKey | undefined, locale: Locale): string {
  switch (errorKey) {
    case 'error.seasonAlreadyStarted':
      return pickText({ 'zh-CN': '圣诞季已经开启啦。', 'es-CL': 'La temporada ya comenzó.' }, locale);
    case 'error.seasonNotStarted':
      return pickText({ 'zh-CN': '先开启圣诞季再试试吧。', 'es-CL': 'Primero comienza la temporada.' }, locale);
    case 'error.seasonEnded':
      return pickText({ 'zh-CN': '本季活动已收官啦。', 'es-CL': 'La temporada ya terminó.' }, locale);
    case 'error.noStarsToHang':
      return pickText({ 'zh-CN': '暂时没有待挂的小星星。', 'es-CL': 'No hay estrellas pendientes por colgar.' }, locale);
    case 'error.treeNotReadyToLight':
      return pickText({ 'zh-CN': '需要挂满 20 颗星星才能点亮哦。', 'es-CL': 'Faltan estrellas para llegar a 20.' }, locale);
    case 'error.treeAlreadyLit':
      return pickText({ 'zh-CN': '圣诞树已经点亮啦。', 'es-CL': 'El árbol ya está encendido.' }, locale);
    case 'error.giftAlreadySent':
      return pickText({ 'zh-CN': '本季你已经寄出过一份秘密礼盒啦。', 'es-CL': 'Ya enviaste tu regalo secreto esta temporada.' }, locale);
    case 'error.giftNotConfirmed':
      return pickText({ 'zh-CN': '请先确认封盒送出。', 'es-CL': 'Confirma antes de cerrar el regalo.' }, locale);
    case 'error.giftAlreadyOpened':
      return pickText({ 'zh-CN': '这份礼盒已经拆开过了。', 'es-CL': 'Este regalo ya fue abierto.' }, locale);
    case 'error.giftNotYours':
      return pickText({ 'zh-CN': '这一份是留给 TA 的哦。', 'es-CL': 'Este detalle es para tu pareja.' }, locale);
    case 'error.stockingDailyLimit':
      return pickText({ 'zh-CN': '今天已经塞过圣诞袜啦，明天再来。', 'es-CL': 'Ya dejaste un detalle hoy.' }, locale);
    case 'error.stockingEggClaimed':
      return pickText({ 'zh-CN': '今天的宠物彩蛋已经拆过啦。', 'es-CL': 'Ya abriste la sorpresa de hoy.' }, locale);
    case 'error.festiveStarterClaimed':
      return pickText({ 'zh-CN': '新手免费礼包已经领过啦。', 'es-CL': 'Ya reclamaste el kit inicial.' }, locale);
    case 'error.festiveDailyClaimed':
      return pickText({ 'zh-CN': '今天的免费材料已经领过啦。', 'es-CL': 'Ya reclamaste el material diario.' }, locale);
    case 'error.festiveMaterialLow':
      return pickText({ 'zh-CN': '节日材料不够了，可以先领礼包或用富余食材兑换。', 'es-CL': 'Faltan materiales festivos.' }, locale);
    case 'error.notEnoughIngredients':
      return pickText({ 'zh-CN': '冰箱里的食材数量不够。', 'es-CL': 'No hay suficientes ingredientes.' }, locale);
    case 'error.orderImpactWarning':
      return pickText({ 'zh-CN': '选中的食材正在被未完成点单使用，请确认后再兑换。', 'es-CL': 'Estos ingredientes están en un pedido abierto.' }, locale);
    case 'error.dishAlreadyUsed':
    case 'error.dishUnavailable':
      return pickText({ 'zh-CN': '这份料理已经使用或不可用啦。', 'es-CL': 'Este plato ya fue usado.' }, locale);
    case 'error.mugSlotOccupied':
      return pickText({ 'zh-CN': 'TA 的马克杯里还有未喝完的饮品。', 'es-CL': 'El tazón de tu pareja ya tiene bebida.' }, locale);
    case 'error.goodNotOwned':
      return pickText({ 'zh-CN': '先拥有双人马克杯再倒入杯中吧。', 'es-CL': 'Necesitas el par de tazones.' }, locale);
    case 'error.dinnerPartTaken':
      return pickText({ 'zh-CN': '这一半已经有人准备好了。', 'es-CL': 'Esta parte ya está lista.' }, locale);
    case 'error.dinnerSameSeatPrep':
      return pickText({ 'zh-CN': '另一半留给 TA 来准备吧。', 'es-CL': 'La otra mitad la prepara tu pareja.' }, locale);
    case 'error.dinnerAlreadyEnjoyed':
      return pickText({ 'zh-CN': '你已经享用过这一份圣诞大餐啦。', 'es-CL': 'Ya disfrutaste tu parte de la cena.' }, locale);
    case 'error.dinnerNotReady':
      return pickText({ 'zh-CN': '等主菜与甜点饮品都备齐后再开席吧。', 'es-CL': 'Aún falta la otra parte de la cena.' }, locale);
    case 'error.cloudV22Unsupported':
      return pickText({ 'zh-CN': '当前模式暂不支持该节日操作。', 'es-CL': 'Esta función aún no está disponible en este modo.' }, locale);
    default:
      return pickText({ 'zh-CN': '操作没能完成，请稍后再试。', 'es-CL': 'No se pudo completar, intenta de nuevo.' }, locale);
  }
}

function formatRemainingTime(endsAt: number, nowMs: number, locale: Locale): string {
  const diff = Math.max(0, endsAt - nowMs);
  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return pickText(
      { 'zh-CN': `剩余 ${days} 天 ${hours} 小时`, 'es-CL': `Quedan ${days} d ${hours} h` },
      locale
    );
  }
  return pickText(
    { 'zh-CN': `剩余 ${hours} 小时 ${mins} 分钟`, 'es-CL': `Quedan ${hours} h ${mins} min` },
    locale
  );
}

interface ActiveFx {
  key: number;
  kind: 'snow' | 'jacaranda_petals' | 'tree_light';
  label: string;
}

const FX_PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  left: ((i * 37 + 9) % 94) + 2,
  delay: (i % 6) * 0.18,
  duration: 2.3 + (i % 5) * 0.32,
  size: 5 + (i % 4) * 2.5,
}));

export const ChristmasHubDrawer: React.FC<ChristmasHubDrawerProps> = ({
  initialTab = 'tree',
  snapshot,
  seat,
  locale,
  nowMs,
  bothOnline,
  onOpenCatchGame,
  onClose,
}) => {
  const [tab, setTab] = useState<ChristmasTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [activeFx, setActiveFx] = useState<ActiveFx | null>(null);

  const pushToast = useGameStore((s) => s.pushToast);
  const startChristmasSeason = useGameStore((s) => s.startChristmasSeason);
  const joinChristmasSeason = useGameStore((s) => s.joinChristmasSeason);
  const setChristmasVisualEnabled = useGameStore((s) => s.setChristmasVisualEnabled);
  const hangTreeStars = useGameStore((s) => s.hangTreeStars);
  const lightChristmasTree = useGameStore((s) => s.lightChristmasTree);
  const replayTreeLight = useGameStore((s) => s.replayTreeLight);
  const saveSecretGiftDraft = useGameStore((s) => s.saveSecretGiftDraft);
  const sendSecretGift = useGameStore((s) => s.sendSecretGift);
  const openSecretGift = useGameStore((s) => s.openSecretGift);
  const replyAndPlaceSecretGift = useGameStore((s) => s.replyAndPlaceSecretGift);
  const sendStockingItem = useGameStore((s) => s.sendStockingItem);
  const claimStockingItem = useGameStore((s) => s.claimStockingItem);
  const claimPetStockingEgg = useGameStore((s) => s.claimPetStockingEgg);
  const claimFestiveStarterPack = useGameStore((s) => s.claimFestiveStarterPack);
  const claimFestiveDailyPack = useGameStore((s) => s.claimFestiveDailyPack);
  const exchangeSurplusForFestiveMaterial = useGameStore(
    (s) => s.exchangeSurplusForFestiveMaterial
  );
  const cookFestiveDish = useGameStore((s) => s.cookFestiveDish);
  const consumeFestiveDish = useGameStore((s) => s.consumeFestiveDish);
  const prepareFestiveDinnerPart = useGameStore((s) => s.prepareFestiveDinnerPart);
  const enjoyFestiveDinner = useGameStore((s) => s.enjoyFestiveDinner);
  const stampMemory = useGameStore((s) => s.stampMemory);
  const sendWeatherEffect = useGameStore((s) => s.sendWeatherEffect);
  const consumeWeatherEffect = useGameStore((s) => s.consumeWeatherEffect);
  const replayWeatherEffect = useGameStore((s) => s.replayWeatherEffect);
  const sendMugDrink = useGameStore((s) => s.sendMugDrink);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!activeFx) return;
    const timer = window.setTimeout(() => setActiveFx(null), 3200);
    return () => window.clearTimeout(timer);
  }, [activeFx]);

  const triggerFx = (kind: ActiveFx['kind'], label: string) => {
    setActiveFx({ key: Date.now(), kind, label });
  };

  const started = isSeasonStarted(snapshot);
  const active = isSeasonActive(snapshot, nowMs);
  const ended = isSeasonEnded(snapshot, nowMs);
  const partner = getPartnerId(seat);
  const partnerName = pickText(PLAYERS[partner].shortLabel, locale);

  const hasJoined = snapshot.christmas.tree.ledger.some(
    (entry) => entry.kind === 'join' && entry.seat === seat
  );
  const visualOn = snapshot.christmas.visualEnabled[seat] ?? true;

  const dayNumber =
    snapshot.christmas.startedAt !== null
      ? Math.min(14, Math.max(1, Math.floor((nowMs - snapshot.christmas.startedAt) / (24 * 3600 * 1000)) + 1))
      : 1;

  // Tab indicators
  const unhungStars = Math.max(0, snapshot.christmas.tree.earnedStars - snapshot.christmas.tree.hungStars);
  const readyToLight =
    snapshot.christmas.tree.hungStars >= V22_CONFIG.christmas.treeMaxStars &&
    snapshot.christmas.tree.litAt === null;

  const unreadGiftForMe = useMemo(
    () =>
      getVisibleSecretGifts(snapshot).some(
        (g) => g.recipient === seat && g.isUnopened
      ),
    [snapshot, seat]
  );

  const unreadStockingCount = getStockingUnreadCount(snapshot, seat);
  const petEgg = useMemo(() => getDeterministicPetEgg(snapshot, seat, nowMs), [snapshot, seat, nowMs]);
  const hasUnclaimedEgg = Boolean(petEgg && !petEgg.claimed);

  const todayKey = getBasketLocalDate(seat, nowMs);
  const kitchenReadyDot =
    (active &&
      (!snapshot.christmas.starterPackClaimed[seat] ||
        snapshot.christmas.dailyPackClaimedDay[seat] !== todayKey)) ||
    Boolean(snapshot.christmas.dinner?.readyAt && snapshot.christmas.dinner.enjoyedBy[seat] === null);

  const albumUnlockedCount = MEMORY_LIST.filter((m) => Boolean(snapshot.christmas.album[m.id])).length;

  const incomingWeather = useMemo(
    () =>
      snapshot.christmas.weatherEffects
        .filter((e) => e.toSeat === seat)
        .sort((a, b) => b.createdAt - a.createdAt),
    [snapshot.christmas.weatherEffects, seat]
  );
  const sentWeatherCount = useMemo(
    () => snapshot.christmas.weatherEffects.filter((e) => e.fromSeat === seat).length,
    [snapshot.christmas.weatherEffects, seat]
  );
  const unreadWeatherCount = incomingWeather.filter((e) => e.consumedAt === null).length;

  const santaNote = snapshot.christmas.santaNotes[seat] ?? null;
  const viewerLocal = useMemo(() => getLocalTimeSnapshot(seat, nowMs), [seat, nowMs]);
  const isLocalChristmasEve =
    viewerLocal.month === V22_CONFIG.christmas.christmasEveMonth &&
    viewerLocal.day === V22_CONFIG.christmas.christmasEveDay;

  const ownsGlobe = isGoodOwned(snapshot, 'home_andes_globe');
  const ownsMug = isGoodOwned(snapshot, 'home_mug_pair');

  const handleStartSeason = async () => {
    setBusy(true);
    try {
      const res = await startChristmasSeason();
      if (res.ok) {
        pushToast(
          pickText(
            {
              'zh-CN': '我们的第一个圣诞季开始啦！已获得 3 颗迎新小星星，并永久解锁《圣诞接礼物》。',
              'es-CL': '¡Comenzó nuestra Navidad! Ganaste 3 estrellas y el juego Atrapa los regalos para siempre.',
            },
            locale
          ),
          'celebrate'
        );
      } else {
        pushToast(formatErrorText(res.errorKey, locale), 'gentle');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSeason = async () => {
    setBusy(true);
    try {
      const res = await joinChristmasSeason();
      if (res.ok) {
        const gained = res.data?.starsAwarded ?? 0;
        pushToast(
          pickText(
            {
              'zh-CN': gained > 0 ? `欢迎加入！收获 ${gained} 颗小星星。` : '已经加入过本次圣诞季啦。',
              'es-CL': gained > 0 ? `¡Bienvenido! Sumaste ${gained} estrellas.` : 'Ya te habías unido.',
            },
            locale
          ),
          'celebrate'
        );
      } else {
        pushToast(formatErrorText(res.errorKey, locale), 'gentle');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendWeather = async (kind: 'snow' | 'jacaranda_petals') => {
    setBusy(true);
    try {
      const res = await sendWeatherEffect(kind, 'festival_hub');
      if (res.ok) {
        triggerFx(
          kind,
          kind === 'snow'
            ? pickText({ 'zh-CN': '一阵上海小雪已寄往圣地亚哥 ❄', 'es-CL': 'Nieve enviada rumbo a Santiago ❄' }, locale)
            : pickText({ 'zh-CN': '一阵蓝花楹花瓣已寄往上海', 'es-CL': 'Pétalos de jacarandá enviados a Shanghái' }, locale)
        );
      } else {
        pushToast(formatErrorText(res.errorKey, locale), 'gentle');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConsumeWeather = async (effectId: string, kind: 'snow' | 'jacaranda_petals') => {
    const res = await consumeWeatherEffect(effectId);
    if (res.ok) {
      triggerFx(
        kind,
        kind === 'snow'
          ? pickText({ 'zh-CN': '接住了一阵从上海飘来的雪', 'es-CL': '¡Llegó nieve desde Shanghái!' }, locale)
          : pickText({ 'zh-CN': '接住了一阵圣地亚哥的蓝花楹花瓣', 'es-CL': '¡Llegaron pétalos de jacarandá!' }, locale)
      );
    } else {
      pushToast(formatErrorText(res.errorKey, locale), 'gentle');
    }
  };

  const handleReplayWeather = async (effectId: string, kind: 'snow' | 'jacaranda_petals') => {
    const res = await replayWeatherEffect(effectId);
    if (res.ok) {
      triggerFx(
        kind,
        kind === 'snow'
          ? pickText({ 'zh-CN': '重播：温柔小雪飘落', 'es-CL': 'Repetición: nieve suave' }, locale)
          : pickText({ 'zh-CN': '重播：紫蓝花瓣轻飘', 'es-CL': 'Repetición: pétalos de jacarandá' }, locale)
      );
    }
  };

  const handleReplayLight = async () => {
    await replayTreeLight();
    triggerFx(
      'tree_light',
      pickText({ 'zh-CN': '重播圣诞树点亮光影 ✨', 'es-CL': 'Repetición de luces del árbol ✨' }, locale)
    );
  };

  const notifyOnError = <T extends { ok: boolean; errorKey?: V22ErrorKey }>(res: T): T => {
    if (!res.ok && res.errorKey !== 'error.orderImpactWarning') {
      pushToast(formatErrorText(res.errorKey, locale), 'gentle');
    }
    return res;
  };

  const tabs: Array<{ id: ChristmasTab; label: string; badge?: number; dot?: boolean }> = [
    {
      id: 'tree',
      label: pickText({ 'zh-CN': '圣诞树', 'es-CL': 'Árbol' }, locale),
      badge: unhungStars > 0 ? unhungStars : undefined,
      dot: readyToLight,
    },
    {
      id: 'gifts',
      label: pickText({ 'zh-CN': '秘密礼物', 'es-CL': 'Regalos' }, locale),
      dot: unreadGiftForMe,
    },
    {
      id: 'stockings',
      label: pickText({ 'zh-CN': '圣诞袜', 'es-CL': 'Botas' }, locale),
      badge: unreadStockingCount > 0 ? unreadStockingCount : undefined,
      dot: hasUnclaimedEgg,
    },
    {
      id: 'kitchen',
      label: pickText({ 'zh-CN': '节日厨房', 'es-CL': 'Cocina' }, locale),
      dot: kitchenReadyDot,
    },
    {
      id: 'album',
      label: pickText({ 'zh-CN': `相册 ${albumUnlockedCount}/8`, 'es-CL': `Álbum ${albumUnlockedCount}/8` }, locale),
    },
    {
      id: 'eggs',
      label: pickText({ 'zh-CN': '彩蛋', 'es-CL': 'Sorpresas' }, locale),
      dot: unreadWeatherCount > 0 || Boolean(santaNote && santaNote.readAt === null),
    },
  ];

  return (
    <div
      className="xmas-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={pickText(CHRISTMAS_SEASON_TITLE, locale)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="xmas-sheet">
        {/* Header */}
        <div className="xmas-header">
          <div className="xmas-header-main">
            <div className="xmas-title-row">
              <img src={getV22AssetUrl('winter_wreath')} alt="" className="xmas-wreath-icon" />
              <h2 className="xmas-title">{pickText(CHRISTMAS_SEASON_TITLE, locale)}</h2>
            </div>
            <p className="xmas-subtitle">
              {pickText(
                {
                  'zh-CN': '上海冬夜 × 圣地亚哥夏夜 · 双半球圣诞季',
                  'es-CL': 'Invierno en Shanghái × Verano en Santiago',
                },
                locale
              )}
            </p>
          </div>
          <button type="button" className="xmas-close-btn" onClick={onClose}>
            {pickText({ 'zh-CN': '收起', 'es-CL': 'Cerrar' }, locale)}
          </button>
        </div>

        {/* Lifecycle strip once started */}
        {started && (
          <div className="xmas-meta-strip">
            {active && snapshot.christmas.endsAt !== null && (
              <>
                <span className="xmas-pill pine">
                  {pickText({ 'zh-CN': `第 ${dayNumber}/14 天`, 'es-CL': `Día ${dayNumber}/14` }, locale)}
                </span>
                <span className="xmas-pill gold">
                  {formatRemainingTime(snapshot.christmas.endsAt, nowMs, locale)}
                </span>
              </>
            )}

            {ended && (
              <span className="xmas-pill cranberry">
                {pickText({ 'zh-CN': '本季已收官 · 永久纪念开放中', 'es-CL': 'Temporada finalizada · recuerdos abiertos' }, locale)}
              </span>
            )}

            <button
              type="button"
              className="xmas-cartridge-btn"
              onClick={onOpenCatchGame}
            >
              <img src={getV22AssetUrl('catch_cartridge')} alt="" />
              <span>{pickText({ 'zh-CN': '圣诞接礼物', 'es-CL': 'Atrapa los regalos' }, locale)}</span>
            </button>

            {active && !hasJoined && (
              <button
                type="button"
                className="xmas-btn gold sm"
                disabled={busy}
                onClick={() => void handleJoinSeason()}
              >
                {pickText({ 'zh-CN': '加入圣诞季（+3★）', 'es-CL': 'Unirme (+3★)' }, locale)}
              </button>
            )}

            <div className="xmas-toggle-row">
              <button
                type="button"
                className={`xmas-toggle-btn ${visualOn ? 'on' : ''}`}
                onClick={() => void setChristmasVisualEnabled(!visualOn)}
              >
                {visualOn
                  ? pickText({ 'zh-CN': '我的画面：显示节日装扮', 'es-CL': 'Mi vista: adornos visibles' }, locale)
                  : pickText({ 'zh-CN': '我的画面：保持日常装扮', 'es-CL': 'Mi vista: adornos ocultos' }, locale)}
              </button>
              <span className="xmas-toggle-hint">
                {pickText(
                  {
                    'zh-CN': `仅影响你自己的画面，不影响 ${partnerName} 与共同进度`,
                    'es-CL': `Solo cambia tu pantalla; no afecta a ${partnerName}`,
                  },
                  locale
                )}
              </span>
            </div>
          </div>
        )}

        {/* Before start: explicit cover card (never auto-starts!) */}
        {!started ? (
          <div className="xmas-body">
            <div className="xmas-cover">
              <div className="xmas-cover-art">
                <img src={getV22AssetUrl('sock_cn_full')} alt="" className="xmas-cover-sock" />
                <img src={getV22AssetUrl('winter_tree_1')} alt="" className="xmas-cover-tree" />
                <img src={getV22AssetUrl('sock_cl_full')} alt="" className="xmas-cover-sock" />
              </div>
              <h3 className="xmas-cover-title">{pickText(CHRISTMAS_SEASON_TITLE, locale)}</h3>
              <p className="xmas-cover-desc">
                {pickText(
                  {
                    'zh-CN': '上海正吹着冷冷的冬风，圣地亚哥却是暖融融的夏夜。准备好一起装扮共同的圣诞树、互寄秘密礼盒、在圣诞袜里塞小纸条、做双半球圣诞大餐了吗？',
                    'es-CL': 'Mientras Shanghái abraza el invierno, Santiago vive noches tibias de verano. ¿Comenzamos a adornar el árbol, intercambiar regalos secretos y compartir la cena juntos?',
                  },
                  locale
                )}
              </p>
              <div className="xmas-cover-highlights">
                <span className="xmas-pill pine">
                  {pickText({ 'zh-CN': '共 14 天 · 20 颗星点亮', 'es-CL': '14 días · 20 estrellas' }, locale)}
                </span>
                <span className="xmas-pill cranberry">
                  {pickText({ 'zh-CN': '秘密礼盒 + 圣诞袜队列', 'es-CL': 'Regalos y botas' }, locale)}
                </span>
                <span className="xmas-pill mint">
                  {pickText({ 'zh-CN': '永久解锁《圣诞接礼物》', 'es-CL': 'Juego permanente' }, locale)}
                </span>
              </div>
              <button
                type="button"
                className="xmas-btn primary"
                style={{ padding: '11px 22px', fontSize: 14.5 }}
                disabled={busy}
                onClick={() => void handleStartSeason()}
              >
                {pickText(
                  { 'zh-CN': '开启我们的圣诞季', 'es-CL': 'Comenzar nuestra Navidad' },
                  locale
                )}
              </button>
              <div className="xmas-small-muted">
                {pickText(
                  {
                    'zh-CN': '由你亲手点击后才会正式计时；未开启时小屋保持日常模样。开启后就算没有掌机也能直接玩《圣诞接礼物》。',
                    'es-CL': 'Solo comienza cuando tú lo decides. Al iniciarlo podrás jugar Atrapa los regalos incluso sin la consola.',
                  },
                  locale
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation tabs */}
            <nav className="xmas-tabs" aria-label={pickText({ 'zh-CN': '圣诞活动分区', 'es-CL': 'Secciones de Navidad' }, locale)}>
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`xmas-tab ${tab === item.id ? 'active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined ? (
                    <span className="xmas-tab-badge">{item.badge}</span>
                  ) : item.dot ? (
                    <span className="xmas-tab-dot" aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </nav>

            {/* Body */}
            <div className="xmas-body">
              {ended && (
                <div className="xmas-banner warn">
                  {pickText(
                    {
                      'zh-CN': '本季 14 天活动已温柔收官：新星星、每日塞袜子与免费材料包已停止发放，但未拆礼物与圣诞袜、点亮与欣赏圣诞树、回忆相册、《圣诞接礼物》以及用富余食材制作已解锁料理都会永久开放。',
                      'es-CL': 'Terminaron los 14 días de la temporada: ya no se suman nuevas estrellas ni envíos diarios, pero los regalos pendientes, botas, árbol, álbum, minijuego y recetas desbloqueadas siguen abiertos para siempre.',
                    },
                    locale
                  )}
                </div>
              )}

              {tab === 'tree' && (
                <ChristmasTreePanel
                  snapshot={snapshot}
                  seat={seat}
                  locale={locale}
                  nowMs={nowMs}
                  bothOnline={bothOnline}
                  onHangStars={async (count) => {
                    const res = notifyOnError(await hangTreeStars(count));
                    if (res.ok && res.data && res.data.hungNow > 0) {
                      pushToast(
                        pickText(
                          {
                            'zh-CN': `已把 ${res.data.hungNow} 颗星星挂上圣诞树！`,
                            'es-CL': `¡Colgaste ${res.data.hungNow} estrellas en el árbol!`,
                          },
                          locale
                        ),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onLightTree={async (mode) => {
                    const res = notifyOnError(await lightChristmasTree(mode));
                    if (res.ok) {
                      if (res.data?.lit) {
                        triggerFx(
                          'tree_light',
                          pickText({ 'zh-CN': '圣诞树点亮啦！已收入永久相册', 'es-CL': '¡El árbol se encendió!' }, locale)
                        );
                      } else if (mode === 'leave_for_partner') {
                        pushToast(
                          pickText({ 'zh-CN': `已把点亮时刻留给 ${partnerName}。`, 'es-CL': `Le dejaste el encendido a ${partnerName}.` }, locale),
                          'warm'
                        );
                      } else if (mode === 'wait_both_online') {
                        pushToast(
                          pickText({ 'zh-CN': '已开启等待两人同时在线一起点亮。', 'es-CL': 'Esperando a que ambos estén en línea.' }, locale),
                          'warm'
                        );
                      }
                    }
                    return res;
                  }}
                  onReplayLight={handleReplayLight}
                />
              )}

              {tab === 'gifts' && (
                <SecretGiftPanel
                  snapshot={snapshot}
                  seat={seat}
                  locale={locale}
                  nowMs={nowMs}
                  onSaveDraft={async (draft) => {
                    await saveSecretGiftDraft(draft);
                    pushToast(
                      pickText({ 'zh-CN': '草稿已存好，安心慢慢写。', 'es-CL': 'Borrador guardado.' }, locale),
                      'warm'
                    );
                  }}
                  onSendGift={async (payload) => {
                    const res = notifyOnError(await sendSecretGift(payload));
                    if (res.ok) {
                      pushToast(
                        pickText(
                          { 'zh-CN': '礼盒已封好放进树下！获得 2 颗星星。', 'es-CL': '¡Regalo bajo el árbol! Sumaste 2 estrellas.' },
                          locale
                        ),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onOpenGift={async (giftId) => {
                    const res = notifyOnError(await openSecretGift(giftId));
                    if (res.ok) {
                      pushToast(
                        pickText(
                          { 'zh-CN': '礼盒打开啦！收获 2 颗星星与一张新回忆。', 'es-CL': '¡Abriste el regalo! +2 estrellas y un recuerdo.' },
                          locale
                        ),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onReplyAndPlace={async (giftId, opts) => {
                    const res = notifyOnError(await replyAndPlaceSecretGift(giftId, opts));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '回复已留好，礼盒摆回圣诞树下啦。', 'es-CL': 'Respuesta guardada bajo el árbol.' }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                />
              )}

              {tab === 'stockings' && (
                <StockingsPanel
                  snapshot={snapshot}
                  seat={seat}
                  locale={locale}
                  nowMs={nowMs}
                  onSendStocking={async (payload) => {
                    const res = notifyOnError(await sendStockingItem(payload));
                    if (res.ok) {
                      pushToast(
                        pickText(
                          { 'zh-CN': `小惊喜已放进 ${partnerName} 的圣诞袜！`, 'es-CL': `¡Detalle dejado en la bota de ${partnerName}!` },
                          locale
                        ),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onClaimStocking={async (itemId) => {
                    const res = notifyOnError(await claimStockingItem(itemId));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '收下这一份小袜子礼物啦！', 'es-CL': '¡Recibiste el detalle de la bota!' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onClaimPetEgg={async () => {
                    const res = notifyOnError(await claimPetStockingEgg());
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '拆开宠物小彩蛋啦！', 'es-CL': '¡Abriste la sorpresa de la mascota!' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                />
              )}

              {tab === 'kitchen' && (
                <FestiveKitchenPanel
                  snapshot={snapshot}
                  seat={seat}
                  locale={locale}
                  nowMs={nowMs}
                  onClaimStarter={async () => {
                    const res = notifyOnError(await claimFestiveStarterPack());
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '领到 5 份免费节日材料！', 'es-CL': '¡Recibiste 5 materiales festivos!' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onClaimDaily={async () => {
                    const res = notifyOnError(await claimFestiveDailyPack());
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '领到今日 1 份免费节日材料！', 'es-CL': '¡Recibiste 1 material diario!' }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onExchangeSurplus={async (ings, confirm) => {
                    const res = notifyOnError(await exchangeSurplusForFestiveMaterial(ings, confirm));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '成功兑换 1 份节日材料。', 'es-CL': 'Canjeaste 1 material festivo.' }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onCookDish={async (recipeId) => {
                    const res = notifyOnError(await cookFestiveDish(recipeId));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '热乎乎的节日料理出锅啦！', 'es-CL': '¡Tu plato navideño está listo!' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onConsumeDish={async (dishId, mode, note) => {
                    const res = notifyOnError(await consumeFestiveDish(dishId, mode, note));
                    if (res.ok) {
                      pushToast(
                        mode === 'eat'
                          ? pickText({ 'zh-CN': '好好吃，暖到心里啦！', 'es-CL': '¡Qué rico estuvo!' }, locale)
                          : pickText({ 'zh-CN': `已留好给 ${partnerName} 啦。`, 'es-CL': `Guardado para ${partnerName}.` }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onSendStocking={async (payload) => {
                    const res = notifyOnError(await sendStockingItem(payload));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': `已把料理放进 ${partnerName} 的圣诞袜！`, 'es-CL': `¡Plato dejado en la bota de ${partnerName}!` }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                  onSendMugDrink={async (drinkId, opts) => {
                    const res = notifyOnError(await sendMugDrink(drinkId, opts));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': `已倒进 ${partnerName} 的马克杯里啦！`, 'es-CL': `¡Servido en el tazón de ${partnerName}!` }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onPrepareDinnerPart={async (part) => {
                    const res = notifyOnError(await prepareFestiveDinnerPart(part));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '双半球圣诞大餐又近一步啦！', 'es-CL': '¡La cena compartida va tomando forma!' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                  onEnjoyDinner={async () => {
                    const res = notifyOnError(await enjoyFestiveDinner());
                    if (res.ok) {
                      pushToast(
                        res.data?.completedBoth
                          ? pickText({ 'zh-CN': '两人都享用了圣诞大餐，解锁「双人晚餐纪念」！', 'es-CL': '¡Ambos disfrutaron la cena! Nuevo recuerdo guardado.' }, locale)
                          : pickText({ 'zh-CN': '美味的圣诞大餐！等另一位也来入席吧。', 'es-CL': '¡Qué cena tan rica! Falta tu pareja.' }, locale),
                        'celebrate'
                      );
                    }
                    return res;
                  }}
                />
              )}

              {tab === 'album' && (
                <MemoryAlbumPanel
                  snapshot={snapshot}
                  seat={seat}
                  locale={locale}
                  onStampMemory={async (memoryId, stampId) => {
                    const res = notifyOnError(await stampMemory(memoryId, stampId));
                    if (res.ok) {
                      pushToast(
                        pickText({ 'zh-CN': '节日小印章已盖好。', 'es-CL': 'Sello guardado.' }, locale),
                        'warm'
                      );
                    }
                    return res;
                  }}
                />
              )}

              {tab === 'eggs' && (
                <>
                  {/* Dual-star shimmer status */}
                  <div className="xmas-card">
                    <div className="xmas-row between">
                      <h3 className="xmas-card-title">
                        {pickText({ 'zh-CN': '双星同亮状态', 'es-CL': 'Estrellas sincronizadas' }, locale)}
                      </h3>
                      <span className={`xmas-pill ${bothOnline ? 'gold' : ''}`}>
                        {bothOnline
                          ? pickText({ 'zh-CN': '此刻同在 ✦✦', 'es-CL': 'Ambos en línea ✦✦' }, locale)
                          : pickText({ 'zh-CN': '各自安静陪伴中', 'es-CL': 'En horarios distintos' }, locale)}
                      </span>
                    </div>
                    <p className="xmas-card-sub">
                      {pickText(
                        {
                          'zh-CN': `当上海与圣地亚哥两个不同席位同时在线时，两颗小星会一起闪烁（已记录 ${snapshot.christmas.dualStarShimmerCount} 次）。`,
                          'es-CL': `Cuando Shanghái y Santiago están en línea al mismo tiempo, las dos estrellas brillan juntas (${snapshot.christmas.dualStarShimmerCount} veces).`,
                        },
                        locale
                      )}
                    </p>
                    {snapshot.christmas.dualStarShimmerAt && (
                      <div className="xmas-small-muted">
                        {pickText({ 'zh-CN': '最近一次：', 'es-CL': 'Última vez: ' }, locale)}
                        {formatStampLine(snapshot.christmas.dualStarShimmerAt, locale)}
                      </div>
                    )}
                  </div>

                  {/* Send weather across hemispheres even without owning globe/drink */}
                  <div className="xmas-card">
                    <h3 className="xmas-card-title">
                      {pickText({ 'zh-CN': '跨半球寄一阵天气', 'es-CL': 'Enviar clima entre hemisferios' }, locale)}
                    </h3>
                    <p className="xmas-card-sub">
                      {pickText(
                        {
                          'zh-CN': '就算还没有集齐雪景球或特饮杯，也可以直接从这里把上海的雪和圣地亚哥的蓝花楹花瓣寄给对方。',
                          'es-CL': 'Incluso sin tener la esfera ni la bebida especial, puedes enviar nieve o pétalos desde aquí.',
                        },
                        locale
                      )}
                    </p>

                    <div className="xmas-dinner-seats">
                      <div className="xmas-dinner-part">
                        <img
                          src={getV22AssetUrl('home_andes_globe')}
                          alt=""
                          style={{ width: 64, height: 64, objectFit: 'contain' }}
                        />
                        <strong style={{ fontSize: 13 }}>
                          {pickText({ 'zh-CN': '上海 → 圣地亚哥 · 小雪', 'es-CL': 'Shanghái → Santiago · Nieve' }, locale)}
                        </strong>
                        <div className="xmas-small-muted">
                          {ownsGlobe
                            ? pickText({ 'zh-CN': '已拥有安第斯雪景球', 'es-CL': 'Ya tienes la bola de nieve' }, locale)
                            : pickText({ 'zh-CN': '免道具直接寄出', 'es-CL': 'Disponible sin objeto' }, locale)}
                        </div>
                        <button
                          type="button"
                          className="xmas-btn primary sm"
                          disabled={busy || seat !== 'cn'}
                          onClick={() => void handleSendWeather('snow')}
                        >
                          {seat === 'cn'
                            ? pickText({ 'zh-CN': '寄一场雪', 'es-CL': 'Enviar nieve' }, locale)
                            : pickText({ 'zh-CN': '由上海席寄出', 'es-CL': 'Lo envía Shanghái' }, locale)}
                        </button>
                      </div>

                      <div className="xmas-dinner-part">
                        <img
                          src={getV22AssetUrl('home_mug_pair_cold')}
                          alt=""
                          style={{ width: 64, height: 64, objectFit: 'contain' }}
                        />
                        <strong style={{ fontSize: 13 }}>
                          {pickText({ 'zh-CN': '圣地亚哥 → 上海 · 蓝花楹', 'es-CL': 'Santiago → Shanghái · Jacarandá' }, locale)}
                        </strong>
                        <div className="xmas-small-muted">
                          {ownsMug
                            ? pickText({ 'zh-CN': '已拥有双人马克杯', 'es-CL': 'Ya tienes los tazones' }, locale)
                            : pickText({ 'zh-CN': '免道具直接寄出', 'es-CL': 'Disponible sin objeto' }, locale)}
                        </div>
                        <button
                          type="button"
                          className="xmas-btn mint sm"
                          disabled={busy || seat !== 'cl'}
                          onClick={() => void handleSendWeather('jacaranda_petals')}
                        >
                          {seat === 'cl'
                            ? pickText({ 'zh-CN': '寄一阵蓝花楹', 'es-CL': 'Enviar pétalos' }, locale)
                            : pickText({ 'zh-CN': '由圣地亚哥席寄出', 'es-CL': 'Lo envía Santiago' }, locale)}
                        </button>
                      </div>
                    </div>

                    {incomingWeather.length > 0 && (
                      <>
                        <hr className="xmas-divider" />
                        <div className="xmas-small-muted" style={{ fontWeight: 700 }}>
                          {pickText({ 'zh-CN': '收到的天气来信（可随时重播）', 'es-CL': 'Clima recibido (puedes repetirlo)' }, locale)}
                        </div>
                        <div className="xmas-note-list">
                          {incomingWeather.slice(0, 6).map((eff) => (
                            <div key={eff.id} className="xmas-dish-item">
                              <div className="xmas-row between">
                                <div>
                                  <strong style={{ fontSize: 12.5 }}>
                                    {eff.kind === 'snow'
                                      ? pickText({ 'zh-CN': '一场来自上海的小雪', 'es-CL': 'Nieve desde Shanghái' }, locale)
                                      : pickText({ 'zh-CN': '一阵来自圣地亚哥的蓝花楹', 'es-CL': 'Pétalos desde Santiago' }, locale)}
                                  </strong>
                                  <div className="xmas-small-muted">{formatStampLine(eff.createdAt, locale)}</div>
                                </div>
                                {eff.consumedAt === null ? (
                                  <button
                                    type="button"
                                    className="xmas-btn gold sm"
                                    onClick={() => void handleConsumeWeather(eff.id, eff.kind)}
                                  >
                                    {pickText({ 'zh-CN': '收下播放', 'es-CL': 'Abrir efecto' }, locale)}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="xmas-btn ghost sm"
                                    onClick={() => void handleReplayWeather(eff.id, eff.kind)}
                                  >
                                    {pickText({ 'zh-CN': '重播', 'es-CL': 'Repetir' }, locale)}
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {sentWeatherCount > 0 && (
                      <div className="xmas-small-muted">
                        {pickText(
                          { 'zh-CN': `你已寄出 ${sentWeatherCount} 次跨半球天气。`, 'es-CL': `Has enviado ${sentWeatherCount} envíos de clima.` },
                          locale
                        )}
                      </div>
                    )}
                  </div>

                  {/* Tree light replay */}
                  <div className="xmas-card">
                    <div className="xmas-row between">
                      <div>
                        <h3 className="xmas-card-title">
                          {pickText({ 'zh-CN': '重播圣诞树点亮光影', 'es-CL': 'Repetir encendido del árbol' }, locale)}
                        </h3>
                        <p className="xmas-card-sub">
                          {snapshot.christmas.tree.litAt !== null
                            ? pickText({ 'zh-CN': '随时再次重温那束光，不会重复发放回忆。', 'es-CL': 'Vuelve a ver el brillo cuando quieras.' }, locale)
                            : pickText({ 'zh-CN': '挂满 20 颗星并点亮圣诞树后即可随时重播。', 'es-CL': 'Disponible después de encender el árbol.' }, locale)}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="xmas-btn gold sm"
                        disabled={snapshot.christmas.tree.litAt === null}
                        onClick={() => {
                          setTab('tree');
                          void handleReplayLight();
                        }}
                      >
                        {pickText({ 'zh-CN': '重播光影', 'es-CL': 'Ver de nuevo' }, locale)}
                      </button>
                    </div>
                  </div>

                  {/* Christmas Eve Santa note */}
                  <div className="xmas-card">
                    <h3 className="xmas-card-title">
                      {pickText({ 'zh-CN': '平安夜圣诞老人小纸条', 'es-CL': 'Nota de Nochebuena' }, locale)}
                    </h3>
                    {santaNote ? (
                      <div className="xmas-letter-card">
                        {pickText(santaNote.message, locale)}
                        <div className="xmas-small-muted" style={{ marginTop: 8 }}>
                          {santaNote.localDate}
                        </div>
                      </div>
                    ) : isLocalChristmasEve ? (
                      <div className="xmas-banner gold">
                        {pickText(
                          {
                            'zh-CN': '今天正是你这边的平安夜，圣诞老人正把小纸条放进窗台，稍后刷新就能看到啦。',
                            'es-CL': '¡Hoy es Nochebuena! Tu notita está en camino.',
                          },
                          locale
                        )}
                      </div>
                    ) : (
                      <p className="xmas-card-sub">
                        {pickText(
                          {
                            'zh-CN': `会在你这边的 12 月 24 日悄悄出现（当前日期：${viewerLocal.month} 月 ${viewerLocal.day} 日）。`,
                            'es-CL': `Aparecerá el 24 de diciembre según tu fecha local (hoy: ${viewerLocal.day}/${viewerLocal.month}).`,
                          },
                          locale
                        )}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* Ephemeral in-drawer weather / lighting FX overlay (disabled under reduced-motion) */}
        {activeFx && (
          <div key={activeFx.key} className="xmas-fx-layer" aria-live="polite">
            {activeFx.kind !== 'tree_light' &&
              FX_PARTICLES.map((p) => (
                <span
                  key={p.id}
                  className={activeFx.kind === 'snow' ? 'xmas-fx-flake' : 'xmas-fx-petal'}
                  style={{
                    left: `${p.left}%`,
                    width: activeFx.kind === 'snow' ? p.size : 10,
                    height: activeFx.kind === 'snow' ? p.size : 14,
                    animationDelay: `${p.delay}s`,
                    animationDuration: `${p.duration}s`,
                  }}
                />
              ))}
            {activeFx.kind === 'tree_light' && (
              <div className="xmas-tree-replay-burst" style={{ inset: 0 }} />
            )}
            <div className="xmas-fx-toast-pill">{activeFx.label}</div>
          </div>
        )}
      </div>
    </div>
  );
};

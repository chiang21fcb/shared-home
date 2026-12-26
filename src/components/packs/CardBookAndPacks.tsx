import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { getV22AssetUrl, isV22AssetId } from '@/data/v22/assets';
import { PLAYERS } from '@/data/config';
import { SERIES_1_BY_ID, SERIES_1_CARDS } from '@/data/v2Series';
import { countGraphemes, formatDualTimeStamp } from '@/game/v2/format';
import { getCardDefinition } from '@/game/v2/seriesState';
import { findSlotHoldingGood } from '@/game/v22/goodsEngine';
import { pickText, t } from '@/i18n';
import type {
  Locale,
  PlaceableGoodId,
  PlayerId,
  RoomSnapshot,
  SeriesCardId,
} from '@/types/game';

function resolveCardUrl(assetId: string): string {
  return isV22AssetId(assetId) ? getV22AssetUrl(assetId) : getAssetUrl(assetId);
}

function isPlaceableKind(kind: string): kind is 'home_good' | 'decor' {
  return kind === 'home_good' || kind === 'decor';
}

interface CardBaseProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
}

interface CardBookPanelProps extends CardBaseProps {
  onSetReview: (cardId: SeriesCardId, text: string) => Promise<void>;
  onOpenGoodsForCard?: (goodId: PlaceableGoodId) => void;
}

export const CardBookPanel: React.FC<CardBookPanelProps> = ({
  snapshot,
  seat,
  locale,
  onSetReview,
  onOpenGoodsForCard,
}) => {
  const [selected, setSelected] = useState<SeriesCardId | null>(null);
  const [reviewDraft, setReviewDraft] = useState('');
  const [saved, setSaved] = useState(false);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const ownedCount = snapshot.series.cards.filter((card) => card.ownedAt !== null).length;
  const pendingCount = snapshot.series.cards.filter(
    (card) => card.ownedAt === null && card.reservedPackId !== null
  ).length;
  const myReview = selected
    ? snapshot.series.reviews.find((r) => r.cardId === selected && r.author === seat)?.text ?? ''
    : '';
  const partnerReview = selected
    ? snapshot.series.reviews.find((r) => r.cardId === selected && r.author !== seat)?.text ?? ''
    : '';
  const selectedState = selected
    ? snapshot.series.cards.find((card) => card.cardId === selected)
    : undefined;
  const selectedPack = selectedState?.sourcePackId
    ? snapshot.packs.find((pack) => pack.id === selectedState.sourcePackId)
    : undefined;
  const selectedDefinition = selected ? getCardDefinition(selected) : null;
  const selectedTime = selectedState?.ownedAt ? formatDualTimeStamp(selectedState.ownedAt) : null;

  useEffect(() => {
    setReviewDraft(myReview);
    setSaved(false);
  }, [selected, myReview]);

  useEffect(() => {
    if (!selected) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      detailRef.current?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [selected]);

  const placedSlot =
    selectedDefinition && isPlaceableKind(selectedDefinition.kind)
      ? findSlotHoldingGood(snapshot, selectedDefinition.id as PlaceableGoodId)
      : null;

  return (
    <div className="cardbook-panel">
      <div className="cardbook-summary">
        <div className="cardbook-title">{t(locale, 'cards.title')}</div>
        <div className="cardbook-sub">{t(locale, 'cards.subtitle')}</div>
        <div className="cardbook-counts">
          <span>{t(locale, 'cards.remaining', { count: 16 - ownedCount })}</span>
          <span>{t(locale, 'cards.owned', { count: ownedCount })}</span>
          <span>{t(locale, 'cards.pending', { count: pendingCount })}</span>
        </div>
        {snapshot.series.extraCredits > 0 && (
          <div className="cardbook-extra">{t(locale, 'cards.extraCredits', { count: snapshot.series.extraCredits })}</div>
        )}
      </div>

      <div className="cardbook-grid">
        {SERIES_1_CARDS.map((card) => {
          const state = snapshot.series.cards.find((c) => c.cardId === card.id);
          const owned = state?.ownedAt !== null && state?.ownedAt !== undefined;
          const pending = Boolean(state?.reservedPackId) && !owned;
          const selectedNow = selected === card.id;
          const statePack = state?.reservedPackId
            ? snapshot.packs.find((pack) => pack.id === state.reservedPackId)
            : undefined;
          return (
            <button
              key={card.id}
              type="button"
              className={`cardbook-card ${owned ? 'owned' : pending ? 'pending' : 'locked'} ${card.rarity} ${selectedNow ? 'selected' : ''}`}
              onClick={() => {
                if (owned) setSelected(card.id);
              }}
              aria-label={owned ? pickText(card.name, locale) : t(locale, 'cards.locked')}
            >
              <span className="cardbook-thumb">
                {owned ? (
                  <img
                    src={resolveCardUrl(card.assetId)}
                    alt={pickText(card.name, locale)}
                    className={card.rarity === 'sparkle' ? 'sparkle' : ''}
                  />
                ) : pending ? (
                  <img src={getAssetUrl('pack_series1_antipode')} alt="" />
                ) : (
                  <span className="cardbook-question">?</span>
                )}
              </span>
              <span className="cardbook-name">
                {owned ? pickText(card.name, locale) : pending ? t(locale, 'cards.pendingShort') : '???'}
              </span>
              {owned && card.rarity === 'sparkle' && <span className="cardbook-rarity">{t(locale, 'cards.sparkle')}</span>}
              {pending && statePack && (
                <span className="cardbook-pending-seat">
                  {statePack.giver
                    ? t(locale, 'packs.giftedBy', { actor: pickText(PLAYERS[statePack.giver].shortLabel, locale) })
                    : pickText(PLAYERS[statePack.recipient].shortLabel, locale)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {selectedDefinition && selectedState && selectedTime && (
        <div className="story-card cardbook-detail" ref={detailRef}>
          <div className="cardbook-detail-head">
            <img
              src={resolveCardUrl(selectedDefinition.assetId)}
              alt={pickText(selectedDefinition.name, locale)}
              className={selectedDefinition.rarity === 'sparkle' ? 'sparkle' : ''}
            />
            <div>
              <div className="cardbook-detail-title">{pickText(selectedDefinition.name, locale)}</div>
              <div className="cardbook-detail-kind">
                {t(locale, `cards.kind.${selectedDefinition.kind}` as const)} · {t(locale, `cards.rarity.${selectedDefinition.rarity}` as const)}
              </div>
              <div className="cardbook-detail-meta">
                {selectedState.ownedBy
                  ? t(locale, 'cards.obtainedBy', {
                      actor: pickText(PLAYERS[selectedState.ownedBy].shortLabel, locale),
                    })
                  : ''}
                {selectedPack ? ` · ${pickText(
                  selectedPack.kind === 'welcome' ? { 'zh-CN': '迎新包', 'es-CL': 'Sobre de bienvenida' } : { 'zh-CN': '同心章兑换包', 'es-CL': 'Sobre de sellos' },
                  locale
                )}` : ''}
              </div>
              <div className="cardbook-detail-time">
                SHA {selectedTime.shaDate} {selectedTime.shaTime} · SCL {selectedTime.sclDate} {selectedTime.sclTime}
              </div>
            </div>
          </div>

          {selectedDefinition.kind === 'postcard' && (
            <div className="cardbook-review">
              <div className="cardbook-review-title">{t(locale, 'cards.reviewLabel')}</div>
              <div className="cardbook-reviews-existing">
                {myReview && <span>{pickText(PLAYERS[seat].shortLabel, locale)}：{myReview}</span>}
                {partnerReview && (
                  <span>
                    {pickText(PLAYERS[seat === 'cn' ? 'cl' : 'cn'].shortLabel, locale)}：{partnerReview}
                  </span>
                )}
              </div>
              <div className="cardbook-review-input">
                <input
                  type="text"
                  className="story-input"
                  value={reviewDraft}
                  onChange={(e) => {
                    setReviewDraft(e.target.value);
                    setSaved(false);
                  }}
                  placeholder={t(locale, 'cards.reviewPlaceholder')}
                />
                <button
                  type="button"
                  className="story-btn moss tiny"
                  onClick={async () => {
                    await onSetReview(selectedDefinition.id, reviewDraft);
                    setSaved(true);
                  }}
                >
                  {saved ? '✓ ' : ''}
                  {t(locale, 'cards.saveReview')}
                </button>
              </div>
              <div className="cardbook-hint">
                {Math.min(20, countGraphemes(reviewDraft.trim()))}/20 · {t(locale, 'cards.reviewNote')}
              </div>
            </div>
          )}

          {isPlaceableKind(selectedDefinition.kind) && (
            <div className="cardbook-equip">
              <div className="cardbook-review-title">
                {placedSlot
                  ? pickText({ 'zh-CN': '已摆在 1F 小家里', 'es-CL': 'Colocado en el 1.er piso' }, locale)
                  : pickText({ 'zh-CN': '当前收在共享仓库里', 'es-CL': 'Guardado en Objetos del hogar' }, locale)}
              </div>
              {onOpenGoodsForCard && (
                <button
                  type="button"
                  className="story-btn primary tiny"
                  onClick={() => onOpenGoodsForCard(selectedDefinition.id as PlaceableGoodId)}
                >
                  {placedSlot ? t(locale, 'cards.manageInGoods') : t(locale, 'cards.placeInHome')}
                </button>
              )}
              {selectedDefinition.kind === 'decor' && (
                <div className="cardbook-hint">{t(locale, 'cards.decorNote')}</div>
              )}
            </div>
          )}
        </div>
      )}
      <div className="cardbook-hint">{t(locale, 'cards.privateNote')}</div>
    </div>
  );
};

interface PacksPanelProps extends CardBaseProps {
  onOpenPack: (packId: string) => Promise<{
    ok: boolean;
    cardId?: SeriesCardId;
    hiddenNote?: string | null;
    alreadyOpened?: boolean;
    errorKey?: string;
    snapshot?: RoomSnapshot;
  }>;
  onGiftPack: (packId: string, note: string) => Promise<{ ok: boolean; errorKey?: string }>;
  onGoToCards: () => void;
  onOpenGoodsForCard?: (goodId: PlaceableGoodId) => void;
}

export const PacksPanel: React.FC<PacksPanelProps> = ({
  snapshot,
  seat,
  locale,
  onOpenPack,
  onGiftPack,
  onGoToCards,
  onOpenGoodsForCard,
}) => {
  const [giftOpenFor, setGiftOpenFor] = useState<string | null>(null);
  const [giftNote, setGiftNote] = useState('');
  const [giftError, setGiftError] = useState('');
  const [opening, setOpening] = useState<{
    packId: string;
    phase: 'cutting' | 'result';
    cardId?: SeriesCardId;
    hiddenNote?: string | null;
    alreadyOpened?: boolean;
    error?: string;
    skipped?: boolean;
  } | null>(null);
  const timerRef = useRef<number | null>(null);
  const swipeRef = useRef<{ id: string; x: number } | null>(null);
  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    []
  );

  const unopened = snapshot.packs.filter((pack) => pack.status === 'unopened');
  const entryPacks = unopened.filter((pack) => pack.location === 'entry');
  // "My packs" shows only what this seat may actually open; partner mailbox packs stay private.
  const mailboxPacks = unopened.filter((pack) => pack.location === 'mailbox' && pack.recipient === seat);
  const openedPacks = snapshot.packs
    .filter((pack) => pack.status === 'opened')
    .sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))
    .slice(0, 4);

  const runOpen = async (packId: string, skipped = false) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const res = await onOpenPack(packId);
    if (!res.ok) {
      const key = (res.errorKey ?? 'error.packNotFound') as
        | 'error.packNotFound'
        | 'error.packNotYours'
        | 'error.packAlreadyOpened'
        | 'error.cardUnavailable';
      setOpening({ packId, phase: 'result', error: t(locale, key), skipped });
      return;
    }
    setOpening({
      packId,
      phase: 'result',
      cardId: res.cardId,
      hiddenNote: res.hiddenNote,
      alreadyOpened: res.alreadyOpened,
      skipped,
    });
  };

  const startOpen = (packId: string, skipped = false) => {
    if (reducedMotion || skipped) {
      void runOpen(packId, skipped);
      return;
    }
    setOpening({ packId, phase: 'cutting', skipped });
    timerRef.current = window.setTimeout(() => {
      void runOpen(packId, false);
    }, 720);
  };

  const renderPack = (pack: RoomSnapshot['packs'][number]) => {
    const isMine = pack.recipient === seat;
    const isGiver = pack.giver === seat;
    const giftedTime = pack.giftedAt ? formatDualTimeStamp(pack.giftedAt) : null;
    return (
      <div
        key={pack.id}
        className={`pack-card ${pack.location} ${isMine ? 'mine' : ''}`}
        onPointerDown={(e) => {
          if (!isMine) return;
          swipeRef.current = { id: pack.id, x: e.clientX };
        }}
        onPointerUp={(e) => {
          if (!isMine || !swipeRef.current || swipeRef.current.id !== pack.id) return;
          const dx = e.clientX - swipeRef.current.x;
          swipeRef.current = null;
          if (Math.abs(dx) > 56) startOpen(pack.id);
        }}
      >
        <div className="pack-back">
          <img src={getAssetUrl('pack_series1_antipode')} alt="" />
        </div>
        <div className="pack-info">
          <div className="pack-name">
            {pack.kind === 'welcome' ? t(locale, 'packs.welcome') : t(locale, 'packs.stamp')}
            <span>{t(locale, 'packs.serial', { serial: pack.serial })}</span>
          </div>
          <div className="pack-where">
            {pack.location === 'entry' ? t(locale, 'packs.location.entry') : t(locale, 'packs.location.mailbox')}
            {pack.giver
              ? pack.recipient === seat
                ? ` · ${t(locale, 'packs.giftedBy', { actor: pickText(PLAYERS[pack.giver].shortLabel, locale) })}`
                : ` · ${t(locale, 'packs.giftedByYou', { actor: pickText(PLAYERS[pack.recipient].shortLabel, locale) })}`
              : ` · ${pickText(PLAYERS[pack.recipient].shortLabel, locale)}`}
          </div>
          {giftedTime && (
            <div className="pack-dualtime">
              SHA {giftedTime.shaDate} {giftedTime.shaTime} · SCL {giftedTime.sclDate} {giftedTime.sclTime}
            </div>
          )}
          {pack.location === 'entry' && (
            <div className="pack-hint">{t(locale, 'packs.awaitingMove')}</div>
          )}
          {pack.giftNote && !isMine && isGiver && (
            <div className="pack-hint">{t(locale, 'packs.hiddenNoteGiverHint')}</div>
          )}
          {isMine ? (
            <button
              type="button"
              className="story-btn primary tiny"
              onClick={() => startOpen(pack.id)}
            >
              {t(locale, 'packs.openAction')}
            </button>
          ) : (
            <div className="pack-hint">{t(locale, 'packs.otherSeatPack')}</div>
          )}

          {!pack.giver && pack.location === 'mailbox' && isMine && (
            <>
              {giftOpenFor === pack.id ? (
                <div className="pack-gift-form">
                  <div className="pack-hint">{t(locale, 'packs.giftHint')}</div>
                  <textarea
                    className="story-textarea"
                    rows={2}
                    value={giftNote}
                    onChange={(e) => setGiftNote(e.target.value)}
                    placeholder={t(locale, 'packs.giftNotePlaceholder')}
                  />
                  <div className="pack-hint">
                    {Math.min(50, countGraphemes(giftNote.trim()))}/50 · {t(locale, 'packs.giftNote')}
                  </div>
                  {giftError && <div className="pack-error">{giftError}</div>}
                  <div className="pack-actions">
                    <button
                      type="button"
                      className="story-btn moss tiny"
                      onClick={async () => {
                        const res = await onGiftPack(pack.id, giftNote);
                        if (!res.ok) {
                          setGiftError(t(locale, 'error.packNotFound'));
                          return;
                        }
                        setGiftError('');
                        setGiftNote('');
                        setGiftOpenFor(null);
                      }}
                    >
                      {t(locale, 'packs.giftSubmit')}
                    </button>
                    <button
                      type="button"
                      className="story-btn soft tiny"
                      onClick={() => setGiftOpenFor(null)}
                    >
                      {t(locale, 'hud.back')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="story-btn soft tiny"
                  onClick={() => {
                    setGiftOpenFor(pack.id);
                    setGiftError('');
                    setGiftNote('');
                  }}
                >
                  {t(locale, 'packs.giftAction')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const resultDefinition = opening?.cardId ? SERIES_1_BY_ID[opening.cardId] : null;
  const resultIsPlaceable = Boolean(resultDefinition && isPlaceableKind(resultDefinition.kind));

  return (
    <div className="packs-panel">
      {entryPacks.length > 0 && (
        <div className="packs-section">
          <div className="packs-title">{t(locale, 'packs.sectionEntry')}</div>
          {entryPacks.map(renderPack)}
        </div>
      )}
      <div className="packs-section">
        <div className="packs-title">{t(locale, 'packs.sectionMine')}</div>
        {mailboxPacks.length === 0 && (
          <div className="story-card packs-empty">
            {entryPacks.length > 0 ? t(locale, 'packs.emptyMine') : t(locale, 'packs.empty')}
          </div>
        )}
        {mailboxPacks.map(renderPack)}
      </div>

      {openedPacks.length > 0 && (
        <div className="packs-section">
          <div className="packs-title">{t(locale, 'packs.openedSection')}</div>
          <div className="packs-opened-list">
            {openedPacks.map((pack) => {
              const def = SERIES_1_BY_ID[pack.cardId];
              return (
                <button key={pack.id} type="button" className="packs-opened-item" onClick={onGoToCards}>
                  <img src={resolveCardUrl(def.assetId)} alt={pickText(def.name, locale)} />
                  <span>{pickText(def.name, locale)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="packs-note">{t(locale, 'packs.privateNote')}</div>

      {opening && (
        <div
          className="pack-reveal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t(locale, 'packs.openAction')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpening(null);
          }}
        >
          <div className="pack-reveal-card">
            {opening.phase === 'cutting' ? (
              <>
                <img className="pack-reveal-back" src={getAssetUrl('pack_series1_antipode')} alt="" />
                <div className="pack-cut-bar">
                  <span />
                </div>
                <div className="pack-hint">{t(locale, 'packs.openSwipe')}</div>
                <button
                  type="button"
                  className="story-btn soft tiny"
                  onClick={() => void runOpen(opening.packId, true)}
                >
                  {t(locale, 'packs.skip')}
                </button>
              </>
            ) : opening.error ? (
              <>
                <div className="pack-error">{opening.error}</div>
                <button type="button" className="story-btn primary" onClick={() => setOpening(null)}>
                  {t(locale, 'hud.close')}
                </button>
              </>
            ) : resultDefinition ? (
              <>
                <div className="pack-result-label">
                  {opening.alreadyOpened ? t(locale, 'packs.alreadyOpened') : t(locale, 'packs.openResult', { name: pickText(resultDefinition.name, locale) })}
                </div>
                <img
                  className={`pack-result-card ${resultIsPlaceable ? 'is-placeable' : ''} ${
                    !opening.skipped && !reducedMotion ? 'flip-in' : ''
                  } ${
                    resultDefinition.rarity === 'sparkle' && !opening.skipped && !reducedMotion ? 'sparkle-anim' : ''
                  }`}
                  src={resolveCardUrl(resultDefinition.assetId)}
                  alt={pickText(resultDefinition.name, locale)}
                />
                <div className="pack-result-name">{pickText(resultDefinition.name, locale)}</div>
                <div className="pack-result-meta">
                  {t(locale, `cards.kind.${resultDefinition.kind}` as const)} ·{' '}
                  {t(locale, `cards.rarity.${resultDefinition.rarity}` as const)}
                </div>
                {opening.hiddenNote ? (
                  <div className="pack-hidden-note">
                    <div className="pack-hidden-title">{t(locale, 'packs.hiddenNoteTitle')}</div>
                    <p>{opening.hiddenNote}</p>
                    <div className="pack-hint">{t(locale, 'packs.hiddenNoteReveal')}</div>
                  </div>
                ) : (
                  <div className="pack-hint">{t(locale, 'packs.noHiddenNote')}</div>
                )}
                {resultIsPlaceable && <div className="pack-hint">{t(locale, 'packs.placeHint')}</div>}
                <div className="pack-result-actions">
                  {resultIsPlaceable && onOpenGoodsForCard ? (
                    <>
                      <button
                        type="button"
                        className="story-btn primary tiny"
                        onClick={() => {
                          const targetGoodId = resultDefinition.id as PlaceableGoodId;
                          setOpening(null);
                          onOpenGoodsForCard(targetGoodId);
                        }}
                      >
                        {t(locale, 'packs.placeNow')}
                      </button>
                      <button
                        type="button"
                        className="story-btn soft tiny"
                        onClick={() => setOpening(null)}
                      >
                        {t(locale, 'packs.placeLater')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="story-btn primary tiny"
                        onClick={() => {
                          setOpening(null);
                          onGoToCards();
                        }}
                      >
                        {t(locale, 'packs.goCards')}
                      </button>
                      <button type="button" className="story-btn soft tiny" onClick={() => setOpening(null)}>
                        {t(locale, 'hud.close')}
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <button type="button" className="story-btn primary" onClick={() => setOpening(null)}>
                {t(locale, 'hud.close')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

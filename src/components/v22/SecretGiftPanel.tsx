import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPartnerId, PLAYERS } from '@/data/config';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import {
  FESTIVE_STAMP_LIST,
  FESTIVE_STAMPS,
  GIFT_WRAP_LIST,
  GIFT_WRAPS,
  SECRET_GIFT_LIST,
  SECRET_GIFTS,
} from '@/data/v22/christmas';
import { V22_CONFIG } from '@/data/v22/config';
import { countGraphemes, formatStampLine } from '@/game/v2/format';
import {
  getVisibleSecretGifts,
  isSeasonActive,
  isSeasonEnded,
} from '@/game/v22/christmasEngine';
import { pickText } from '@/i18n';
import type {
  ChristmasActionResult,
  FestiveStampId,
  GiftWrapId,
  Locale,
  PlayerId,
  RoomSnapshot,
  SecretGiftDraft,
  SecretGiftPublicView,
  SecretGiftRecord,
  SecretGiftType,
} from '@/types/game';

interface SecretGiftPanelProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onSaveDraft: (draft: Omit<SecretGiftDraft, 'updatedAt'> | null) => Promise<void>;
  onSendGift: (payload: {
    giftType: SecretGiftType;
    wrapId: GiftWrapId;
    note: string;
    confirmed: boolean;
  }) => Promise<ChristmasActionResult<SecretGiftPublicView>>;
  onOpenGift: (giftId: string) => Promise<ChristmasActionResult<SecretGiftRecord>>;
  onReplyAndPlace: (
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean }
  ) => Promise<ChristmasActionResult<SecretGiftRecord>>;
}

type ModalState =
  | null
  | { kind: 'preview' }
  | {
      kind: 'open';
      giftId: string;
      wrapId: GiftWrapId;
      sender: PlayerId;
      sentAt: number;
      stage: 'ribbon' | 'lid' | 'reveal' | 'card';
      revealed: SecretGiftRecord | null;
    }
  | {
      kind: 'reread';
      gift: SecretGiftPublicView;
      showCard: boolean;
    };

export const SecretGiftPanel: React.FC<SecretGiftPanelProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  onSaveDraft,
  onSendGift,
  onOpenGift,
  onReplyAndPlace,
}) => {
  const existingDraft = snapshot.christmas.giftDrafts[seat];
  const [giftType, setGiftType] = useState<SecretGiftType>(existingDraft?.giftType ?? 'gift_bear');
  const [wrapId, setWrapId] = useState<GiftWrapId>(existingDraft?.wrapId ?? 'wrap_ruby');
  const [note, setNote] = useState<string>(existingDraft?.note ?? '');
  const [draftSavedHint, setDraftSavedHint] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [replyStamp, setReplyStamp] = useState<FestiveStampId | null>(null);
  const [replyNote, setReplyNote] = useState('');

  // Sync draft when switching seats in local dual-tab testing
  useEffect(() => {
    const d = snapshot.christmas.giftDrafts[seat];
    setGiftType(d?.giftType ?? 'gift_bear');
    setWrapId(d?.wrapId ?? 'wrap_ruby');
    setNote(d?.note ?? '');
    setConfirmingSend(false);
    setDraftSavedHint(false);
    setModal(null);
  }, [seat]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setModal(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [modal]);

  // Privacy: ALWAYS read via getVisibleSecretGifts so unopened giftType & note are never touched!
  const visibleGifts = useMemo(() => getVisibleSecretGifts(snapshot), [snapshot]);
  const mySentGift = visibleGifts.find((g) => g.sender === seat) ?? null;

  const partner = getPartnerId(seat);
  const partnerName = pickText(PLAYERS[partner].shortLabel, locale);
  const active = isSeasonActive(snapshot, nowMs);
  const ended = isSeasonEnded(snapshot, nowMs);

  const maxNote = V22_CONFIG.christmas.secretGiftNoteMaxGraphemes;
  const noteCount = countGraphemes(note);
  const noteTooLong = noteCount > maxNote;
  const replyCount = countGraphemes(replyNote);
  const replyTooLong = replyCount > maxNote;

  const handleSaveDraft = async () => {
    if (noteTooLong) return;
    setBusy(true);
    try {
      await onSaveDraft({ giftType, wrapId, note });
      setDraftSavedHint(true);
      window.setTimeout(() => setDraftSavedHint(false), 2000);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSend = async () => {
    if (noteTooLong) return;
    setBusy(true);
    try {
      const res = await onSendGift({ giftType, wrapId, note, confirmed: true });
      if (res.ok) {
        setConfirmingSend(false);
        setModal(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const beginOpenGift = (gift: SecretGiftPublicView) => {
    setReplyStamp(gift.replyStampId);
    setReplyNote(gift.replyNote);
    setModal({
      kind: 'open',
      giftId: gift.id,
      wrapId: gift.wrapId,
      sender: gift.sender,
      sentAt: gift.sentAt,
      stage: 'ribbon',
      revealed: null,
    });
  };

  const handleRevealOpen = async (giftId: string, skipToCard: boolean) => {
    setBusy(true);
    try {
      const res = await onOpenGift(giftId);
      if (res.ok && res.data) {
        const revealed = res.data;
        setReplyStamp(revealed.replyStampId);
        setReplyNote(revealed.replyNote);
        setModal((prev) =>
          prev && prev.kind === 'open'
            ? {
                ...prev,
                stage: skipToCard ? 'card' : 'reveal',
                revealed,
              }
            : prev
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReplyAndPlace = async (giftId: string, place: boolean) => {
    if (replyTooLong) return;
    setBusy(true);
    try {
      const res = await onReplyAndPlace(giftId, {
        replyStampId: replyStamp,
        replyNote,
        place,
      });
      if (res.ok) {
        setModal(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const openReread = (gift: SecretGiftPublicView) => {
    setReplyStamp(gift.replyStampId);
    setReplyNote(gift.replyNote);
    setModal({ kind: 'reread', gift, showCard: true });
  };

  const renderModal = (node: React.ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  return (
    <>
      <div className="xmas-banner pine">
        {pickText(
          {
            'zh-CN': '每席本季限寄 1 份秘密礼盒：在对方亲手拆开前，礼盒内物与卡片都会保持封好隐藏。说明：本地离线测试仅通过界面隔离隐藏，正式联网版才会严格加密保密。',
            'es-CL': 'Cada persona envía 1 regalo secreto por temporada: el contenido y la tarjeta permanecen ocultos hasta que se abran. Nota: en esta prueba local solo se ocultan en la pantalla.',
          },
          locale
        )}
      </div>

      {/* Gifts under the tree (strictly public view!) */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '圣诞树下的礼盒', 'es-CL': 'Regalos bajo el árbol' }, locale)}
          </h3>
          <span className="xmas-pill cranberry">{visibleGifts.length}/2</span>
        </div>

        {visibleGifts.length === 0 ? (
          <p className="xmas-card-sub">
            {pickText(
              { 'zh-CN': '树下还是空空的，先悄悄挑一份礼物包起来吧。', 'es-CL': 'Aún no hay cajitas bajo el árbol. ¡Prepara la primera!' },
              locale
            )}
          </p>
        ) : (
          <div className="xmas-gift-row">
            {visibleGifts.map((gift) => {
              const isMineToOpen = gift.recipient === seat;
              const senderLabel = pickText(PLAYERS[gift.sender].shortLabel, locale);
              const wrapDef = GIFT_WRAPS[gift.wrapId];
              const wrapAssetUrl = getV22AssetUrl(wrapDef.assetId as V22AssetId);

              if (gift.isUnopened) {
                return (
                  <div key={gift.id} className="xmas-under-tree-card">
                    <img
                      src={wrapAssetUrl}
                      alt={pickText(
                        {
                          'zh-CN': `来自 ${senderLabel} 的未拆礼盒`,
                          'es-CL': `Regalo cerrado de ${senderLabel}`,
                        },
                        locale
                      )}
                    />
                    <div style={{ fontWeight: 800, fontSize: 12.5 }}>
                      {pickText(
                        {
                          'zh-CN': `${senderLabel} 寄来的秘密礼盒`,
                          'es-CL': `Regalo secreto de ${senderLabel}`,
                        },
                        locale
                      )}
                    </div>
                    <div className="xmas-small-muted">{formatStampLine(gift.sentAt, locale)}</div>
                    {isMineToOpen ? (
                      <button
                        type="button"
                        className="xmas-btn cranberry sm block"
                        onClick={() => beginOpenGift(gift)}
                      >
                        {pickText({ 'zh-CN': '拆开这份礼盒', 'es-CL': 'Abrir mi regalo' }, locale)}
                      </button>
                    ) : (
                      <span className="xmas-pill">
                        {pickText(
                          { 'zh-CN': `已封好 · 等 ${partnerName} 拆开`, 'es-CL': `Cerrado · espera a ${partnerName}` },
                          locale
                        )}
                      </span>
                    )}
                  </div>
                );
              }

              const giftDef = gift.giftType ? SECRET_GIFTS[gift.giftType] : null;
              return (
                <div key={gift.id} className="xmas-under-tree-card">
                  <img
                    src={getV22AssetUrl((giftDef?.assetId ?? wrapDef.assetId) as V22AssetId)}
                    alt={giftDef ? pickText(giftDef.name, locale) : pickText(wrapDef.name, locale)}
                  />
                  <div style={{ fontWeight: 800, fontSize: 12.5 }}>
                    {giftDef ? pickText(giftDef.name, locale) : pickText({ 'zh-CN': '已拆开的礼物', 'es-CL': 'Regalo abierto' }, locale)}
                  </div>
                  <div className="xmas-small-muted">
                    {pickText(
                      {
                        'zh-CN': `来自 ${senderLabel}`,
                        'es-CL': `De ${senderLabel}`,
                      },
                      locale
                    )}
                    {gift.placedAt
                      ? pickText({ 'zh-CN': ' · 已摆在树下', 'es-CL': ' · bajo el árbol' }, locale)
                      : ''}
                  </div>
                  {gift.replyStampId && (
                    <span className="xmas-pill pine" style={{ gap: 4 }}>
                      <img
                        src={getV22AssetUrl(FESTIVE_STAMPS[gift.replyStampId].assetId as V22AssetId)}
                        alt=""
                        style={{ width: 16, height: 16 }}
                      />
                      {pickText(FESTIVE_STAMPS[gift.replyStampId].name, locale)}
                    </span>
                  )}
                  <button
                    type="button"
                    className="xmas-btn ghost sm block"
                    onClick={() => openReread(gift)}
                  >
                    {pickText({ 'zh-CN': '重读贺卡', 'es-CL': 'Volver a leer' }, locale)}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sender gift preparation card */}
      {!mySentGift && ended && (
        <div className="xmas-banner warn">
          {pickText(
            {
              'zh-CN': '本季已经收官，不能再寄出新的秘密礼盒；已放在树下的礼物仍可随时拆开与重读。',
              'es-CL': 'La temporada terminó y ya no se envían regalos nuevos; los ya enviados se pueden abrir siempre.',
            },
            locale
          )}
        </div>
      )}

      {!mySentGift && active && (
        <div className="xmas-card">
          <div className="xmas-row between">
            <h3 className="xmas-card-title">
              {pickText(
                { 'zh-CN': `为 ${partnerName} 准备秘密礼盒`, 'es-CL': `Preparar regalo para ${partnerName}` },
                locale
              )}
            </h3>
            <span className="xmas-pill gold">
              {pickText({ 'zh-CN': '送出 +2★', 'es-CL': '+2★ al enviar' }, locale)}
            </span>
          </div>

          <div>
            <div className="xmas-small-muted" style={{ fontWeight: 700, marginBottom: 6 }}>
              {pickText({ 'zh-CN': '1. 选一份小礼物', 'es-CL': '1. Elige un regalo' }, locale)}
            </div>
            <div className="xmas-pick-grid gifts">
              {SECRET_GIFT_LIST.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`xmas-pick-tile ${giftType === g.id ? 'selected' : ''}`}
                  onClick={() => {
                    setGiftType(g.id);
                    setConfirmingSend(false);
                  }}
                >
                  <img src={getV22AssetUrl(g.assetId as V22AssetId)} alt={pickText(g.name, locale)} />
                  <span className="xmas-pick-name">{pickText(g.name, locale)}</span>
                  <span className="xmas-pick-desc">{pickText(g.description, locale)}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="xmas-small-muted" style={{ fontWeight: 700, marginBottom: 6 }}>
              {pickText({ 'zh-CN': '2. 挑一张包装纸', 'es-CL': '2. Elige el papel' }, locale)}
            </div>
            <div className="xmas-pick-grid wraps">
              {GIFT_WRAP_LIST.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`xmas-pick-tile ${wrapId === w.id ? 'selected' : ''}`}
                  onClick={() => {
                    setWrapId(w.id);
                    setConfirmingSend(false);
                  }}
                >
                  <img src={getV22AssetUrl(w.assetId as V22AssetId)} alt={pickText(w.name, locale)} />
                  <span className="xmas-pick-name">{pickText(w.name, locale)}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="xmas-row between" style={{ marginBottom: 4 }}>
              <label htmlFor="xmas-secret-note" className="xmas-small-muted" style={{ fontWeight: 700 }}>
                {pickText(
                  { 'zh-CN': '3. 写一张手写小卡片（支持换行与表情）', 'es-CL': '3. Escribe una tarjeta (acepta saltos y emojis)' },
                  locale
                )}
              </label>
              <span className={`xmas-counter ${noteTooLong ? 'over' : ''}`}>
                {noteCount}/{maxNote}
              </span>
            </div>
            <textarea
              id="xmas-secret-note"
              className="xmas-textarea"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setConfirmingSend(false);
              }}
              placeholder={pickText(
                { 'zh-CN': '写下你想在这一年圣诞对 TA 说的话…', 'es-CL': 'Escribe algo bonito para esta Navidad…' },
                locale
              )}
            />
            {noteTooLong && (
              <div className="xmas-small-muted" style={{ color: '#b4352f', marginTop: 3 }}>
                {pickText(
                  { 'zh-CN': `超过 ${maxNote} 字啦，请稍微精简一点再封盒。`, 'es-CL': `Superaste el límite de ${maxNote} caracteres.` },
                  locale
                )}
              </div>
            )}
          </div>

          <div className="xmas-row">
            <button
              type="button"
              className="xmas-btn ghost"
              disabled={busy || noteTooLong}
              onClick={() => void handleSaveDraft()}
            >
              {draftSavedHint
                ? pickText({ 'zh-CN': '已存草稿 ✓', 'es-CL': 'Borrador guardado ✓' }, locale)
                : pickText({ 'zh-CN': '保存草稿', 'es-CL': 'Guardar borrador' }, locale)}
            </button>
            <button
              type="button"
              className="xmas-btn mint"
              disabled={busy}
              onClick={() => setModal({ kind: 'preview' })}
            >
              {pickText({ 'zh-CN': '预览卡片与礼盒', 'es-CL': 'Vista previa' }, locale)}
            </button>
            {!confirmingSend && (
              <button
                type="button"
                className="xmas-btn cranberry"
                disabled={busy || noteTooLong}
                onClick={() => setConfirmingSend(true)}
              >
                {pickText({ 'zh-CN': '放进圣诞树下', 'es-CL': 'Poner bajo el árbol' }, locale)}
              </button>
            )}
          </div>

          {confirmingSend && (
            <div className="xmas-banner cranberry">
              <div style={{ fontWeight: 800, marginBottom: 4 }}>
                {pickText({ 'zh-CN': '再次确认要封好送出吗？', 'es-CL': '¿Confirmas cerrar y enviar este regalo?' }, locale)}
              </div>
              <div className="xmas-small-muted" style={{ marginBottom: 8 }}>
                {pickText(
                  {
                    'zh-CN': `送出后本季不可更改，${partnerName} 拆开前会保持封盒状态。`,
                    'es-CL': `No podrás cambiarlo después; seguirá cerrado hasta que ${partnerName} lo abra.`,
                  },
                  locale
                )}
              </div>
              <div className="xmas-row">
                <button
                  type="button"
                  className="xmas-btn cranberry"
                  disabled={busy || noteTooLong}
                  onClick={() => void handleConfirmSend()}
                >
                  {pickText({ 'zh-CN': '确认送出', 'es-CL': 'Confirmar envío' }, locale)}
                </button>
                <button
                  type="button"
                  className="xmas-btn ghost"
                  disabled={busy}
                  onClick={() => setConfirmingSend(false)}
                >
                  {pickText({ 'zh-CN': '再改一下', 'es-CL': 'Seguir editando' }, locale)}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {mySentGift && (
        <div className="xmas-banner mint">
          {mySentGift.isUnopened
            ? pickText(
                {
                  'zh-CN': `你已封好一份礼盒送给 ${partnerName}，正安静地躺在圣诞树下等 TA 亲手拆开。`,
                  'es-CL': `Tu regalo para ${partnerName} ya está cerrado bajo el árbol esperando su turno.`,
                },
                locale
              )
            : pickText(
                {
                  'zh-CN': `${partnerName} 已经拆开你的礼盒啦！可以在上方卡片点击「重读贺卡」一起回忆。`,
                  'es-CL': `¡${partnerName} ya abrió tu regalo! Toca "Volver a leer" arriba para ver su respuesta.`,
                },
                locale
              )}
        </div>
      )}

      {/* Sender preview modal */}
      {modal?.kind === 'preview' &&
        renderModal(
          <div
            className="xmas-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={pickText({ 'zh-CN': '礼盒预览', 'es-CL': 'Vista previa del regalo' }, locale)}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModal(null);
            }}
          >
            <div className="xmas-modal-card">
              <h3 className="xmas-card-title">
                {pickText({ 'zh-CN': '只有你能看到的封盒前预览', 'es-CL': 'Vista previa antes de cerrar' }, locale)}
              </h3>
              <div className="xmas-row" style={{ justifyContent: 'center', gap: 16 }}>
                <div>
                  <img
                    src={getV22AssetUrl(GIFT_WRAPS[wrapId].assetId as V22AssetId)}
                    alt={pickText(GIFT_WRAPS[wrapId].name, locale)}
                    style={{ width: 82, height: 82, objectFit: 'contain' }}
                  />
                  <div className="xmas-small-muted">{pickText(GIFT_WRAPS[wrapId].name, locale)}</div>
                </div>
                <div>
                  <img
                    src={getV22AssetUrl(SECRET_GIFTS[giftType].assetId as V22AssetId)}
                    alt={pickText(SECRET_GIFTS[giftType].name, locale)}
                    style={{ width: 82, height: 82, objectFit: 'contain' }}
                  />
                  <div className="xmas-small-muted">{pickText(SECRET_GIFTS[giftType].name, locale)}</div>
                </div>
              </div>
              <div className="xmas-letter-card">
                {note || pickText({ 'zh-CN': '（还没有写留言）', 'es-CL': '(Sin mensaje todavía)' }, locale)}
              </div>
              <button type="button" className="xmas-btn primary block" onClick={() => setModal(null)}>
                {pickText({ 'zh-CN': '回到编辑', 'es-CL': 'Volver a editar' }, locale)}
              </button>
            </div>
          </div>
        )}

      {/* Recipient opening ceremony modal */}
      {modal?.kind === 'open' &&
        renderModal(
          <div
            className="xmas-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={pickText({ 'zh-CN': '拆开秘密礼盒', 'es-CL': 'Abrir regalo secreto' }, locale)}
            onClick={(e) => {
              if (e.target === e.currentTarget && modal.stage === 'ribbon') setModal(null);
            }}
          >
            <div className="xmas-modal-card">
              {modal.stage === 'ribbon' && (
                <>
                  <h3 className="xmas-card-title">
                    {pickText(
                      {
                        'zh-CN': `来自 ${pickText(PLAYERS[modal.sender].shortLabel, locale)} 的礼盒`,
                        'es-CL': `Regalo de ${pickText(PLAYERS[modal.sender].shortLabel, locale)}`,
                      },
                      locale
                    )}
                  </h3>
                  <div className="xmas-unwrap-stage">
                    <img
                      src={getV22AssetUrl(GIFT_WRAPS[modal.wrapId].assetId as V22AssetId)}
                      alt={pickText({ 'zh-CN': '系着丝带的礼盒', 'es-CL': 'Caja con lazo' }, locale)}
                    />
                  </div>
                  <div className="xmas-small-muted">{formatStampLine(modal.sentAt, locale)}</div>
                  <button
                    type="button"
                    className="xmas-btn cranberry block"
                    disabled={busy}
                    onClick={() =>
                      setModal((prev) =>
                        prev && prev.kind === 'open' ? { ...prev, stage: 'lid' } : prev
                      )
                    }
                  >
                    {pickText({ 'zh-CN': '解开丝带', 'es-CL': 'Desatar el lazo' }, locale)}
                  </button>
                  <div className="xmas-row" style={{ width: '100%' }}>
                    <button
                      type="button"
                      className="xmas-btn ghost sm"
                      style={{ flex: 1 }}
                      disabled={busy}
                      onClick={() => void handleRevealOpen(modal.giftId, true)}
                    >
                      {pickText({ 'zh-CN': '跳过动画', 'es-CL': 'Saltar animación' }, locale)}
                    </button>
                    <button
                      type="button"
                      className="xmas-btn ghost sm"
                      style={{ flex: 1 }}
                      disabled={busy}
                      onClick={() => setModal(null)}
                    >
                      {pickText({ 'zh-CN': '稍后再拆', 'es-CL': 'Más tarde' }, locale)}
                    </button>
                  </div>
                </>
              )}

              {modal.stage === 'lid' && (
                <>
                  <h3 className="xmas-card-title">
                    {pickText({ 'zh-CN': '丝带滑落了，轻轻掀开盒盖…', 'es-CL': 'El lazo ya se soltó… abre la tapa' }, locale)}
                  </h3>
                  <div className="xmas-unwrap-stage shaking">
                    <img
                      src={getV22AssetUrl(GIFT_WRAPS[modal.wrapId].assetId as V22AssetId)}
                      alt={pickText({ 'zh-CN': '准备打开的礼盒', 'es-CL': 'Caja lista para abrir' }, locale)}
                    />
                  </div>
                  <button
                    type="button"
                    className="xmas-btn gold block"
                    disabled={busy}
                    onClick={() => void handleRevealOpen(modal.giftId, false)}
                  >
                    {pickText({ 'zh-CN': '掀开盒盖', 'es-CL': 'Abrir la tapa' }, locale)}
                  </button>
                  <button
                    type="button"
                    className="xmas-btn ghost sm"
                    disabled={busy}
                    onClick={() => void handleRevealOpen(modal.giftId, true)}
                  >
                    {pickText({ 'zh-CN': '跳过动画直接看', 'es-CL': 'Saltar animación' }, locale)}
                  </button>
                </>
              )}

              {modal.stage === 'reveal' && modal.revealed && (
                <>
                  <h3 className="xmas-card-title">
                    {pickText(SECRET_GIFTS[modal.revealed.giftType].name, locale)}
                  </h3>
                  <div className="xmas-unwrap-stage popping">
                    <img
                      src={getV22AssetUrl(SECRET_GIFTS[modal.revealed.giftType].assetId as V22AssetId)}
                      alt={pickText(SECRET_GIFTS[modal.revealed.giftType].name, locale)}
                    />
                  </div>
                  <p className="xmas-card-sub">
                    {pickText(SECRET_GIFTS[modal.revealed.giftType].description, locale)}
                  </p>
                  <button
                    type="button"
                    className="xmas-btn primary block"
                    onClick={() =>
                      setModal((prev) =>
                        prev && prev.kind === 'open' ? { ...prev, stage: 'card' } : prev
                      )
                    }
                  >
                    {pickText({ 'zh-CN': '展开手写卡片', 'es-CL': 'Leer la tarjeta' }, locale)}
                  </button>
                </>
              )}

              {modal.stage === 'card' && modal.revealed && (
                <GiftCardBody
                  giftType={modal.revealed.giftType}
                  note={modal.revealed.note}
                  sender={modal.revealed.sender}
                  sentAt={modal.revealed.sentAt}
                  canReply={true}
                  placed={Boolean(modal.revealed.placedAt)}
                  locale={locale}
                  replyStamp={replyStamp}
                  replyNote={replyNote}
                  replyCount={replyCount}
                  replyTooLong={replyTooLong}
                  maxNote={maxNote}
                  busy={busy}
                  onSelectStamp={setReplyStamp}
                  onChangeReply={setReplyNote}
                  onSaveReply={() => void handleReplyAndPlace(modal.revealed!.id, true)}
                  onClose={() => setModal(null)}
                />
              )}
            </div>
          </div>
        )}

      {/* Reread already-opened gift modal */}
      {modal?.kind === 'reread' && modal.gift.giftType &&
        renderModal(
          <div
            className="xmas-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={pickText({ 'zh-CN': '重读贺卡', 'es-CL': 'Volver a leer tarjeta' }, locale)}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModal(null);
            }}
          >
            <div className="xmas-modal-card">
              <GiftCardBody
                giftType={modal.gift.giftType}
                note={modal.gift.note ?? ''}
                sender={modal.gift.sender}
                sentAt={modal.gift.sentAt}
                canReply={modal.gift.recipient === seat}
                placed={Boolean(modal.gift.placedAt)}
                existingReplyStamp={modal.gift.replyStampId}
                existingReplyNote={modal.gift.replyNote}
                locale={locale}
                replyStamp={replyStamp}
                replyNote={replyNote}
                replyCount={replyCount}
                replyTooLong={replyTooLong}
                maxNote={maxNote}
                busy={busy}
                onSelectStamp={setReplyStamp}
                onChangeReply={setReplyNote}
                onSaveReply={() => void handleReplyAndPlace(modal.gift.id, true)}
                onClose={() => setModal(null)}
              />
            </div>
          </div>
        )}
    </>
  );
};

interface GiftCardBodyProps {
  giftType: SecretGiftType;
  note: string;
  sender: PlayerId;
  sentAt: number;
  canReply: boolean;
  placed: boolean;
  existingReplyStamp?: FestiveStampId | null;
  existingReplyNote?: string;
  locale: Locale;
  replyStamp: FestiveStampId | null;
  replyNote: string;
  replyCount: number;
  replyTooLong: boolean;
  maxNote: number;
  busy: boolean;
  onSelectStamp: (id: FestiveStampId | null) => void;
  onChangeReply: (text: string) => void;
  onSaveReply: () => void;
  onClose: () => void;
}

const GiftCardBody: React.FC<GiftCardBodyProps> = ({
  giftType,
  note,
  sender,
  sentAt,
  canReply,
  placed,
  existingReplyStamp,
  existingReplyNote,
  locale,
  replyStamp,
  replyNote,
  replyCount,
  replyTooLong,
  maxNote,
  busy,
  onSelectStamp,
  onChangeReply,
  onSaveReply,
  onClose,
}) => {
  const def = SECRET_GIFTS[giftType];
  return (
    <>
      <img
        src={getV22AssetUrl(def.assetId as V22AssetId)}
        alt={pickText(def.name, locale)}
        style={{ width: 96, height: 96, objectFit: 'contain' }}
      />
      <h3 className="xmas-card-title" style={{ fontSize: 17 }}>
        {pickText(def.name, locale)}
      </h3>
      <div className="xmas-small-muted">
        {pickText(
          {
            'zh-CN': `来自 ${pickText(PLAYERS[sender].shortLabel, locale)} · ${formatStampLine(sentAt, locale)}`,
            'es-CL': `De ${pickText(PLAYERS[sender].shortLabel, locale)} · ${formatStampLine(sentAt, locale)}`,
          },
          locale
        )}
      </div>
      <div className="xmas-letter-card">
        {note || pickText({ 'zh-CN': '（礼物悄悄替我说了圣诞快乐）', 'es-CL': '(El regalo dice ¡Feliz Navidad! por mí)' }, locale)}
      </div>

      {canReply ? (
        <div style={{ width: '100%', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="xmas-small-muted" style={{ fontWeight: 700 }}>
            {pickText({ 'zh-CN': '回盖一枚节日小印章并写一句回话', 'es-CL': 'Responde con un sello y unas palabras' }, locale)}
          </div>
          <div className="xmas-stamp-grid">
            {FESTIVE_STAMP_LIST.map((st) => (
              <button
                key={st.id}
                type="button"
                className={`xmas-stamp-btn ${replyStamp === st.id ? 'selected' : ''}`}
                onClick={() => onSelectStamp(replyStamp === st.id ? null : st.id)}
              >
                <img src={getV22AssetUrl(st.assetId as V22AssetId)} alt={pickText(st.name, locale)} />
                <span>{pickText(st.name, locale)}</span>
              </button>
            ))}
          </div>
          <div>
            <textarea
              className="xmas-textarea"
              style={{ minHeight: 58 }}
              value={replyNote}
              onChange={(e) => onChangeReply(e.target.value)}
              placeholder={pickText({ 'zh-CN': '回一句谢谢你…', 'es-CL': 'Escribe un mensajito de vuelta…' }, locale)}
            />
            <div style={{ textAlign: 'right' }}>
              <span className={`xmas-counter ${replyTooLong ? 'over' : ''}`}>
                {replyCount}/{maxNote}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="xmas-btn primary block"
            disabled={busy || replyTooLong}
            onClick={onSaveReply}
          >
            {placed
              ? pickText({ 'zh-CN': '更新回复', 'es-CL': 'Actualizar respuesta' }, locale)
              : pickText({ 'zh-CN': '回复并摆放在树下', 'es-CL': 'Responder y poner bajo el árbol' }, locale)}
          </button>
        </div>
      ) : (
        (existingReplyStamp || existingReplyNote) && (
          <div className="xmas-banner mint" style={{ width: '100%', textAlign: 'left' }}>
            <div className="xmas-row" style={{ marginBottom: existingReplyNote ? 4 : 0 }}>
              {existingReplyStamp && (
                <img
                  src={getV22AssetUrl(FESTIVE_STAMPS[existingReplyStamp].assetId as V22AssetId)}
                  alt={pickText(FESTIVE_STAMPS[existingReplyStamp].name, locale)}
                  style={{ width: 28, height: 28, objectFit: 'contain' }}
                />
              )}
              <strong style={{ fontSize: 12.5 }}>
                {pickText({ 'zh-CN': '收礼人的回音', 'es-CL': 'Respuesta' }, locale)}
              </strong>
            </div>
            {existingReplyNote && (
              <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {existingReplyNote}
              </div>
            )}
          </div>
        )
      )}

      <button type="button" className="xmas-btn ghost block" onClick={onClose}>
        {pickText({ 'zh-CN': '收起贺卡', 'es-CL': 'Cerrar' }, locale)}
      </button>
    </>
  );
};

import React, { useMemo, useState } from 'react';
import { getPartnerId, PLAYERS } from '@/data/config';
import { ALL_INGREDIENT_IDS, INGREDIENTS } from '@/data/ingredients';
import { PETS } from '@/data/pets';
import { getV22AssetUrl } from '@/data/v22/assets';
import { PET_EGG_MESSAGES, STOCKING_SAMPLE_LIST } from '@/data/v22/christmas';
import { V22_CONFIG } from '@/data/v22/config';
import { FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { countGraphemes, formatStampLine } from '@/game/v2/format';
import {
  getDeterministicPetEgg,
  getStockingUnreadCount,
  isSeasonActive,
  isSeasonEnded,
  type SendStockingPayload,
} from '@/game/v22/christmasEngine';
import { getBasketLocalDate } from '@/services/time/gameClock';
import { pickText } from '@/i18n';
import type {
  ChristmasActionResult,
  IngredientId,
  Locale,
  PetId,
  PlayerId,
  RoomSnapshot,
  StockingItem,
  StockingSampleKind,
} from '@/types/game';

interface StockingsPanelProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onSendStocking: (payload: SendStockingPayload) => Promise<ChristmasActionResult<StockingItem>>;
  onClaimStocking: (itemId: string) => Promise<ChristmasActionResult<StockingItem>>;
  onClaimPetEgg: () => Promise<ChristmasActionResult<StockingItem>>;
}

export const StockingsPanel: React.FC<StockingsPanelProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  onSendStocking,
  onClaimStocking,
  onClaimPetEgg,
}) => {
  const [payloadKind, setPayloadKind] = useState<'sample' | 'ingredient' | 'festive_dish'>('sample');
  const [sampleKind, setSampleKind] = useState<StockingSampleKind>('candy');
  const [ingredientId, setIngredientId] = useState<IngredientId | ''>('');
  const [festiveDishId, setFestiveDishId] = useState<string>('');
  const [message, setMessage] = useState('');
  const [confirmDeduct, setConfirmDeduct] = useState(false);
  const [busy, setBusy] = useState(false);

  const partner = getPartnerId(seat);
  const partnerName = pickText(PLAYERS[partner].shortLabel, locale);
  const active = isSeasonActive(snapshot, nowMs);
  const ended = isSeasonEnded(snapshot, nowMs);
  const todayKey = getBasketLocalDate(seat, nowMs);
  const sentToday = snapshot.christmas.stockings.lastSentDayBySeat[seat] === todayKey;

  const cnUnread = getStockingUnreadCount(snapshot, 'cn');
  const clUnread = getStockingUnreadCount(snapshot, 'cl');

  const petEgg = useMemo(
    () => getDeterministicPetEgg(snapshot, seat, nowMs),
    [snapshot, seat, nowMs]
  );

  const myUnreadItems = useMemo(
    () =>
      snapshot.christmas.stockings.items
        .filter((item) => item.recipient === seat && item.claimedAt === null)
        .sort((a, b) => a.sentAt - b.sentAt),
    [snapshot.christmas.stockings.items, seat]
  );

  const myClaimedItems = useMemo(
    () =>
      snapshot.christmas.stockings.items
        .filter((item) => item.recipient === seat && item.claimedAt !== null)
        .sort((a, b) => (b.claimedAt ?? b.sentAt) - (a.claimedAt ?? a.sentAt))
        .slice(0, 12),
    [snapshot.christmas.stockings.items, seat]
  );

  const ownedIngredients = useMemo(
    () => ALL_INGREDIENT_IDS.filter((id) => (snapshot.inventory[id] ?? 0) > 0),
    [snapshot.inventory]
  );

  const availableDishes = useMemo(
    () => snapshot.christmas.dishes.filter((d) => d.status === 'available'),
    [snapshot.christmas.dishes]
  );

  const maxMsg = V22_CONFIG.christmas.stockingMessageMaxGraphemes;
  const msgCount = countGraphemes(message);
  const msgTooLong = msgCount > maxMsg;

  const describeStockingItem = (item: StockingItem): string => {
    if (item.payloadKind === 'pet_egg') {
      const petName = item.petEggPetId ? PETS[item.petEggPetId as PetId]?.breedName : undefined;
      return petName
        ? pickText({ 'zh-CN': `宠物彩蛋 · ${pickText(petName, locale)}`, 'es-CL': `Sorpresa · ${pickText(petName, locale)}` }, locale)
        : pickText({ 'zh-CN': '宠物小彩蛋', 'es-CL': 'Sorpresa de mascota' }, locale);
    }
    if (item.payloadKind === 'sample' && item.sampleKind) {
      const def = STOCKING_SAMPLE_LIST.find((s) => s.id === item.sampleKind);
      return def ? pickText(def.name, locale) : pickText({ 'zh-CN': '节日小礼物', 'es-CL': 'Detalle festivo' }, locale);
    }
    if (item.payloadKind === 'ingredient' && item.ingredientId) {
      const def = INGREDIENTS[item.ingredientId];
      return def ? pickText(def.name, locale) : pickText({ 'zh-CN': '食材一份', 'es-CL': 'Un ingrediente' }, locale);
    }
    if (item.payloadKind === 'festive_dish' && item.festiveRecipeId) {
      const def = FESTIVE_RECIPES[item.festiveRecipeId];
      return def ? pickText(def.name, locale) : pickText({ 'zh-CN': '节日料理', 'es-CL': 'Plato navideño' }, locale);
    }
    return pickText({ 'zh-CN': '小惊喜', 'es-CL': 'Sorpresa' }, locale);
  };

  const canSendNow = () => {
    if (!active || sentToday || busy || msgTooLong) return false;
    if (payloadKind === 'sample') return true;
    if (payloadKind === 'ingredient') return Boolean(ingredientId) && confirmDeduct;
    if (payloadKind === 'festive_dish') return Boolean(festiveDishId) && confirmDeduct;
    return false;
  };

  const handleSend = async () => {
    if (!canSendNow()) return;
    setBusy(true);
    try {
      const payload: SendStockingPayload = {
        payloadKind,
        message,
        ...(payloadKind === 'sample' ? { sampleKind } : {}),
        ...(payloadKind === 'ingredient' && ingredientId ? { ingredientId } : {}),
        ...(payloadKind === 'festive_dish' && festiveDishId ? { festiveDishId } : {}),
      };
      const res = await onSendStocking(payload);
      if (res.ok) {
        setMessage('');
        setIngredientId('');
        setFestiveDishId('');
        setConfirmDeduct(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async (itemId: string) => {
    setBusy(true);
    try {
      await onClaimStocking(itemId);
    } finally {
      setBusy(false);
    }
  };

  const handleClaimEgg = async () => {
    setBusy(true);
    try {
      await onClaimPetEgg();
    } finally {
      setBusy(false);
    }
  };

  const cnHasStuff = cnUnread > 0 || (seat === 'cn' && Boolean(petEgg && !petEgg.claimed));
  const clHasStuff = clUnread > 0 || (seat === 'cl' && Boolean(petEgg && !petEgg.claimed));

  return (
    <>
      <div className="xmas-sock-pair">
        <div className="xmas-sock-card cn">
          <img
            src={getV22AssetUrl(cnHasStuff ? 'sock_cn_full' : 'sock_cn_empty')}
            alt={pickText({ 'zh-CN': '上海红圣诞袜', 'es-CL': 'Bota roja de Shanghái' }, locale)}
            className="xmas-sock-img"
          />
          <div style={{ fontWeight: 800, fontSize: 13 }}>
            {pickText({ 'zh-CN': '上海红袜子', 'es-CL': 'Bota roja · Shanghái' }, locale)}
          </div>
          <span className={`xmas-pill ${cnUnread > 0 ? 'cranberry' : ''}`}>
            {cnUnread > 0
              ? pickText({ 'zh-CN': `${cnUnread} 份待拆`, 'es-CL': `${cnUnread} sin abrir` }, locale)
              : pickText({ 'zh-CN': '暂空', 'es-CL': 'Vacía' }, locale)}
          </span>
        </div>

        <div className="xmas-sock-card cl">
          <img
            src={getV22AssetUrl(clHasStuff ? 'sock_cl_full' : 'sock_cl_empty')}
            alt={pickText({ 'zh-CN': '圣地亚哥薄荷圣诞袜', 'es-CL': 'Bota menta de Santiago' }, locale)}
            className="xmas-sock-img"
          />
          <div style={{ fontWeight: 800, fontSize: 13 }}>
            {pickText({ 'zh-CN': '圣地亚哥薄荷袜', 'es-CL': 'Bota menta · Santiago' }, locale)}
          </div>
          <span className={`xmas-pill ${clUnread > 0 ? 'mint' : ''}`}>
            {clUnread > 0
              ? pickText({ 'zh-CN': `${clUnread} 份待拆`, 'es-CL': `${clUnread} sin abrir` }, locale)
              : pickText({ 'zh-CN': '暂空', 'es-CL': 'Vacía' }, locale)}
          </span>
        </div>
      </div>

      {/* Deterministic daily pet egg */}
      {petEgg && (
        <div className="xmas-card">
          <div className="xmas-row between">
            <h3 className="xmas-card-title">
              {pickText({ 'zh-CN': '今日宠物小彩蛋', 'es-CL': 'Sorpresa de mascota de hoy' }, locale)}
            </h3>
            <span className="xmas-pill gold">
              {PETS[petEgg.petId as PetId]
                ? pickText(PETS[petEgg.petId as PetId].breedName, locale)
                : pickText({ 'zh-CN': '小访客', 'es-CL': 'Visita' }, locale)}
            </span>
          </div>
          {petEgg.claimed ? (
            <div className="xmas-banner mint">
              <div>{pickText(petEgg.message, locale)}</div>
              <div className="xmas-small-muted" style={{ marginTop: 4 }}>
                {pickText({ 'zh-CN': '今天的彩蛋已经收下啦。', 'es-CL': 'Ya recibiste la sorpresa de hoy.' }, locale)}
              </div>
            </div>
          ) : (
            <>
              <p className="xmas-card-sub">
                {pickText(
                  {
                    'zh-CN': '袜口好像鼓起来了一小块，是哪位毛茸茸伙伴路过塞的呢？',
                    'es-CL': 'Algo se mueve dentro de la bota; un amiguito pasó dejando un secreto.',
                  },
                  locale
                )}
              </p>
              <button
                type="button"
                className="xmas-btn gold"
                disabled={busy}
                onClick={() => void handleClaimEgg()}
              >
                {pickText({ 'zh-CN': '拆开宠物彩蛋', 'es-CL': 'Abrir sorpresa' }, locale)}
              </button>
            </>
          )}
        </div>
      )}

      {/* Unread backlog queue (never overwrites old notes) */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '我的未拆队列', 'es-CL': 'Mi cola por abrir' }, locale)}
          </h3>
          <span className="xmas-pill pine">{myUnreadItems.length}</span>
        </div>
        <p className="xmas-card-sub">
          {pickText(
            {
              'zh-CN': '每天的新小礼物会按顺序排队，绝不会覆盖旧纸条；活动结束后也能随时一一拆开。',
              'es-CL': 'Cada detalle hace fila sin borrar las notas anteriores; puedes abrirlos incluso después de la temporada.',
            },
            locale
          )}
        </p>

        {myUnreadItems.length === 0 ? (
          <div className="xmas-small-muted">
            {pickText({ 'zh-CN': '暂时没有未拆的小礼物啦。', 'es-CL': 'No hay detalles pendientes por ahora.' }, locale)}
          </div>
        ) : (
          <div className="xmas-note-list">
            {myUnreadItems.map((item, idx) => (
              <div key={item.id} className="xmas-dish-item">
                <div className="xmas-row between">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 13 }}>
                      #{idx + 1} · {describeStockingItem(item)}
                    </div>
                    <div className="xmas-small-muted">
                      {pickText(
                        {
                          'zh-CN': `来自 ${item.sender === 'pet_egg' ? '毛茸茸伙伴' : pickText(PLAYERS[item.sender].shortLabel, locale)}`,
                          'es-CL': `De ${item.sender === 'pet_egg' ? 'Mascota' : pickText(PLAYERS[item.sender].shortLabel, locale)}`,
                        },
                        locale
                      )}{' '}
                      · {formatStampLine(item.sentAt, locale)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`xmas-btn sm ${idx === 0 ? 'cranberry' : 'ghost'}`}
                    disabled={busy}
                    onClick={() => void handleClaim(item.id)}
                  >
                    {pickText({ 'zh-CN': '收下这一份', 'es-CL': 'Recibir' }, locale)}
                  </button>
                </div>
                {item.message && (
                  <div className="xmas-small-muted" style={{ fontStyle: 'italic' }}>
                    {pickText(
                      { 'zh-CN': '内含一句小纸条，收下后展开。', 'es-CL': 'Incluye una notita; se abre al recibirla.' },
                      locale
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sender daily drop */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <h3 className="xmas-card-title">
            {pickText(
              { 'zh-CN': `给 ${partnerName} 塞一个小惊喜`, 'es-CL': `Dejar un detalle a ${partnerName}` },
              locale
            )}
          </h3>
          <span className="xmas-pill">
            {pickText({ 'zh-CN': '每人每天 1 次', 'es-CL': '1 al día' }, locale)}
          </span>
        </div>

        {ended && (
          <div className="xmas-banner warn">
            {pickText(
              {
                'zh-CN': '本季已收官，不能再塞新礼物；未拆的袜子仍会好好留着。',
                'es-CL': 'La temporada terminó; ya no se envían nuevos detalles, pero lo pendiente sigue guardado.',
              },
              locale
            )}
          </div>
        )}

        {active && sentToday && (
          <div className="xmas-banner mint">
            {pickText(
              {
                'zh-CN': `今天已经给 ${partnerName} 的圣诞袜塞好小惊喜啦，明天清晨 6 点后可以再放一份。`,
                'es-CL': `Ya dejaste un detalle hoy en la bota de ${partnerName}. Podrás enviar otro mañana.`,
              },
              locale
            )}
          </div>
        )}

        {active && !sentToday && (
          <>
            <div className="xmas-chip-group">
              <button
                type="button"
                className={`xmas-chip ${payloadKind === 'sample' ? 'selected' : ''}`}
                onClick={() => {
                  setPayloadKind('sample');
                  setConfirmDeduct(false);
                }}
              >
                {pickText({ 'zh-CN': '免费样品', 'es-CL': 'Detalle gratis' }, locale)}
              </button>
              <button
                type="button"
                className={`xmas-chip ${payloadKind === 'ingredient' ? 'selected' : ''}`}
                onClick={() => {
                  setPayloadKind('ingredient');
                  setConfirmDeduct(false);
                }}
              >
                {pickText({ 'zh-CN': '真实食材', 'es-CL': 'Ingrediente real' }, locale)}
              </button>
              <button
                type="button"
                className={`xmas-chip ${payloadKind === 'festive_dish' ? 'selected' : ''}`}
                onClick={() => {
                  setPayloadKind('festive_dish');
                  setConfirmDeduct(false);
                }}
              >
                {pickText({ 'zh-CN': '节日料理', 'es-CL': 'Plato navideño' }, locale)}
              </button>
            </div>

            {payloadKind === 'sample' && (
              <div className="xmas-chip-group">
                {STOCKING_SAMPLE_LIST.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`xmas-chip ${sampleKind === s.id ? 'selected' : ''}`}
                    onClick={() => setSampleKind(s.id)}
                  >
                    {pickText(s.name, locale)}
                  </button>
                ))}
              </div>
            )}

            {payloadKind === 'ingredient' && (
              <>
                {ownedIngredients.length === 0 ? (
                  <div className="xmas-small-muted">
                    {pickText({ 'zh-CN': '冰箱里暂时没有可收集食材。', 'es-CL': 'No hay ingredientes disponibles ahora.' }, locale)}
                  </div>
                ) : (
                  <div className="xmas-chip-group">
                    {ownedIngredients.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={`xmas-chip ${ingredientId === id ? 'selected' : ''}`}
                        onClick={() => {
                          setIngredientId(id);
                          setConfirmDeduct(false);
                        }}
                      >
                        {pickText(INGREDIENTS[id].name, locale)} ×{snapshot.inventory[id] ?? 0}
                      </button>
                    ))}
                  </div>
                )}
                {ingredientId && (
                  <label className="xmas-banner warn" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={confirmDeduct}
                      onChange={(e) => setConfirmDeduct(e.target.checked)}
                    />
                    <span>
                      {pickText(
                        {
                          'zh-CN': `确认从共享冰箱扣除 1 份「${pickText(INGREDIENTS[ingredientId].name, locale)}」（TA 领取后会回到库存）。`,
                          'es-CL': `Confirmo descontar 1 "${pickText(INGREDIENTS[ingredientId].name, locale)}" de la despensa (vuelve al recibirlo).`,
                        },
                        locale
                      )}
                    </span>
                  </label>
                )}
              </>
            )}

            {payloadKind === 'festive_dish' && (
              <>
                {availableDishes.length === 0 ? (
                  <div className="xmas-small-muted">
                    {pickText(
                      { 'zh-CN': '节日厨房里还没有待送出的料理，先去做一份吧。', 'es-CL': 'Aún no hay platos navideños listos en la cocina.' },
                      locale
                    )}
                  </div>
                ) : (
                  <div className="xmas-chip-group">
                    {availableDishes.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={`xmas-chip ${festiveDishId === d.id ? 'selected' : ''}`}
                        onClick={() => {
                          setFestiveDishId(d.id);
                          setConfirmDeduct(false);
                        }}
                      >
                        {FESTIVE_RECIPES[d.recipeId].code} · {pickText(FESTIVE_RECIPES[d.recipeId].name, locale)}
                      </button>
                    ))}
                  </div>
                )}
                {festiveDishId && (
                  <label className="xmas-banner warn" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={confirmDeduct}
                      onChange={(e) => setConfirmDeduct(e.target.checked)}
                    />
                    <span>
                      {pickText(
                        {
                          'zh-CN': '确认把这一份料理放进 TA 的袜子（放进后就不能再自己享用或倒进马克杯）。',
                          'es-CL': 'Confirmo poner este plato en la bota (ya no podrá usarse en otro lugar).',
                        },
                        locale
                      )}
                    </span>
                  </label>
                )}
              </>
            )}

            <div>
              <textarea
                className="xmas-textarea"
                style={{ minHeight: 64 }}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={pickText(
                  { 'zh-CN': '塞一张短短的小纸条（可留空）…', 'es-CL': 'Escribe una notita corta (opcional)…' },
                  locale
                )}
              />
              <div className="xmas-row between" style={{ marginTop: 4 }}>
                <span className="xmas-small-muted">
                  {payloadKind === 'sample'
                    ? pickText(
                        { 'zh-CN': '免费样品不扣库存，也不额外加星。', 'es-CL': 'Los detalles gratis no gastan inventario ni suman estrellas.' },
                        locale
                      )
                    : ''}
                </span>
                <span className={`xmas-counter ${msgTooLong ? 'over' : ''}`}>
                  {msgCount}/{maxMsg}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="xmas-btn primary block"
              disabled={!canSendNow()}
              onClick={() => void handleSend()}
            >
              {pickText(
                { 'zh-CN': `放进 ${partnerName} 的圣诞袜`, 'es-CL': `Poner en la bota de ${partnerName}` },
                locale
              )}
            </button>
          </>
        )}
      </div>

      {/* Claimed history */}
      {myClaimedItems.length > 0 && (
        <div className="xmas-card">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '已经拆开的小纸条', 'es-CL': 'Detalles ya recibidos' }, locale)}
          </h3>
          <div className="xmas-note-list">
            {myClaimedItems.map((item) => (
              <div key={item.id} className="xmas-dish-item">
                <div className="xmas-row between">
                  <strong style={{ fontSize: 12.5 }}>{describeStockingItem(item)}</strong>
                  <span className="xmas-small-muted">
                    {formatStampLine(item.claimedAt ?? item.sentAt, locale)}
                  </span>
                </div>
                {(item.message || item.payloadKind === 'pet_egg') && (
                  <div style={{ fontSize: 12.5, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {item.payloadKind === 'pet_egg' && item.petEggPetId
                      ? (() => {
                          const eggDef = PET_EGG_MESSAGES.find((e) => e.petId === item.petEggPetId);
                          return eggDef ? pickText(eggDef.message, locale) : item.message;
                        })()
                      : item.message}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};

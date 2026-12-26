import React, { useMemo, useState } from 'react';
import { getPartnerId, PLAYERS } from '@/data/config';
import { ALL_INGREDIENT_IDS, INGREDIENTS } from '@/data/ingredients';
import { RECIPES } from '@/data/recipes';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import { V22_CONFIG } from '@/data/v22/config';
import { FESTIVE_RECIPE_LIST, FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { formatStampLine } from '@/game/v2/format';
import { isSeasonActive, isSeasonEnded, type SendStockingPayload } from '@/game/v22/christmasEngine';
import { isGoodOwned } from '@/game/v22/goodsEngine';
import { getBasketLocalDate } from '@/services/time/gameClock';
import { pickText } from '@/i18n';
import type {
  ChristmasActionResult,
  ChristmasEventState,
  FestiveDishInstance,
  FestiveRecipeId,
  GoodsActionResult,
  IngredientId,
  Locale,
  MealOrder,
  MugDrinkId,
  MugDrinkSlot,
  PlayerId,
  RoomSnapshot,
  StockingItem,
} from '@/types/game';

interface FestiveKitchenPanelProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onClaimStarter: () => Promise<ChristmasActionResult<{ stock: number }>>;
  onClaimDaily: () => Promise<ChristmasActionResult<{ stock: number }>>;
  onExchangeSurplus: (
    ingredients: string[],
    confirmOrderImpact?: boolean
  ) => Promise<ChristmasActionResult<{ stock: number }>>;
  onCookDish: (
    recipeId: Exclude<FestiveRecipeId, 'x06'>
  ) => Promise<ChristmasActionResult<FestiveDishInstance>>;
  onConsumeDish: (
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note?: string
  ) => Promise<ChristmasActionResult<FestiveDishInstance>>;
  onSendStocking: (payload: SendStockingPayload) => Promise<ChristmasActionResult<StockingItem>>;
  onSendMugDrink: (
    drinkId: MugDrinkId,
    opts?: { note?: string; festiveDishId?: string | null }
  ) => Promise<GoodsActionResult<MugDrinkSlot>>;
  onPrepareDinnerPart: (
    part: 'main' | 'dessert_drink'
  ) => Promise<ChristmasActionResult<ChristmasEventState['dinner']>>;
  onEnjoyDinner: () => Promise<ChristmasActionResult<{ completedBoth: boolean }>>;
}

export const FestiveKitchenPanel: React.FC<FestiveKitchenPanelProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  onClaimStarter,
  onClaimDaily,
  onExchangeSurplus,
  onCookDish,
  onConsumeDish,
  onSendStocking,
  onSendMugDrink,
  onPrepareDinnerPart,
  onEnjoyDinner,
}) => {
  const [busy, setBusy] = useState(false);
  const [showConverter, setShowConverter] = useState(false);
  const [selectedIngs, setSelectedIngs] = useState<IngredientId[]>([]);
  const [impactOrders, setImpactOrders] = useState<MealOrder[] | null>(null);
  const [leaveNoteDishId, setLeaveNoteDishId] = useState<string | null>(null);
  const [leaveNote, setLeaveNote] = useState('');

  const partner = getPartnerId(seat);
  const partnerName = pickText(PLAYERS[partner].shortLabel, locale);
  const active = isSeasonActive(snapshot, nowMs);
  const ended = isSeasonEnded(snapshot, nowMs);
  const todayKey = getBasketLocalDate(seat, nowMs);

  const starterClaimed = snapshot.christmas.starterPackClaimed[seat];
  const dailyClaimed = snapshot.christmas.dailyPackClaimedDay[seat] === todayKey;
  const stock = snapshot.christmas.festiveMaterialStock;
  const stockingSentToday = snapshot.christmas.stockings.lastSentDayBySeat[seat] === todayKey;
  const ownsMugPair = isGoodOwned(snapshot, 'home_mug_pair');
  const partnerMugSlot = snapshot.goods.mugPair[partner];
  const partnerMugBusy = Boolean(partnerMugSlot && partnerMugSlot.claimedAt === null);

  const normalRecipes = useMemo(
    () => FESTIVE_RECIPE_LIST.filter((r) => !r.isDualDinner),
    []
  );
  const dinnerRecipe = FESTIVE_RECIPES.x06;
  const dinner = snapshot.christmas.dinner;

  const ownedIngredients = useMemo(
    () => ALL_INGREDIENT_IDS.filter((id) => (snapshot.inventory[id] ?? 0) > 0),
    [snapshot.inventory]
  );

  const activeDishes = useMemo(
    () =>
      snapshot.christmas.dishes
        .filter(
          (d) =>
            d.status === 'available' ||
            (d.status === 'left_for_partner' && (d.targetSeat === seat || d.cookedBy === seat))
        )
        .sort((a, b) => b.cookedAt - a.cookedAt),
    [snapshot.christmas.dishes, seat]
  );

  const usedDishes = useMemo(
    () =>
      snapshot.christmas.dishes
        .filter((d) => d.status === 'consumed' || d.status === 'gifted_stocking' || d.status === 'served_mug')
        .sort((a, b) => (b.consumedAt ?? b.cookedAt) - (a.consumedAt ?? a.cookedAt))
        .slice(0, 6),
    [snapshot.christmas.dishes]
  );

  const selectedCounts = useMemo(() => {
    const map = new Map<IngredientId, number>();
    for (const id of selectedIngs) map.set(id, (map.get(id) ?? 0) + 1);
    return map;
  }, [selectedIngs]);

  const togglePickIngredient = (id: IngredientId) => {
    setImpactOrders(null);
    const have = snapshot.inventory[id] ?? 0;
    const picked = selectedCounts.get(id) ?? 0;
    if (selectedIngs.length < V22_CONFIG.christmas.surplusToFestiveCost && picked < have) {
      setSelectedIngs((prev) => [...prev, id]);
    } else if (picked > 0) {
      const idx = selectedIngs.lastIndexOf(id);
      if (idx >= 0) {
        setSelectedIngs((prev) => prev.filter((_, i) => i !== idx));
      }
    }
  };

  const handleExchange = async (confirmOrderImpact: boolean) => {
    if (selectedIngs.length !== V22_CONFIG.christmas.surplusToFestiveCost) return;
    setBusy(true);
    try {
      const res = await onExchangeSurplus(selectedIngs, confirmOrderImpact);
      if (!res.ok && res.errorKey === 'error.orderImpactWarning' && res.affectedOrders) {
        setImpactOrders(res.affectedOrders);
        return;
      }
      if (res.ok) {
        setSelectedIngs([]);
        setImpactOrders(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSimple = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const dinnerStatusText = () => {
    if (!dinner) {
      return active
        ? pickText({ 'zh-CN': '还没开席，任一方先准备一道吧！', 'es-CL': 'Aún no empieza; ¡cualquiera puede preparar la primera parte!' }, locale)
        : pickText({ 'zh-CN': '本季未开启圣诞大餐。', 'es-CL': 'La cena no se inició esta temporada.' }, locale);
    }
    if (dinner.completedAt) {
      return pickText({ 'zh-CN': '两人都享用完双半球圣诞大餐啦！已永久收藏回忆。', 'es-CL': '¡Ambos disfrutaron la cena! El recuerdo quedó guardado.' }, locale);
    }
    if (dinner.readyAt) {
      return pickText({ 'zh-CN': '主菜与甜点饮品都齐啦，随时错峰各享用一次！', 'es-CL': '¡Todo listo! Cada uno puede disfrutar su parte a su ritmo.' }, locale);
    }
    return pickText({ 'zh-CN': '已经备好一半啦，等另一位接手完成另一半。', 'es-CL': 'Ya está lista la mitad; falta que tu pareja prepare la otra.' }, locale);
  };

  const dishStatusLabel = (dish: FestiveDishInstance) => {
    switch (dish.status) {
      case 'available':
        return pickText({ 'zh-CN': '待享用/送出', 'es-CL': 'Disponible' }, locale);
      case 'left_for_partner':
        return dish.targetSeat === seat
          ? pickText({ 'zh-CN': 'TA 留给你的', 'es-CL': 'Para ti' }, locale)
          : pickText({ 'zh-CN': `已留给 ${partnerName}`, 'es-CL': `Para ${partnerName}` }, locale);
      case 'gifted_stocking':
        return pickText({ 'zh-CN': '已放进圣诞袜', 'es-CL': 'En la bota' }, locale);
      case 'served_mug':
        return pickText({ 'zh-CN': '已倒入马克杯', 'es-CL': 'Servido en tazón' }, locale);
      case 'consumed':
        return pickText({ 'zh-CN': '已享用', 'es-CL': 'Disfrutado' }, locale);
    }
  };

  return (
    <>
      <div className="xmas-banner mint">
        {pickText(
          {
            'zh-CN': '节日厨房完全独立于日常菜谱（D01–D20）与 4 小时接力锅。每份料理只能享用、留给 TA、放进袜子或倒入马克杯一次。',
            'es-CL': 'Esta cocina es independiente de las recetas diarias y la olla de 4 h. Cada plato se usa una sola vez.',
          },
          locale
        )}
      </div>

      {/* Material stock & packs */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <div>
            <h3 className="xmas-card-title">
              {pickText({ 'zh-CN': '节日材料篮', 'es-CL': 'Materiales festivos' }, locale)}
            </h3>
            <p className="xmas-card-sub">
              {pickText(
                { 'zh-CN': '制作每道节日料理消耗 1 份节日材料；活动结束后仍可用富余食材兑换并继续制作已解锁食谱。', 'es-CL': 'Cada receta usa 1 material festivo; después de la temporada puedes seguir canjeando sobrantes.' },
                locale
              )}
            </p>
          </div>
          <span className="xmas-pill gold" style={{ fontSize: 14 }}>
            {stock} {pickText({ 'zh-CN': '份', 'es-CL': 'u.' }, locale)}
          </span>
        </div>

        <div className="xmas-row">
          {active && (
            <button
              type="button"
              className="xmas-btn gold sm"
              disabled={busy || starterClaimed}
              onClick={() => void handleSimple(onClaimStarter)}
            >
              {starterClaimed
                ? pickText({ 'zh-CN': '新手礼包已领', 'es-CL': 'Kit inicial listo' }, locale)
                : pickText({ 'zh-CN': '领免费新手礼包（+5）', 'es-CL': 'Kit inicial gratis (+5)' }, locale)}
            </button>
          )}
          {active && (
            <button
              type="button"
              className="xmas-btn primary sm"
              disabled={busy || dailyClaimed}
              onClick={() => void handleSimple(onClaimDaily)}
            >
              {dailyClaimed
                ? pickText({ 'zh-CN': '今日免费已领', 'es-CL': 'Diario listo' }, locale)
                : pickText({ 'zh-CN': '领今日免费材料（+1）', 'es-CL': 'Material diario (+1)' }, locale)}
            </button>
          )}
          <button
            type="button"
            className="xmas-btn ghost sm"
            onClick={() => {
              setShowConverter((v) => !v);
              setImpactOrders(null);
            }}
          >
            {pickText(
              { 'zh-CN': '2 份富余食材 → 1 份材料', 'es-CL': '2 ingredientes → 1 material' },
              locale
            )}
          </button>
        </div>

        {showConverter && (
          <div className="xmas-dish-item" style={{ background: '#faf2e4' }}>
            <div className="xmas-small-muted" style={{ fontWeight: 700 }}>
              {pickText(
                {
                  'zh-CN': `点击选择 2 份可收集食材（已选 ${selectedIngs.length}/2）：`,
                  'es-CL': `Elige 2 ingredientes coleccionables (${selectedIngs.length}/2):`,
                },
                locale
              )}
            </div>
            {ownedIngredients.length === 0 ? (
              <div className="xmas-small-muted">
                {pickText({ 'zh-CN': '冰箱里暂时没有可兑换的富余食材。', 'es-CL': 'No tienes ingredientes disponibles ahora.' }, locale)}
              </div>
            ) : (
              <div className="xmas-chip-group">
                {ownedIngredients.map((id) => {
                  const have = snapshot.inventory[id] ?? 0;
                  const picked = selectedCounts.get(id) ?? 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`xmas-chip ${picked > 0 ? 'selected' : ''}`}
                      onClick={() => togglePickIngredient(id)}
                    >
                      {pickText(INGREDIENTS[id].name, locale)} ×{have}
                      {picked > 0 ? ` (${picked})` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {impactOrders && impactOrders.length > 0 && (
              <div className="xmas-banner warn">
                <div style={{ fontWeight: 800, marginBottom: 4 }}>
                  {pickText(
                    { 'zh-CN': '注意：这些食材正在被未完成点单使用', 'es-CL': 'Aviso: estos ingredientes sirven para pedidos abiertos' },
                    locale
                  )}
                </div>
                <div style={{ fontSize: 12, marginBottom: 6 }}>
                  {impactOrders
                    .map((o) => `${RECIPES[o.recipeId].code} ${pickText(RECIPES[o.recipeId].name, locale)}`)
                    .join(' · ')}
                </div>
                <div className="xmas-row">
                  <button
                    type="button"
                    className="xmas-btn cranberry sm"
                    disabled={busy}
                    onClick={() => void handleExchange(true)}
                  >
                    {pickText({ 'zh-CN': '仍然兑换', 'es-CL': 'Canjear igual' }, locale)}
                  </button>
                  <button
                    type="button"
                    className="xmas-btn ghost sm"
                    onClick={() => setImpactOrders(null)}
                  >
                    {pickText({ 'zh-CN': '先不换了', 'es-CL': 'Cancelar' }, locale)}
                  </button>
                </div>
              </div>
            )}

            {!impactOrders && (
              <div className="xmas-row">
                <button
                  type="button"
                  className="xmas-btn primary sm"
                  disabled={busy || selectedIngs.length !== V22_CONFIG.christmas.surplusToFestiveCost}
                  onClick={() => void handleExchange(false)}
                >
                  {pickText({ 'zh-CN': '兑换 1 份节日材料', 'es-CL': 'Canjear 1 material' }, locale)}
                </button>
                {selectedIngs.length > 0 && (
                  <button
                    type="button"
                    className="xmas-btn ghost sm"
                    onClick={() => setSelectedIngs([])}
                  >
                    {pickText({ 'zh-CN': '清空', 'es-CL': 'Limpiar' }, locale)}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* X01..X05 Recipes */}
      <div className="xmas-card">
        <h3 className="xmas-card-title">
          {pickText({ 'zh-CN': '节日小食与特饮（X01–X05）', 'es-CL': 'Recetas navideñas (X01–X05)' }, locale)}
        </h3>
        <div className="xmas-recipe-grid">
          {normalRecipes.map((r) => {
            const unlocked = snapshot.christmas.unlockedRecipes[r.id];
            const cookCount = unlocked?.cookCount ?? 0;
            const canCook = (active || Boolean(unlocked)) && stock >= r.materialCost;
            return (
              <div key={r.id} className="xmas-recipe-card">
                <img
                  src={getV22AssetUrl(r.assetId as V22AssetId)}
                  alt={pickText(r.name, locale)}
                  className="xmas-recipe-img"
                />
                <div className="xmas-recipe-info">
                  <div className="xmas-row between" style={{ gap: 4 }}>
                    <strong style={{ fontSize: 13 }}>
                      {r.code} · {pickText(r.name, locale)}
                    </strong>
                    {cookCount > 0 && (
                      <span className="xmas-pill pine" style={{ padding: '2px 7px', fontSize: 10.5 }}>
                        ×{cookCount}
                      </span>
                    )}
                  </div>
                  <div className="xmas-small-muted">{pickText(r.description, locale)}</div>
                  {r.canServeInMug && (
                    <span className="xmas-pill mint" style={{ alignSelf: 'flex-start', padding: '2px 7px', fontSize: 10.5 }}>
                      {pickText({ 'zh-CN': '可倒入双人马克杯', 'es-CL': 'Sirve en tazón' }, locale)}
                    </span>
                  )}
                  <button
                    type="button"
                    className="xmas-btn primary sm"
                    style={{ alignSelf: 'flex-start', marginTop: 4 }}
                    disabled={busy || !canCook}
                    onClick={() =>
                      void handleSimple(() => onCookDish(r.id as Exclude<FestiveRecipeId, 'x06'>))
                    }
                  >
                    {ended && !unlocked
                      ? pickText({ 'zh-CN': '本季未解锁', 'es-CL': 'No desbloqueada' }, locale)
                      : stock < r.materialCost
                        ? pickText({ 'zh-CN': '材料不足', 'es-CL': 'Faltan materiales' }, locale)
                        : pickText({ 'zh-CN': '制作 1 份（-1）', 'es-CL': 'Preparar (-1)' }, locale)}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Per-instance crafted dish list */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '已做好的节日料理', 'es-CL': 'Platos preparados' }, locale)}
          </h3>
          <span className="xmas-pill">{activeDishes.length}</span>
        </div>

        {activeDishes.length === 0 ? (
          <div className="xmas-small-muted">
            {pickText({ 'zh-CN': '还没有待享用的料理，做一份热可可或姜饼人吧。', 'es-CL': 'Aún no hay platos esperando; prepara uno arriba.' }, locale)}
          </div>
        ) : (
          <div className="xmas-note-list">
            {activeDishes.map((dish) => {
              const def = FESTIVE_RECIPES[dish.recipeId];
              const mugDrinkId = def.canServeInMug;
              const canEatLeft = dish.status === 'left_for_partner' && dish.targetSeat === seat;
              const isAvailable = dish.status === 'available';

              return (
                <div key={dish.id} className="xmas-dish-item">
                  <div className="xmas-row between">
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                      <img
                        src={getV22AssetUrl(def.assetId as V22AssetId)}
                        alt={pickText(def.name, locale)}
                        style={{ width: 40, height: 40, objectFit: 'contain', flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 12.5 }}>
                          {def.code} · {pickText(def.name, locale)}
                        </div>
                        <div className="xmas-small-muted">
                          {pickText(PLAYERS[dish.cookedBy].shortLabel, locale)} · {formatStampLine(dish.cookedAt, locale)}
                        </div>
                      </div>
                    </div>
                    <span className={`xmas-pill ${canEatLeft ? 'gold' : 'pine'}`}>
                      {dishStatusLabel(dish)}
                    </span>
                  </div>

                  {dish.note && (
                    <div className="xmas-small-muted" style={{ fontStyle: 'italic' }}>
                      “{dish.note}”
                    </div>
                  )}

                  {canEatLeft && (
                    <button
                      type="button"
                      className="xmas-btn gold sm"
                      style={{ alignSelf: 'flex-start' }}
                      disabled={busy}
                      onClick={() => void handleSimple(() => onConsumeDish(dish.id, 'eat'))}
                    >
                      {pickText({ 'zh-CN': '享用这份料理', 'es-CL': 'Disfrutar este plato' }, locale)}
                    </button>
                  )}

                  {isAvailable && (
                    <>
                      <div className="xmas-row">
                        <button
                          type="button"
                          className="xmas-btn primary sm"
                          disabled={busy}
                          onClick={() => void handleSimple(() => onConsumeDish(dish.id, 'eat'))}
                        >
                          {pickText({ 'zh-CN': '自己享用', 'es-CL': 'Comer / Beber' }, locale)}
                        </button>
                        <button
                          type="button"
                          className="xmas-btn ghost sm"
                          disabled={busy}
                          onClick={() =>
                            setLeaveNoteDishId((cur) => (cur === dish.id ? null : dish.id))
                          }
                        >
                          {pickText({ 'zh-CN': '留给 TA', 'es-CL': `Dejar a ${partnerName}` }, locale)}
                        </button>
                        <button
                          type="button"
                          className="xmas-btn cranberry sm"
                          disabled={busy || !active || stockingSentToday}
                          title={
                            !active
                              ? pickText({ 'zh-CN': '本季已收官', 'es-CL': 'Temporada cerrada' }, locale)
                              : stockingSentToday
                                ? pickText({ 'zh-CN': '今天已经塞过圣诞袜啦', 'es-CL': 'Ya usaste tu detalle diario' }, locale)
                                : ''
                          }
                          onClick={() =>
                            void handleSimple(() =>
                              onSendStocking({
                                payloadKind: 'festive_dish',
                                festiveDishId: dish.id,
                                message: '',
                              })
                            )
                          }
                        >
                          {pickText({ 'zh-CN': '放进圣诞袜', 'es-CL': 'A la bota' }, locale)}
                        </button>
                        {mugDrinkId && (
                          <button
                            type="button"
                            className="xmas-btn mint sm"
                            disabled={busy || !ownsMugPair || partnerMugBusy}
                            title={
                              !ownsMugPair
                                ? pickText({ 'zh-CN': '尚未拥有双人马克杯', 'es-CL': 'Necesitas el par de tazones' }, locale)
                                : partnerMugBusy
                                  ? pickText({ 'zh-CN': 'TA 的杯子里还有饮品', 'es-CL': 'Su tazón ya está lleno' }, locale)
                                  : ''
                            }
                            onClick={() =>
                              void handleSimple(() =>
                                onSendMugDrink(mugDrinkId, { festiveDishId: dish.id })
                              )
                            }
                          >
                            {pickText({ 'zh-CN': '倒入马克杯', 'es-CL': 'Servir en tazón' }, locale)}
                          </button>
                        )}
                      </div>

                      {leaveNoteDishId === dish.id && (
                        <div className="xmas-row" style={{ marginTop: 2 }}>
                          <input
                            type="text"
                            className="xmas-input"
                            style={{ flex: 1, minWidth: 150 }}
                            value={leaveNote}
                            onChange={(e) => setLeaveNote(e.target.value)}
                            placeholder={pickText({ 'zh-CN': '附一句小留言（可留空）', 'es-CL': 'Nota opcional…' }, locale)}
                          />
                          <button
                            type="button"
                            className="xmas-btn gold sm"
                            disabled={busy}
                            onClick={() => {
                              const noteToSend = leaveNote;
                              setLeaveNote('');
                              setLeaveNoteDishId(null);
                              void handleSimple(() =>
                                onConsumeDish(dish.id, 'leave_for_partner', noteToSend)
                              );
                            }}
                          >
                            {pickText({ 'zh-CN': '确认留给 TA', 'es-CL': 'Confirmar' }, locale)}
                          </button>
                        </div>
                      )}

                      {mugDrinkId && (!ownsMugPair || partnerMugBusy) && (
                        <div className="xmas-small-muted">
                          {!ownsMugPair
                            ? pickText({ 'zh-CN': '提示：集齐双人马克杯后即可将此特饮倒入杯中送给 TA。', 'es-CL': 'Tip: consigue el par de tazones para servir esta bebida.' }, locale)
                            : pickText({ 'zh-CN': `提示：${partnerName} 的马克杯里还有未喝的饮品。`, 'es-CL': `Tip: el tazón de ${partnerName} ya tiene una bebida.` }, locale)}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {usedDishes.length > 0 && (
          <>
            <hr className="xmas-divider" />
            <div className="xmas-small-muted" style={{ fontWeight: 700 }}>
              {pickText({ 'zh-CN': '最近已完成去向', 'es-CL': 'Historial reciente' }, locale)}
            </div>
            <div className="xmas-row" style={{ gap: 6 }}>
              {usedDishes.map((d) => (
                <span key={d.id} className="xmas-pill">
                  {FESTIVE_RECIPES[d.recipeId].code} · {dishStatusLabel(d)}
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* X06 Dual-hemisphere Christmas dinner independent panel */}
      <div className="xmas-card">
        <div className="xmas-dinner-hero">
          <img
            src={getV22AssetUrl(dinnerRecipe.assetId as V22AssetId)}
            alt={pickText(dinnerRecipe.name, locale)}
            className="xmas-dinner-img"
          />
          <div>
            <h3 className="xmas-card-title" style={{ fontSize: 15.5 }}>
              {dinnerRecipe.code} · {pickText(dinnerRecipe.name, locale)}
            </h3>
            <p className="xmas-card-sub">{dinnerStatusText()}</p>
          </div>

          <div className="xmas-dinner-seats">
            <div className="xmas-dinner-part">
              <strong style={{ fontSize: 13 }}>
                {pickText({ 'zh-CN': '主菜席位', 'es-CL': 'Plato fuerte' }, locale)}
              </strong>
              {dinner?.main ? (
                <>
                  <span className="xmas-pill pine">
                    {pickText(PLAYERS[dinner.main.preparedBy].shortLabel, locale)} ✓
                  </span>
                  <span className="xmas-small-muted">{formatStampLine(dinner.main.preparedAt, locale)}</span>
                </>
              ) : (
                <button
                  type="button"
                  className="xmas-btn primary sm"
                  disabled={
                    busy ||
                    (!active && !dinner) ||
                    dinner?.dessertDrink?.preparedBy === seat
                  }
                  onClick={() => void handleSimple(() => onPrepareDinnerPart('main'))}
                >
                  {dinner?.dessertDrink?.preparedBy === seat
                    ? pickText({ 'zh-CN': `留给 ${partnerName} 准备`, 'es-CL': `Para ${partnerName}` }, locale)
                    : pickText({ 'zh-CN': '由我准备主菜', 'es-CL': 'Preparar plato fuerte' }, locale)}
                </button>
              )}
            </div>

            <div className="xmas-dinner-part">
              <strong style={{ fontSize: 13 }}>
                {pickText({ 'zh-CN': '甜点与饮料席位', 'es-CL': 'Postre y bebida' }, locale)}
              </strong>
              {dinner?.dessertDrink ? (
                <>
                  <span className="xmas-pill mint">
                    {pickText(PLAYERS[dinner.dessertDrink.preparedBy].shortLabel, locale)} ✓
                  </span>
                  <span className="xmas-small-muted">{formatStampLine(dinner.dessertDrink.preparedAt, locale)}</span>
                </>
              ) : (
                <button
                  type="button"
                  className="xmas-btn mint sm"
                  disabled={
                    busy ||
                    (!active && !dinner) ||
                    dinner?.main?.preparedBy === seat
                  }
                  onClick={() => void handleSimple(() => onPrepareDinnerPart('dessert_drink'))}
                >
                  {dinner?.main?.preparedBy === seat
                    ? pickText({ 'zh-CN': `留给 ${partnerName} 准备`, 'es-CL': `Para ${partnerName}` }, locale)
                    : pickText({ 'zh-CN': '由我准备甜点与饮料', 'es-CL': 'Preparar postre y bebida' }, locale)}
                </button>
              )}
            </div>
          </div>

          {dinner?.readyAt && (
            <div style={{ width: '100%' }}>
              <div className="xmas-row" style={{ justifyContent: 'center', marginBottom: 8 }}>
                {(['cn', 'cl'] as PlayerId[]).map((sid) => {
                  const ate = dinner.enjoyedBy[sid] !== null;
                  return (
                    <span key={sid} className={`xmas-pill ${ate ? 'gold' : ''}`}>
                      {pickText(PLAYERS[sid].shortLabel, locale)}:{' '}
                      {ate
                        ? pickText({ 'zh-CN': '已享用 ✓', 'es-CL': 'Listo ✓' }, locale)
                        : pickText({ 'zh-CN': '待入席', 'es-CL': 'Pendiente' }, locale)}
                    </span>
                  );
                })}
              </div>
              {dinner.enjoyedBy[seat] === null ? (
                <button
                  type="button"
                  className="xmas-btn gold block"
                  disabled={busy}
                  onClick={() => void handleSimple(onEnjoyDinner)}
                >
                  {pickText(
                    { 'zh-CN': '享用我的那一份圣诞大餐', 'es-CL': 'Disfrutar mi parte de la cena' },
                    locale
                  )}
                </button>
              ) : (
                <div className="xmas-banner pine">
                  {dinner.completedAt
                    ? pickText(
                        { 'zh-CN': '「双人晚餐纪念」已收入回忆相册！', 'es-CL': '¡El recuerdo "Nuestra cena de Navidad" ya está en el álbum!' },
                        locale
                      )
                    : pickText(
                        { 'zh-CN': `你已经先开动啦，等 ${partnerName} 有空再来享用另一份吧。`, 'es-CL': `Ya disfrutaste tu parte; falta ${partnerName}.` },
                        locale
                      )}
                </div>
              )}
            </div>
          )}

          <div className="xmas-small-muted">
            {pickText(
              {
                'zh-CN': '活动进行期间若节日材料不足，准备圣诞大餐会自动提供一次免费节日备料。',
                'es-CL': 'Durante la temporada, si faltan materiales, la cena usa insumos festivos gratis.',
              },
              locale
            )}
          </div>
        </div>
      </div>
    </>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS, getPartnerId } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { RECIPES, RECIPE_LIST } from '@/data/recipes';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getOrdersAffectedByIngredients } from '@/game/v2/orders';
import { getWeeklyExchangeCount, getWeeklyLoopStampCount, MAX_WEEKLY_EXCHANGES, MAX_WEEKLY_LOOP_STAMPS, STAMP_CARD_SIZE } from '@/game/v2/stampCard';
import { formatDualTimeStamp } from '@/game/v2/format';
import type { ExchangeResult } from '@/game/v2/exchange';
import { pickText, t } from '@/i18n';
import type { IngredientId, Locale, MealOrder, PlayerId, RecipeId, RoomSnapshot } from '@/types/game';

interface BaseProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
}

export const StampCardPanel: React.FC<BaseProps> = ({ snapshot, seat: _seat, locale, nowMs }) => {
  const filled = snapshot.stampCard.slots.length;
  const weeklyLoops = getWeeklyLoopStampCount(snapshot, nowMs);
  const weeklyExchanges = getWeeklyExchangeCount(snapshot, nowMs);
  return (
    <div className="together-panel">
      <div className="together-heading">{t(locale, 'stamp.title')}</div>
      <div className="together-sub">{t(locale, 'stamp.hint')}</div>

      <div className="stampcard-grid" aria-label={t(locale, 'stamp.title')}>
        {Array.from({ length: STAMP_CARD_SIZE }).map((_, index) => {
          const slot = snapshot.stampCard.slots[index];
          if (!slot) {
            return (
              <div key={index} className="stampcard-slot empty">
                <span>{index + 1}</span>
              </div>
            );
          }
          const stamp = formatDualTimeStamp(slot.earnedAt);
          return (
            <div key={slot.id} className={`stampcard-slot filled ${slot.seat}`}>
              <span className={`stampcard-seat ${slot.seat}`}>
                {pickText(PLAYERS[slot.seat].shortLabel, locale)}
              </span>
              <span className="stampcard-kind">{t(locale, `stamp.slot.${slot.kind}` as const)}</span>
              <span className="stampcard-time">
                SHA {stamp.shaTime} · SCL {stamp.sclTime}
              </span>
            </div>
          );
        })}
      </div>

      <div className="stampcard-metrics">
        <span>{t(locale, 'stamp.packsEarned', { count: snapshot.stampCard.packsEarned })}</span>
        <span>{t(locale, 'stamp.weeklyLoops', { used: weeklyLoops, cap: MAX_WEEKLY_LOOP_STAMPS })}</span>
        <span>{t(locale, 'stamp.weeklyExchanges', { used: weeklyExchanges, cap: MAX_WEEKLY_EXCHANGES })}</span>
        {snapshot.series.extraCredits > 0 && (
          <span className="stampcard-extra">{t(locale, 'stamp.extraCredits', { count: snapshot.series.extraCredits })}</span>
        )}
      </div>

      <div className="story-card stampcard-rules">
        <div>{t(locale, 'stamp.rule1')}</div>
        <div>{t(locale, 'stamp.rule2')}</div>
        <div>{t(locale, 'stamp.rule3')}</div>
        <div>{t(locale, 'stamp.rule4')}</div>
        <div>{t(locale, 'stamp.rule5')}</div>
      </div>
      <div className="together-hint">{filled}/10 · {t(locale, 'stamp.todayCarryNote')}</div>
    </div>
  );
};

interface OrdersPanelProps extends BaseProps {
  onPlaceOrder: (recipeId: RecipeId) => Promise<boolean>;
  onWithdrawOrder: () => Promise<boolean>;
}

const orderStatusText = (order: MealOrder, locale: Locale) =>
  order.status === 'fulfilled' ? t(locale, 'orders.fulfilled') : t(locale, 'orders.waiting');

export const OrdersPanel: React.FC<OrdersPanelProps> = ({
  snapshot,
  seat,
  locale,
  onPlaceOrder,
  onWithdrawOrder,
}) => {
  const partner = getPartnerId(seat);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeId>('d01');
  const [editing, setEditing] = useState(false);
  const mine = snapshot.orders[seat];
  const theirs = snapshot.orders[partner];

  const renderOrder = (order: MealOrder | null, isMine: boolean) => {
    const owner = isMine ? seat : partner;
    if (!order) {
      return (
        <div className="story-card order-card empty">
          <div className="order-card-title">
            {isMine ? t(locale, 'orders.mine') : t(locale, 'orders.partner')}
          </div>
          <div className="order-card-empty">{t(locale, 'orders.none')}</div>
        </div>
      );
    }
    const recipe = RECIPES[order.recipeId];
    const fulfilledTime = order.fulfilledAt ? formatDualTimeStamp(order.fulfilledAt) : null;
    return (
      <div className={`story-card order-card ${order.status === 'fulfilled' ? 'fulfilled' : ''}`}>
        <div className="order-card-head">
          <div className="order-card-title">
            {isMine ? t(locale, 'orders.mine') : t(locale, 'orders.partner')}
          </div>
          <span className={`order-status ${order.status}`}>{orderStatusText(order, locale)}</span>
        </div>
        <div className="order-dish">
          <img src={getAssetUrl(recipe.dishAssetId)} alt={pickText(recipe.name, locale)} />
          <div>
            <div className="order-dish-name">
              {recipe.code} · {pickText(recipe.name, locale)}
            </div>
            <div className="order-card-meta">
              {t(locale, 'orders.by', {
                actor: pickText(PLAYERS[owner].shortLabel, locale),
              })}{' '}
              · {t(locale, recipe.isRelay ? 'orders.relayRule' : 'orders.quickRule')}
            </div>
          </div>
        </div>
        {order.status === 'fulfilled' && fulfilledTime && (
          <div className="order-fulfilled-time">
            {t(locale, 'orders.fulfilledAt')}: SHA {fulfilledTime.shaDate} {fulfilledTime.shaTime} · SCL{' '}
            {fulfilledTime.sclDate} {fulfilledTime.sclTime}
          </div>
        )}
        {isMine && (
          <div className="order-actions">
            <button
              type="button"
              className="story-btn soft tiny"
              onClick={() => setEditing(true)}
            >
              {t(locale, 'orders.replace')}
            </button>
            <button
              type="button"
              className="story-btn soft tiny"
              onClick={() => void onWithdrawOrder()}
            >
              {t(locale, 'orders.withdraw')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="together-panel">
      <div className="together-heading">{t(locale, 'orders.title')}</div>
      <div className="together-sub">{t(locale, 'orders.hint')}</div>
      {renderOrder(theirs, false)}
      {renderOrder(mine, true)}

      {(!mine || editing) && (
        <div className="story-card order-form">
          <div className="order-form-title">
            {mine ? t(locale, 'orders.replace') : t(locale, 'orders.new')}
          </div>
          <select
            className="story-input"
            value={selectedRecipe}
            onChange={(e) => setSelectedRecipe(e.target.value as RecipeId)}
          >
            {RECIPE_LIST.map((recipe) => (
              <option key={recipe.id} value={recipe.id}>
                {recipe.code} · {pickText(recipe.name, locale)}
              </option>
            ))}
          </select>
          <div className="order-form-actions">
            <button
              type="button"
              className="story-btn primary tiny"
              onClick={async () => {
                const ok = await onPlaceOrder(selectedRecipe);
                if (ok) setEditing(false);
              }}
            >
              {t(locale, mine ? 'orders.replace' : 'orders.place')}
            </button>
            {editing && (
              <button type="button" className="story-btn soft tiny" onClick={() => setEditing(false)}>
                {t(locale, 'hud.back')}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="together-hint">{t(locale, 'orders.onlyLocal')}</div>
    </div>
  );
};

interface WishesPanelProps extends BaseProps {
  onWishAction: (actionHint: 'basket' | 'fridge' | 'kitchen' | 'relay' | 'mailbox' | 'pets') => void;
}

export const WishesPanel: React.FC<WishesPanelProps> = ({
  snapshot,
  locale,
  onWishAction,
}) => {
  return (
    <div className="together-panel">
      <div className="together-heading">{t(locale, 'wishes.title')}</div>
      <div className="together-sub">{t(locale, 'wishes.hint')}</div>
      <div className="wish-grid">
        {snapshot.wishes.map((wish) => (
          <div key={wish.id} className="story-card wish-card">
            <div className="wish-title">{pickText(wish.title, locale)}</div>
            <div className="wish-hint">{pickText(wish.hint, locale)}</div>
            <button
              type="button"
              className="story-btn soft tiny"
              onClick={() => onWishAction(wish.actionHint)}
            >
              {t(locale, `wishes.actionHint.${wish.actionHint}` as const)}
            </button>
          </div>
        ))}
      </div>
      <div className="together-hint">{t(locale, 'wishes.replacedNote')}</div>
    </div>
  );
};

interface LeftoverPanelProps extends BaseProps {
  onExchange: (ingredients: string[]) => Promise<ExchangeResult>;
}

const COLLECTIBLE_IDS = Object.keys(INGREDIENTS) as IngredientId[];

export const LeftoverPanel: React.FC<LeftoverPanelProps> = ({
  snapshot,
  locale,
  nowMs,
  onExchange,
}) => {
  const [selected, setSelected] = useState<IngredientId[]>([]);
  const [confirmImpact, setConfirmImpact] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const weeklyCount = getWeeklyExchangeCount(snapshot, nowMs);

  const afterBalance = useMemo(() => {
    const map: Partial<Record<IngredientId, number>> = {};
    for (const id of selected) map[id] = (map[id] ?? 0) - 1;
    return map;
  }, [selected]);

  const affected = useMemo(
    () => getOrdersAffectedByIngredients(snapshot, selected),
    [snapshot, selected]
  );

  const addIngredient = (id: IngredientId) => {
    if (selected.length >= 2) return;
    const already = selected.filter((x) => x === id).length;
    if ((snapshot.inventory[id] ?? 0) - already <= 0) return;
    setSelected([...selected, id]);
    setConfirmImpact(false);
    setMessage('');
    setError('');
  };

  const removeAt = (index: number) => {
    setSelected(selected.filter((_, idx) => idx !== index));
    setConfirmImpact(false);
    setMessage('');
    setError('');
  };

  const submit = async () => {
    if (selected.length !== 2) {
      setError(t(locale, 'leftover.selectTwo'));
      return;
    }
    if (affected.length > 0 && !confirmImpact) {
      setConfirmImpact(true);
      return;
    }
    const res = await onExchange(selected);
    if (!res.ok) {
      setError(t(locale, res.errorKey ?? 'error.exchangeInvalid'));
      return;
    }
    setSelected([]);
    setConfirmImpact(false);
    setError('');
    setMessage(t(locale, 'leftover.success'));
  };

  const availableIngredients = COLLECTIBLE_IDS.filter((id) => (snapshot.inventory[id] ?? 0) > 0);

  return (
    <div className="together-panel">
      <div className="together-heading">{t(locale, 'leftover.title')}</div>
      <div className="together-sub">{t(locale, 'leftover.hint')}</div>
      <div className="leftover-weekly">
        {t(locale, 'stamp.weeklyExchanges', { used: weeklyCount, cap: MAX_WEEKLY_EXCHANGES })}
      </div>
      {availableIngredients.length === 0 ? (
        <div className="story-card leftover-empty">{t(locale, 'leftover.inventoryEmpty')}</div>
      ) : (
        <>
          <div className="leftover-grid">
            {availableIngredients.map((id) => {
              const qty = snapshot.inventory[id] ?? 0;
              const picked = selected.filter((x) => x === id).length;
              const remaining = qty - picked;
              return (
                <button
                  key={id}
                  type="button"
                  className={`leftover-item ${picked > 0 ? 'picked' : ''}`}
                  disabled={selected.length >= 2 || remaining <= 0}
                  onClick={() => addIngredient(id)}
                >
                  <img src={getAssetUrl(id)} alt={pickText(INGREDIENTS[id].name, locale)} />
                  <span className="leftover-name">{pickText(INGREDIENTS[id].name, locale)}</span>
                  <span className="leftover-qty">
                    ×{remaining}
                    {picked > 0 ? ` · ${t(locale, 'leftover.picked', { count: picked })}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="leftover-after">
            <div className="leftover-subtitle">{t(locale, 'leftover.selected', { count: selected.length })}</div>
            <div className="leftover-chips">
              {selected.map((id, idx) => (
                <button key={`${id}-${idx}`} type="button" className="leftover-chip" onClick={() => removeAt(idx)}>
                  <img src={getAssetUrl(id)} alt="" />
                  {pickText(INGREDIENTS[id].name, locale)} ×
                </button>
              ))}
              {selected.length === 0 && <span className="together-hint">{t(locale, 'leftover.selectHint')}</span>}
            </div>
            {selected.length > 0 && (
              <div className="leftover-balance">
                {t(locale, 'leftover.after')}:{' '}
                {Object.entries(afterBalance)
                  .map(([id, delta]) => `${pickText(INGREDIENTS[id as IngredientId].name, locale)} ${(snapshot.inventory[id as IngredientId] ?? 0) + (delta ?? 0)}`)
                  .join(' · ')}
              </div>
            )}
          </div>

          {confirmImpact && affected.length > 0 && (
            <div className="story-card leftover-impact">
              <div className="leftover-subtitle">{t(locale, 'leftover.impactTitle')}</div>
              <div>
                {t(locale, 'leftover.impactBody', {
                  names: affected
                    .map(
                      (order) =>
                        `${pickText(PLAYERS[order.orderedBy].shortLabel, locale)} · ${pickText(RECIPES[order.recipeId].name, locale)}`
                    )
                    .join(' / '),
                })}
              </div>
              <div className="leftover-impact-actions">
                <button type="button" className="story-btn primary tiny" onClick={() => void submit()}>
                  {t(locale, 'leftover.impactConfirm')}
                </button>
                <button
                  type="button"
                  className="story-btn soft tiny"
                  onClick={() => {
                    setConfirmImpact(false);
                    setSelected([]);
                  }}
                >
                  {t(locale, 'leftover.cancel')}
                </button>
              </div>
            </div>
          )}

          {!confirmImpact && (
            <button
              type="button"
              className="story-btn primary"
              disabled={selected.length !== 2}
              onClick={() => void submit()}
            >
              {t(locale, 'leftover.submit')}
            </button>
          )}
        </>
      )}
      {message && <div className="together-success">{message}</div>}
      {error && <div className="pack-error">{error}</div>}
      <div className="together-hint">{t(locale, 'leftover.privateNote')}</div>
    </div>
  );
};

export type TogetherTab = 'stamp' | 'orders' | 'wishes' | 'leftover';

interface TogetherDrawerProps extends BaseProps {
  initialTab?: TogetherTab;
  onPlaceOrder: (recipeId: RecipeId) => Promise<boolean>;
  onWithdrawOrder: () => Promise<boolean>;
  onExchange: (ingredients: string[]) => Promise<ExchangeResult>;
  onWishAction: WishesPanelProps['onWishAction'];
  onClose: () => void;
}

export const TogetherDrawer: React.FC<TogetherDrawerProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  initialTab = 'stamp',
  onPlaceOrder,
  onWithdrawOrder,
  onExchange,
  onWishAction,
  onClose,
}) => {
  const [tab, setTab] = useState<TogetherTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <StorybookDrawer
      title={t(locale, 'together.title')}
      subtitle={t(locale, 'together.subtitle')}
      locale={locale}
      onClose={onClose}
    >
      <div className="story-tabs">
        {(['stamp', 'orders', 'wishes', 'leftover'] as TogetherTab[]).map((key) => (
          <button
            key={key}
            type="button"
            className={`story-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {t(locale, `together.tab.${key}` as const)}
          </button>
        ))}
      </div>
      {tab === 'stamp' && <StampCardPanel snapshot={snapshot} seat={seat} locale={locale} nowMs={nowMs} />}
      {tab === 'orders' && (
        <OrdersPanel
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={nowMs}
          onPlaceOrder={onPlaceOrder}
          onWithdrawOrder={onWithdrawOrder}
        />
      )}
      {tab === 'wishes' && (
        <WishesPanel snapshot={snapshot} seat={seat} locale={locale} nowMs={nowMs} onWishAction={onWishAction} />
      )}
      {tab === 'leftover' && (
        <LeftoverPanel snapshot={snapshot} seat={seat} locale={locale} nowMs={nowMs} onExchange={onExchange} />
      )}
    </StorybookDrawer>
  );
};

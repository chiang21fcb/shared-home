import React, { useMemo, useState } from 'react';
import { getAssetUrl, getPetPoseUrl } from '@/data/assets';
import { GAME_BALANCE, PLAYERS, getPartnerId } from '@/data/config';
import { ALL_INGREDIENT_IDS, INGREDIENTS } from '@/data/ingredients';
import { PET_IDS } from '@/data/pets';
import {
  DAILY_AND_FUSION_RECIPES,
  RECIPES,
  RELAY_RECIPES,
} from '@/data/recipes';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import {
  canCookRecipe,
  getMissingIngredients,
  matchRecipeByIngredients,
} from '@/game/cooking/cookingEngine';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText, t } from '@/i18n';
import type {
  IngredientId,
  Locale,
  PetId,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  StampId,
} from '@/types/game';

interface KitchenDrawerProps {
  initialTab: 'daily' | 'relay';
  snapshot: RoomSnapshot;
  nowMs: number;
  seat: PlayerId;
  locale: Locale;
  pendingCookedRecipeId: RecipeId | null;
  onCookDish: (recipeId: RecipeId) => Promise<{ ok: boolean; isFirstDiscovery: boolean }>;
  onFeedPet: (petId: PetId, recipeId: RecipeId) => Promise<void>;
  onPlaceAttracting: (recipeId: RecipeId) => Promise<void>;
  onLeaveMeal: (recipeId: RecipeId, msg: string, stamp: StampId | null) => Promise<boolean>;
  onClearPendingDish: () => void;
  onStartRelay: (recipeId: RecipeId) => Promise<boolean>;
  onCollectRelay: () => Promise<{ ok: boolean; recipeId?: RecipeId; flavorTone?: string }>;
  onClose: () => void;
}

function formatRemaining(ms: number, locale: Locale): string {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return locale === 'es-CL' ? `${m} min` : `${m} 分钟`;
  if (m === 0) return locale === 'es-CL' ? `${h} h` : `${h} 小时`;
  return locale === 'es-CL' ? `${h} h ${m} min` : `${h} 小时 ${m} 分钟`;
}

export const KitchenDrawer: React.FC<KitchenDrawerProps> = ({
  initialTab,
  snapshot,
  nowMs,
  seat,
  locale,
  pendingCookedRecipeId,
  onCookDish,
  onFeedPet,
  onPlaceAttracting,
  onLeaveMeal,
  onClearPendingDish,
  onStartRelay,
  onCollectRelay,
  onClose,
}) => {
  const [tab, setTab] = useState<'daily' | 'relay'>(initialTab);
  const [selectedIngs, setSelectedIngs] = useState<IngredientId[]>([]);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [isCookingAnim, setIsCookingAnim] = useState(false);
  const [wasNewDiscovery, setWasNewDiscovery] = useState(false);
  const [dishActionMode, setDishActionMode] = useState<'choose' | 'feed' | 'leave'>('choose');
  const [leaveMsg, setLeaveMsg] = useState('');
  const [leaveStamp, setLeaveStamp] = useState<StampId | null>('stamp_heart');
  const [collectedRelayBanner, setCollectedRelayBanner] = useState<{
    recipeId: RecipeId;
    tone: string;
  } | null>(null);
  const [feedbackErr, setFeedbackErr] = useState('');

  const partnerId = getPartnerId(seat);
  const matchedRecipeId = useMemo(
    () => matchRecipeByIngredients(selectedIngs, tab === 'relay'),
    [selectedIngs, tab]
  );

  const toggleIngredient = (id: IngredientId) => {
    setFeedbackErr('');
    setSelectedIngs((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const quickSelectRecipe = (recipeId: RecipeId) => {
    setFeedbackErr('');
    setSelectedIngs([...RECIPES[recipeId].ingredients]);
  };

  const handleCookDaily = async () => {
    if (!matchedRecipeId) return;
    if (!canCookRecipe(snapshot.inventory, matchedRecipeId)) {
      setFeedbackErr(t(locale, 'error.notEnoughIngredients'));
      return;
    }
    setIsCookingAnim(true);
    window.setTimeout(async () => {
      const res = await onCookDish(matchedRecipeId);
      setIsCookingAnim(false);
      if (res.ok) {
        setWasNewDiscovery(res.isFirstDiscovery);
        setDishActionMode('choose');
        setSelectedIngs([]);
      } else {
        setFeedbackErr(t(locale, 'error.notEnoughIngredients'));
      }
    }, 680);
  };

  const handleStartRelay = async (recipeId: RecipeId) => {
    setFeedbackErr('');
    if (!canCookRecipe(snapshot.inventory, recipeId)) {
      setFeedbackErr(t(locale, 'error.notEnoughIngredients'));
      return;
    }
    const ok = await onStartRelay(recipeId);
    if (!ok) {
      setFeedbackErr(t(locale, 'error.relayBusy'));
    } else {
      setSelectedIngs([]);
    }
  };

  const handleCollectRelay = async () => {
    setFeedbackErr('');
    const res = await onCollectRelay();
    if (res.ok && res.recipeId) {
      setCollectedRelayBanner({ recipeId: res.recipeId, tone: res.flavorTone ?? 'fresh' });
    }
  };

  const unlockedPresentPets = PET_IDS.filter(
    (id) => snapshot.pets[id]?.unlockedAt !== null && !snapshot.pets[id]?.isAway
  );

  const partnerMealOccupied = Boolean(snapshot.leftMeals[partnerId]);

  const recipesForTab = tab === 'relay' ? RELAY_RECIPES : DAILY_AND_FUSION_RECIPES;
  const visibleRecipes = onlyAvailable
    ? recipesForTab.filter((r) => canCookRecipe(snapshot.inventory, r.id))
    : recipesForTab;

  const relayJob = snapshot.relayPot;
  const relayActive = Boolean(relayJob && relayJob.status !== 'collected' && relayJob.status !== 'idle');
  const relayReady = Boolean(relayJob && nowMs >= relayJob.readyAt);

  return (
    <StorybookDrawer
      title={t(locale, tab === 'relay' ? 'relay.title' : 'kitchen.title')}
      subtitle={t(locale, tab === 'relay' ? 'relay.subtitle' : 'kitchen.virtualFoodNote')}
      locale={locale}
      onClose={onClose}
    >
      <div className="story-tabs">
        <button
          type="button"
          className={`story-tab ${tab === 'daily' ? 'active' : ''}`}
          onClick={() => {
            setTab('daily');
            setSelectedIngs([]);
            setFeedbackErr('');
          }}
        >
          {t(locale, 'kitchen.dailyTab')} (16)
        </button>
        <button
          type="button"
          className={`story-tab ${tab === 'relay' ? 'active' : ''}`}
          onClick={() => {
            setTab('relay');
            setSelectedIngs([]);
            setFeedbackErr('');
          }}
        >
          {t(locale, 'kitchen.relayTab')} (4)
        </button>
      </div>

      {/* Freshly Cooked Dish Celebration & Purpose Picker */}
      {pendingCookedRecipeId && tab === 'daily' && (
        <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img
              src={getAssetUrl(RECIPES[pendingCookedRecipeId].dishAssetId)}
              alt={pendingCookedRecipeId}
              style={{ width: 82, height: 82, objectFit: 'contain', flexShrink: 0 }}
            />
            <div>
              {wasNewDiscovery && (
                <div style={{ fontSize: 12, fontWeight: 800, color: '#B4683E' }}>
                  {t(locale, 'kitchen.newRecipeBadge')}
                </div>
              )}
              <div style={{ fontWeight: 800, fontSize: 16 }}>
                {t(locale, 'kitchen.cookedTitle')} · {pickText(RECIPES[pendingCookedRecipeId].name, locale)}
              </div>
              <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 3 }}>
                {pickText(RECIPES[pendingCookedRecipeId].story, locale)}
              </div>
            </div>
          </div>

          {dishActionMode === 'choose' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
              <button
                type="button"
                className="story-btn primary"
                onClick={() => setDishActionMode('feed')}
              >
                {t(locale, 'kitchen.useFeed')}
              </button>
              <button
                type="button"
                className="story-btn moss"
                onClick={() => void onPlaceAttracting(pendingCookedRecipeId)}
              >
                {t(locale, 'kitchen.useAttract')}
              </button>
              <button
                type="button"
                className="story-btn"
                disabled={partnerMealOccupied}
                onClick={() => setDishActionMode('leave')}
              >
                {t(locale, 'kitchen.useLeave')}
              </button>
              <button
                type="button"
                className="story-btn soft"
                onClick={onClearPendingDish}
              >
                {t(locale, 'kitchen.useDone')}
              </button>
            </div>
          )}

          {dishActionMode === 'feed' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{t(locale, 'kitchen.useFeed')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
                {unlockedPresentPets.map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    className="story-btn soft"
                    style={{ flexDirection: 'column', padding: 8 }}
                    onClick={() => void onFeedPet(pid, pendingCookedRecipeId)}
                  >
                    <img
                      src={getPetPoseUrl(pid, 'happy')}
                      alt={pid}
                      style={{ width: 52, height: 52, objectFit: 'contain' }}
                    />
                    <span style={{ fontSize: 12 }}>{getPetDisplayName(pid, snapshot, locale)}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="story-btn soft" onClick={() => setDishActionMode('choose')}>
                {t(locale, 'hud.back')}
              </button>
            </div>
          )}

          {dishActionMode === 'leave' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                {t(locale, 'cloche.leaveTitle', {
                  dish: pickText(RECIPES[pendingCookedRecipeId].name, locale),
                })}
              </div>
              <div style={{ fontSize: 12.5, color: '#6F5442' }}>{t(locale, 'cloche.leaveDesc')}</div>
              <textarea
                className="story-textarea"
                rows={2}
                maxLength={GAME_BALANCE.noteMaxLength}
                value={leaveMsg}
                onChange={(e) => setLeaveMsg(e.target.value)}
                placeholder={t(locale, 'cloche.msgPlaceholder')}
              />
              <StampPicker locale={locale} selected={leaveStamp} onSelect={setLeaveStamp} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="story-btn primary"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    const ok = await onLeaveMeal(pendingCookedRecipeId, leaveMsg, leaveStamp);
                    if (ok) {
                      setLeaveMsg('');
                      setDishActionMode('choose');
                    }
                  }}
                >
                  {t(locale, 'cloche.confirmLeave')}
                </button>
                <button type="button" className="story-btn soft" onClick={() => setDishActionMode('choose')}>
                  {t(locale, 'hud.back')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Relay Pot Active Status Card */}
      {tab === 'relay' && collectedRelayBanner && (
        <div className="story-card highlight" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <img
            src={getAssetUrl(RECIPES[collectedRelayBanner.recipeId].dishAssetId)}
            alt={collectedRelayBanner.recipeId}
            style={{ width: 84, height: 84, objectFit: 'contain' }}
          />
          <div>
            <div style={{ fontWeight: 800, fontSize: 16 }}>
              {pickText(RECIPES[collectedRelayBanner.recipeId].name, locale)}
            </div>
            <div style={{ fontSize: 13, color: '#8C5A3C', marginTop: 4, fontWeight: 600 }}>
              {collectedRelayBanner.tone === 'cake'
                ? t(locale, 'relay.cakeFinish')
                : collectedRelayBanner.tone === 'fresh'
                  ? t(locale, 'relay.flavorFresh')
                  : collectedRelayBanner.tone === 'rich'
                    ? t(locale, 'relay.flavorRich')
                    : t(locale, 'relay.flavorWaited')}
            </div>
          </div>
        </div>
      )}

      {tab === 'relay' && relayActive && relayJob && (
        <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img
              src={getAssetUrl('obj_pot_cooking')}
              alt="Slow cooker"
              style={{ width: 78, height: 78, objectFit: 'contain', flexShrink: 0 }}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#8C5A3C' }}>
                {t(locale, relayReady ? 'relay.warmingStatus' : 'relay.cookingStatus')}
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>
                {RECIPES[relayJob.recipeId].code} · {pickText(RECIPES[relayJob.recipeId].name, locale)}
              </div>
              <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 4 }}>
                {relayJob.startedBy === seat
                  ? t(locale, 'relay.startedByYou')
                  : t(locale, 'relay.startedByPartner', {
                      actor: pickText(PLAYERS[relayJob.startedBy].shortLabel, locale),
                    })}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: relayReady ? '#6E9C59' : '#8C5A3C', marginTop: 4 }}>
                {relayReady
                  ? t(locale, 'relay.readyNow')
                  : t(locale, 'relay.remainingTime', {
                      time: formatRemaining(relayJob.readyAt - nowMs, locale),
                    })}
              </div>
            </div>
          </div>

          {relayJob.startedBy !== seat && (
            <button
              type="button"
              className="story-btn primary"
              disabled={!relayReady}
              onClick={handleCollectRelay}
            >
              {relayReady ? t(locale, 'relay.collectBtn') : t(locale, 'relay.notReadyYet')}
            </button>
          )}
        </div>
      )}

      {/* Cooking Interactive Area (Daily/Fusion always available; Relay available when pot is idle) */}
      {(tab === 'daily' || !relayActive) && (
        <>
          {tab === 'daily' && (
            <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                {t(locale, 'kitchen.selectIngredients')} ({selectedIngs.length}/4)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ALL_INGREDIENT_IDS.map((id) => {
                  const qty = snapshot.inventory[id] ?? 0;
                  const isSel = selectedIngs.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleIngredient(id)}
                      style={{
                        border: isSel ? '1.8px solid #4A3528' : '1.2px solid #DECAB1',
                        background: isSel ? '#FDEBD0' : qty > 0 ? '#FFFDF8' : '#F3ECE1',
                        borderRadius: 999,
                        padding: '4px 9px 4px 5px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 12,
                        cursor: 'pointer',
                        opacity: qty > 0 || isSel ? 1 : 0.6,
                      }}
                    >
                      <img
                        src={getAssetUrl(id)}
                        alt={id}
                        style={{ width: 22, height: 22, objectFit: 'contain' }}
                      />
                      <span>{pickText(INGREDIENTS[id].name, locale)}</span>
                      <strong style={{ color: qty > 0 ? '#6E9C59' : '#A16854' }}>×{qty}</strong>
                    </button>
                  );
                })}
              </div>

              {selectedIngs.length > 0 && (
                <div
                  style={{
                    background: '#FFFDF8',
                    border: '1.5px dashed #DECAB1',
                    borderRadius: 12,
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  {matchedRecipeId ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img
                          src={getAssetUrl(RECIPES[matchedRecipeId].dishAssetId)}
                          alt={matchedRecipeId}
                          style={{ width: 48, height: 48, objectFit: 'contain' }}
                        />
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>
                            {RECIPES[matchedRecipeId].code} · {pickText(RECIPES[matchedRecipeId].name, locale)}
                          </div>
                          {!canCookRecipe(snapshot.inventory, matchedRecipeId) && (
                            <div style={{ fontSize: 12, color: '#B54A32' }}>
                              {t(locale, 'kitchen.missingIngredients')}
                              {getMissingIngredients(snapshot.inventory, matchedRecipeId)
                                .map((id) => pickText(INGREDIENTS[id].name, locale))
                                .join('、')}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="story-btn primary"
                        disabled={isCookingAnim || !canCookRecipe(snapshot.inventory, matchedRecipeId)}
                        onClick={handleCookDaily}
                      >
                        {isCookingAnim ? t(locale, 'kitchen.cookingAnim') : t(locale, 'kitchen.cookNow')}
                      </button>
                    </>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#6F5442' }}>{t(locale, 'kitchen.noMatch')}</div>
                  )}
                </div>
              )}
              {feedbackErr && <div style={{ fontSize: 12.5, color: '#B54A32' }}>{feedbackErr}</div>}
            </div>
          )}

          {/* Recipe Quick-Select List */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 13.5 }}>{t(locale, 'kitchen.allRecipes')}</strong>
            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              {t(locale, 'kitchen.onlyAvailable')}
            </label>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {visibleRecipes.map((r) => {
              const cookable = canCookRecipe(snapshot.inventory, r.id);
              const discovered = Boolean(snapshot.recipes[r.id]);
              return (
                <div
                  key={r.id}
                  className="story-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    opacity: cookable ? 1 : 0.78,
                  }}
                >
                  <img
                    src={getAssetUrl(r.dishAssetId)}
                    alt={r.id}
                    style={{
                      width: 56,
                      height: 56,
                      objectFit: 'contain',
                      flexShrink: 0,
                      filter: discovered ? 'none' : 'saturate(0.45) contrast(0.9)',
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                      {r.code} · {pickText(r.name, locale)}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#8C5A3C', marginTop: 2 }}>
                      {pickText(r.flavorOrigin, locale)}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                      {r.ingredients.map((ingId) => {
                        const has = (snapshot.inventory[ingId] ?? 0) >= 1;
                        return (
                          <span
                            key={ingId}
                            style={{
                              fontSize: 11,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: has ? '#EAF4E4' : '#F6E5DF',
                              color: has ? '#3E6530' : '#9E4633',
                            }}
                          >
                            {pickText(INGREDIENTS[ingId].name, locale)} ({snapshot.inventory[ingId] ?? 0}/1)
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  {tab === 'daily' ? (
                    <button
                      type="button"
                      className={`story-btn ${cookable ? 'primary' : 'soft'}`}
                      style={{ padding: '7px 12px', fontSize: 12 }}
                      onClick={() => quickSelectRecipe(r.id)}
                    >
                      {locale === 'es-CL' ? 'Elegir' : '选料'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="story-btn primary"
                      style={{ padding: '7px 12px', fontSize: 12 }}
                      disabled={!cookable}
                      onClick={() => void handleStartRelay(r.id)}
                    >
                      {locale === 'es-CL' ? 'Iniciar' : '入锅'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </StorybookDrawer>
  );
};

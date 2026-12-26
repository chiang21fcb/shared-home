import React, { useState } from 'react';
import { getAssetUrl, getPetPoseUrl } from '@/data/assets';
import { MILESTONE_LIST } from '@/data/achievements';
import { PLAYERS } from '@/data/config';
import { INGREDIENTS } from '@/data/ingredients';
import { PET_LIST } from '@/data/pets';
import { RECIPE_LIST } from '@/data/recipes';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText, t } from '@/i18n';
import { getOwnedPlaceableGoods } from '@/game/v22/goodsEngine';
import {
  computePetConditionProgress,
  countAdoptedPets,
  countPetsAtBond,
  getCurrentPacingRule,
  getGrowthBand,
  hasBondGatePassed,
} from '@/game/pets/petPacingEngine';
import { RECIPES } from '@/data/recipes';
import type {
  CollectibleRecord,
  Locale,
  PetConditionProgress,
  PetId,
  RecipeId,
  RoomSnapshot,
} from '@/types/game';

interface CodexDrawerProps {
  initialTab: 'pets' | 'recipes' | 'cabinet';
  snapshot: RoomSnapshot;
  locale: Locale;
  onSelectPet: (petId: PetId) => void;
  onOpenGoods?: () => void;
  onOpenVisitor?: () => void;
  onClose: () => void;
}

function formatConditionLine(progress: PetConditionProgress, locale: Locale): string {
  const cur = progress.current;
  const target = progress.target;
  switch (progress.unitKey) {
    case 'starter':
      return t(locale, 'pet.cond.starter');
    case 'baskets':
      return t(locale, 'pet.cond.baskets', { cur, target });
    case 'hot_dishes':
      return t(locale, 'pet.cond.hot_dishes', { cur, target });
    case 'daily_cn_distinct':
      return t(locale, 'pet.cond.daily_cn_distinct', { cur, target });
    case 'dachshund_dishes':
      return t(locale, 'pet.cond.dachshund_dishes', { cur, target });
    case 'fusion_distinct':
      return t(locale, 'pet.cond.fusion_distinct', { cur, target });
    case 'late_nights':
      return t(locale, 'pet.cond.late_nights', { cur, target });
    case 'orders_fulfilled':
      return t(locale, 'pet.cond.orders_fulfilled', { cur, target });
    case 'left_meals_claimed':
      return t(locale, 'pet.cond.left_meals_claimed', { cur, target });
    case 'relays':
      return t(locale, 'pet.cond.relays', { cur, target });
    case 'relays_d17_d19':
      return t(locale, 'pet.cond.relays_d17_d19', {
        cur,
        target,
        d17: Math.min(1, progress.details.d17Done ?? 0),
        d19: Math.min(1, progress.details.d19Done ?? 0),
      });
    case 'mutual_helps_and_bond':
      return t(locale, 'pet.cond.mutual_helps_and_bond', {
        cur,
        target,
        pets: progress.details.petsAtBond60 ?? 0,
        petsTarget: progress.details.petsAtBond60Target ?? 5,
      });
  }
}

export const CodexDrawer: React.FC<CodexDrawerProps> = ({
  initialTab,
  snapshot,
  locale,
  onSelectPet,
  onOpenGoods,
  onOpenVisitor,
  onClose,
}) => {
  const [tab, setTab] = useState<'pets' | 'recipes' | 'cabinet'>(initialTab);
  const [zoomCollectible, setZoomCollectible] = useState<CollectibleRecord | null>(null);

  const unlockedPetCount = PET_LIST.filter((p) => snapshot.pets[p.id]?.unlockedAt !== null).length;
  const discoveredRecipeCount = RECIPE_LIST.filter((r) => Boolean(snapshot.recipes[r.id])).length;
  const ownedGoodsCount = getOwnedPlaceableGoods(snapshot).length;
  const adoptedCount = countAdoptedPets(snapshot);
  const currentRule = getCurrentPacingRule(adoptedCount);
  const gatePassed = currentRule ? hasBondGatePassed(snapshot, currentRule) : true;
  const activeVisitor = snapshot.petPacing.activeVisitor;

  return (
    <StorybookDrawer
      title={t(locale, 'codex.title')}
      locale={locale}
      onClose={onClose}
    >
      <div className="story-tabs">
        <button
          type="button"
          className={`story-tab ${tab === 'pets' ? 'active' : ''}`}
          onClick={() => setTab('pets')}
        >
          {t(locale, 'codex.petsTab')} ({unlockedPetCount}/12)
        </button>
        <button
          type="button"
          className={`story-tab ${tab === 'recipes' ? 'active' : ''}`}
          onClick={() => setTab('recipes')}
        >
          {t(locale, 'codex.recipesTab')} ({discoveredRecipeCount}/20)
        </button>
        <button
          type="button"
          className={`story-tab ${tab === 'cabinet' ? 'active' : ''}`}
          onClick={() => setTab('cabinet')}
        >
          {t(locale, 'codex.cabinetTab')} ({snapshot.collectibles.length}/16)
        </button>
        {onOpenGoods && (
          <button
            type="button"
            className="story-tab"
            onClick={onOpenGoods}
          >
            {t(locale, 'codex.goodsTab')} ({ownedGoodsCount}/10)
          </button>
        )}
      </div>

      {/* Tab 1: 12 Pets Codex */}
      {tab === 'pets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Public slow-care pacing overview (ZERO countdowns!) */}
          <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 6, background: '#FFF8EC' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 12.5, color: '#5C4332' }}>
                {adoptedCount}/12 {t(locale, 'pet.stage1')}
                {currentRule ? ` · ${t(locale, 'pet.tierLabel', { tier: currentRule.maxTier })} ${t(locale, 'pet.tierOpen')}` : ''}
              </strong>
              {currentRule && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: gatePassed ? '#E6F0DF' : '#F6E8D2',
                    color: gatePassed ? '#3F6536' : '#7B5A3A',
                  }}
                >
                  {gatePassed
                    ? t(locale, 'pet.gateMet')
                    : `${t(locale, 'pet.gateNeed', {
                        count: currentRule.minBondPetsCount,
                        bond: currentRule.minBondThreshold,
                      })} (${countPetsAtBond(snapshot, currentRule.minBondThreshold)}/${currentRule.minBondPetsCount})`}
                </span>
              )}
            </div>
            {activeVisitor && onOpenVisitor && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px dashed #E5D4BE' }}>
                <span style={{ fontSize: 12, color: '#8C5A3C', fontWeight: 700 }}>
                  {activeVisitor.stage === 'ready_to_welcome'
                    ? t(locale, 'pet.visitor.readyNote')
                    : activeVisitor.stage === 'visiting'
                      ? t(locale, 'pet.visitor.arrivedNote')
                      : t(locale, 'pet.visitor.traceNote')}
                </span>
                <button type="button" className="story-btn primary tiny" onClick={onOpenVisitor}>
                  {t(locale, 'pet.visitor.openBtn')}
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
          {PET_LIST.map((def) => {
            const prog = snapshot.pets[def.id];
            const unlocked = prog.unlockedAt !== null;
            const band = getGrowthBand(prog.bond);
            const stageLabel = unlocked
              ? `${pickText(band.label, locale)} (${prog.bond})`
              : t(locale, 'pet.stage0');
            const cond = unlocked ? null : computePetConditionProgress(snapshot, def.id);
            const tierOpen = currentRule ? def.tier <= currentRule.maxTier : true;
            const isCandidate = Boolean(snapshot.petPacing.candidates[def.id]);
            const isThisVisitor = activeVisitor?.petId === def.id;

            return (
              <div
                key={def.id}
                role={unlocked ? 'button' : undefined}
                tabIndex={unlocked ? 0 : undefined}
                className="story-card"
                onClick={() => unlocked && onSelectPet(def.id)}
                onKeyDown={(e) => {
                  if (unlocked && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectPet(def.id);
                  }
                }}
                style={{
                  cursor: unlocked ? 'pointer' : 'default',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  opacity: unlocked ? 1 : 0.88,
                  borderColor: isThisVisitor ? '#DDA878' : undefined,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <img
                    src={getPetPoseUrl(def.id, 'idle')}
                    alt={def.id}
                    style={{
                      width: 62,
                      height: 62,
                      objectFit: 'contain',
                      filter: unlocked || (isThisVisitor && activeVisitor?.stage !== 'trace')
                        ? 'none'
                        : 'brightness(0.18) opacity(0.38)',
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                      {unlocked ? getPetDisplayName(def.id, snapshot, locale) : isThisVisitor && activeVisitor?.stage !== 'trace' ? pickText(def.breedName, locale) : '???'}
                    </div>
                    <div style={{ fontSize: 11, color: '#8C5A3C' }}>
                      {unlocked ? pickText(def.breedName, locale) : `${t(locale, 'pet.tierLabel', { tier: def.tier })} · ${t(locale, tierOpen ? 'pet.tierOpen' : 'pet.tierLocked')}`}
                    </div>
                    <div style={{ fontSize: 11, color: prog.bond >= 100 ? '#6E9C59' : '#6F5442', marginTop: 2 }}>
                      {stageLabel}
                    </div>
                    {unlocked && (
                      <div style={{ fontSize: 10, color: '#927764', marginTop: 2, lineHeight: 1.35 }}>
                        {prog.unlockedBy
                          ? t(locale, 'pet.unlockedBy', {
                              actor: pickText(PLAYERS[prog.unlockedBy].shortLabel, locale),
                            })
                          : t(locale, 'pet.legacyProvenanceShort')}
                        {prog.renamedBy
                          ? ` · ${t(locale, 'pet.renamedMeta', {
                              actor: pickText(PLAYERS[prog.renamedBy].shortLabel, locale),
                            })}`
                          : ''}
                      </div>
                    )}
                  </div>
                </div>
                {unlocked ? (
                  <>
                    <div style={{ height: 6, borderRadius: 99, background: '#E9DBC5', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${prog.bond}%`,
                          height: '100%',
                          background: prog.bond >= 100 ? '#6E9C59' : '#E29B6B',
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6F5442' }}>
                      {pickText(def.personalityShort, locale)}
                    </div>
                  </>
                ) : cond ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontSize: 11.5, color: '#7D6351', lineHeight: 1.4 }}>
                      {pickText(def.unlockHint, locale)}
                    </div>
                    <div style={{ height: 5, borderRadius: 99, background: '#E9DBC5', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.round(cond.ratio * 100)}%`,
                          height: '100%',
                          background: cond.met ? '#6E9C59' : '#D9A773',
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: cond.met ? '#3F6536' : '#6F5442' }}>
                      {formatConditionLine(cond, locale)}
                    </div>
                    {cond.unitKey === 'fusion_distinct' && !cond.details.hasFusionSalmonOrAvocado && (
                      <div style={{ fontSize: 10, color: '#8C5A3C' }}>
                        · {t(locale, 'pet.cond.fusionFishOrAvocado')}
                      </div>
                    )}
                    {cond.details.seenRecipeIds && cond.details.seenRecipeIds.length > 0 && (
                      <div style={{ fontSize: 10, color: '#927764' }}>
                        {cond.details.seenRecipeIds
                          .map((rid) => RECIPES[rid as RecipeId]?.code ?? rid.toUpperCase())
                          .join(' · ')}
                      </div>
                    )}
                    {isThisVisitor && onOpenVisitor ? (
                      <button type="button" className="story-btn primary tiny" onClick={onOpenVisitor}>
                        {t(locale, 'pet.visitor.openBtn')}
                      </button>
                    ) : isCandidate ? (
                      <div style={{ fontSize: 10, color: '#6E9C59', fontWeight: 700 }}>
                        {t(locale, 'pet.cond.candidateWaiting')}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* Tab 2: 20 Recipes Illustrated Book */}
      {tab === 'recipes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {RECIPE_LIST.map((r) => {
            const unlock = snapshot.recipes[r.id];
            const discovered = Boolean(unlock);
            return (
              <div key={r.id} className="story-card" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <img
                  src={getAssetUrl(r.dishAssetId)}
                  alt={r.id}
                  style={{
                    width: 68,
                    height: 68,
                    objectFit: 'contain',
                    flexShrink: 0,
                    filter: discovered ? 'none' : 'brightness(0.25) opacity(0.32)',
                  }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>
                      {r.code} · {discovered ? pickText(r.name, locale) : t(locale, 'codex.undiscovered')}
                    </strong>
                    {unlock && (
                      <span style={{ fontSize: 11.5, color: '#6E9C59', fontWeight: 700 }}>
                        {t(locale, 'codex.cookedTimes', { count: unlock.cookCount })}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#8C5A3C', marginTop: 2 }}>
                    {pickText(r.flavorOrigin, locale)}
                    {unlock &&
                      ` · ${pickText(PLAYERS[unlock.unlockedBy].shortLabel, locale)}`}
                  </div>
                  <div style={{ fontSize: 12, color: '#5C4332', marginTop: 4 }}>
                    {r.ingredients.map((id) => pickText(INGREDIENTS[id].name, locale)).join(' + ')}
                  </div>
                  {discovered && (
                    <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 5, lineHeight: 1.45 }}>
                      {pickText(r.story, locale)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Trinket Display Cabinet (4 Shared Milestones + 12 Unique Pet Keepsakes) */}
      {tab === 'cabinet' && (
        <>
          <div style={{ fontSize: 13, color: '#6F5442' }}>{t(locale, 'codex.cabinetSubtitle')}</div>

          {zoomCollectible && (
            <div className="story-card highlight" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <img
                src={getAssetUrl(zoomCollectible.assetId)}
                alt={zoomCollectible.id}
                style={{ width: 88, height: 88, objectFit: 'contain', flexShrink: 0 }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 15 }}>
                  {pickText(zoomCollectible.title, locale)}
                </div>
                <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 4, lineHeight: 1.5 }}>
                  {pickText(zoomCollectible.story, locale)}
                </div>
                <div style={{ fontSize: 11.5, color: '#8C5A3C', marginTop: 5 }}>
                  {new Date(zoomCollectible.obtainedAt).toLocaleDateString(locale)}
                </div>
              </div>
            </div>
          )}

          {/* 4 Shared Milestone Trinkets */}
          <div className="story-card">
            <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>
              {t(locale, 'codex.milestonesGroup')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: 8 }}>
              {MILESTONE_LIST.map((m) => {
                const owned = snapshot.collectibles.find((c) => c.id === m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => owned && setZoomCollectible(owned)}
                    style={{
                      border: '1.3px solid #DECAB1',
                      background: owned ? '#FFFDF8' : '#F3ECE1',
                      borderRadius: 14,
                      padding: 10,
                      textAlign: 'center',
                      cursor: owned ? 'pointer' : 'default',
                      opacity: owned ? 1 : 0.65,
                    }}
                  >
                    <img
                      src={getAssetUrl(m.assetId)}
                      alt={m.id}
                      style={{
                        width: 58,
                        height: 58,
                        objectFit: 'contain',
                        filter: owned ? 'none' : 'brightness(0.25) opacity(0.35)',
                      }}
                    />
                    <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>
                      {pickText(m.title, locale)}
                    </div>
                    <div style={{ fontSize: 11, color: '#6F5442', marginTop: 2 }}>
                      {owned
                        ? new Date(owned.obtainedAt).toLocaleDateString(locale)
                        : pickText(m.unlockCondition, locale)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 12 Distinct Pet Keepsakes */}
          <div className="story-card">
            <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>
              {t(locale, 'codex.petGiftsGroup')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: 8 }}>
              {PET_LIST.map((p) => {
                const colId = `pet_gift_${p.id}`;
                const owned = snapshot.collectibles.find((c) => c.id === colId);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => owned && setZoomCollectible(owned)}
                    style={{
                      border: owned ? `1.8px solid ${p.keepsake.badgeColor}` : '1.2px solid #DECAB1',
                      background: owned ? '#FFFDF8' : '#F3ECE1',
                      borderRadius: 14,
                      padding: 10,
                      textAlign: 'center',
                      cursor: owned ? 'pointer' : 'default',
                      opacity: owned ? 1 : 0.6,
                    }}
                  >
                    <img
                      src={getAssetUrl(p.keepsake.assetId)}
                      alt={p.keepsake.assetId}
                      style={{
                        width: 52,
                        height: 52,
                        objectFit: 'contain',
                        filter: owned ? 'none' : 'brightness(0.25) opacity(0.35)',
                      }}
                    />
                    <div
                      style={{
                        display: 'inline-block',
                        fontSize: 10,
                        fontWeight: 700,
                        color: '#fff',
                        background: p.keepsake.badgeColor,
                        borderRadius: 999,
                        padding: '1px 7px',
                        marginTop: 4,
                      }}
                    >
                      {getPetDisplayName(p.id, snapshot, locale)}
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 3 }}>
                      {owned ? pickText(p.keepsake.title, locale) : t(locale, 'codex.notObtained')}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </StorybookDrawer>
  );
};

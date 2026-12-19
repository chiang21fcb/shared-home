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
import type { CollectibleRecord, Locale, PetId, RoomSnapshot } from '@/types/game';

interface CodexDrawerProps {
  initialTab: 'pets' | 'recipes' | 'cabinet';
  snapshot: RoomSnapshot;
  locale: Locale;
  onSelectPet: (petId: PetId) => void;
  onClose: () => void;
}

export const CodexDrawer: React.FC<CodexDrawerProps> = ({
  initialTab,
  snapshot,
  locale,
  onSelectPet,
  onClose,
}) => {
  const [tab, setTab] = useState<'pets' | 'recipes' | 'cabinet'>(initialTab);
  const [zoomCollectible, setZoomCollectible] = useState<CollectibleRecord | null>(null);

  const unlockedPetCount = PET_LIST.filter((p) => snapshot.pets[p.id]?.unlockedAt !== null).length;
  const discoveredRecipeCount = RECIPE_LIST.filter((r) => Boolean(snapshot.recipes[r.id])).length;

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
      </div>

      {/* Tab 1: 12 Pets Codex */}
      {tab === 'pets' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
          {PET_LIST.map((def) => {
            const prog = snapshot.pets[def.id];
            const unlocked = prog.unlockedAt !== null;
            const stageLabel =
              prog.stage === 2
                ? t(locale, 'pet.stage2')
                : prog.stage === 1
                  ? t(locale, 'pet.stage1')
                  : t(locale, 'pet.stage0');

            return (
              <button
                key={def.id}
                type="button"
                className={`story-card ${unlocked ? '' : ''}`}
                onClick={() => unlocked && onSelectPet(def.id)}
                style={{
                  cursor: unlocked ? 'pointer' : 'default',
                  textAlign: 'left',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  opacity: unlocked ? 1 : 0.72,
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
                      filter: unlocked ? 'none' : 'brightness(0.18) opacity(0.38)',
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                      {unlocked ? getPetDisplayName(def.id, snapshot, locale) : '???'}
                    </div>
                    <div style={{ fontSize: 11, color: '#8C5A3C' }}>
                      {unlocked ? pickText(def.breedName, locale) : `Tier ${def.tier}`}
                    </div>
                    <div style={{ fontSize: 11, color: prog.stage === 2 ? '#6E9C59' : '#6F5442', marginTop: 2 }}>
                      {stageLabel}
                    </div>
                  </div>
                </div>
                {unlocked ? (
                  <>
                    <div style={{ height: 6, borderRadius: 99, background: '#E9DBC5', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${prog.bond}%`,
                          height: '100%',
                          background: prog.stage === 2 ? '#6E9C59' : '#E29B6B',
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6F5442' }}>
                      {pickText(def.personalityShort, locale)}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 11.5, color: '#7D6351' }}>
                    {pickText(def.unlockHint, locale)}
                  </div>
                )}
              </button>
            );
          })}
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

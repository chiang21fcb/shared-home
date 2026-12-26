import React, { useEffect, useState } from 'react';
import { PLAYERS } from '@/data/config';
import { PET_RECOMMENDED_NAMES, PETS } from '@/data/pets';
import { pickText, t } from '@/i18n';
import type { Locale, PetId, RoomSnapshot } from '@/types/game';

interface NamingModalProps {
  petId: PetId;
  snapshot: RoomSnapshot;
  locale: Locale;
  queueCount: number;
  onSave: (petId: PetId, name: string) => Promise<void>;
  onLater: () => void;
}

export const NamingModal: React.FC<NamingModalProps> = ({
  petId,
  snapshot,
  locale,
  queueCount,
  onSave,
  onLater,
}) => {
  const def = PETS[petId];
  const prog = snapshot.pets[petId];
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName('');
    setSaving(false);
  }, [petId]);

  const visibleName = Array.from(name.trim()).slice(0, 20).join('');

  return (
    <div className="naming-backdrop" role="dialog" aria-modal="true" aria-label={t(locale, 'pet.namingTitle')}>
      <div className="naming-card">
        <div className="naming-head">
          <div className="naming-badge">🐾</div>
          <div>
            <div className="naming-kicker">{t(locale, 'pet.namingKicker')}</div>
            <h2>{t(locale, 'pet.namingTitle')}</h2>
          </div>
        </div>
        <p className="naming-sub">
          {t(locale, 'pet.namingSubtitle', { breed: pickText(def.breedName, locale) })}
        </p>
        {queueCount > 1 && (
          <div className="naming-queue">{t(locale, 'pet.namingQueue', { count: queueCount - 1 })}</div>
        )}
        <div className="naming-reco-title">{t(locale, 'pet.nameRecommendations')}</div>
        <div className="naming-reco-row">
          {PET_RECOMMENDED_NAMES[petId].map((option) => (
            <button
              key={option['zh-CN']}
              type="button"
              className={`story-btn tiny ${name === pickText(option, locale) ? 'primary' : 'soft'}`}
              onClick={() => setName(pickText(option, locale))}
            >
              {pickText(option, locale)}
            </button>
          ))}
        </div>
        <input
          type="text"
          className="story-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(locale, 'pet.renamePlaceholder')}
          autoFocus
        />
        <div className="naming-meta">
          {Array.from(name.trim()).length}/20 ·{' '}
          {t(locale, 'pet.namingOwnerBy', {
            actor: pickText(PLAYERS[prog.unlockedBy ?? 'cn'].shortLabel, locale),
          })}
        </div>
        <div className="naming-actions">
          <button
            type="button"
            className="story-btn primary"
            disabled={!visibleName || saving}
            onClick={async () => {
              setSaving(true);
              await onSave(petId, visibleName);
              setSaving(false);
            }}
          >
            {t(locale, 'pet.saveName')}
          </button>
          <button type="button" className="story-btn soft" onClick={onLater}>
            {t(locale, 'pet.laterNaming')}
          </button>
        </div>
        <div className="naming-note">{t(locale, 'pet.namingRightsNoteLocal')}</div>
      </div>
    </div>
  );
};

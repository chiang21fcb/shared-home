import React from 'react';
import { getAssetUrl } from '@/data/assets';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { t } from '@/i18n';
import type { Locale, RoomSnapshot } from '@/types/game';

interface PawNoteDrawerProps {
  snapshot: RoomSnapshot;
  locale: Locale;
  onGoToKitchen: () => void;
  onClose: () => void;
}

export const PawNoteDrawer: React.FC<PawNoteDrawerProps> = ({
  snapshot,
  locale,
  onGoToKitchen,
  onClose,
}) => {
  const awayPets = Object.values(snapshot.pets).filter((p) => p.isAway);

  return (
    <StorybookDrawer
      title={t(locale, 'care.pawNoteTitle')}
      locale={locale}
      onClose={onClose}
    >
      <div className="story-card highlight" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <img
          src={getAssetUrl('obj_paw_note')}
          alt="Paw note"
          style={{ width: 112, height: 112, objectFit: 'contain' }}
        />
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65 }}>
          {t(locale, 'care.pawNoteBody')}
        </p>
        {awayPets.length > 0 && (
          <div style={{ fontSize: 12.5, color: '#8C5A3C', fontWeight: 700 }}>
            {awayPets.map((p) => getPetDisplayName(p.petId, snapshot, locale)).join(' · ')}
          </div>
        )}
        <button type="button" className="story-btn primary" onClick={onGoToKitchen}>
          {t(locale, 'care.pawNoteAction')}
        </button>
      </div>
    </StorybookDrawer>
  );
};

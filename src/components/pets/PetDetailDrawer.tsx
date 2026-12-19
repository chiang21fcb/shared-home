import React, { useEffect, useState } from 'react';
import { getAssetUrl, getPetPoseUrl } from '@/data/assets';
import { GAME_BALANCE, PLAYERS } from '@/data/config';
import { PETS } from '@/data/pets';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText, t } from '@/i18n';
import type { Locale, PetId, PlayerId, RoomSnapshot, StampId } from '@/types/game';

interface PetDetailDrawerProps {
  petId: PetId;
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onPatPet: (petId: PetId) => void;
  onRenamePet: (petId: PetId, name: string, memo: string) => Promise<void>;
  onSendCollarNote: (petId: PetId, content: string, stampId: StampId | null) => Promise<boolean>;
  onMarkNoteRead: (noteId: string) => Promise<void>;
  onClose: () => void;
}

export const PetDetailDrawer: React.FC<PetDetailDrawerProps> = ({
  petId,
  snapshot,
  seat,
  locale,
  onPatPet,
  onRenamePet,
  onSendCollarNote,
  onMarkNoteRead,
  onClose,
}) => {
  const def = PETS[petId];
  const prog = snapshot.pets[petId];
  const [nameInput, setNameInput] = useState(prog.customName ?? '');
  const [memoInput, setMemoInput] = useState(prog.memo ?? '');
  const [collarText, setCollarText] = useState('');
  const [collarStamp, setCollarStamp] = useState<StampId | null>('stamp_paw');
  const [savedFlag, setSavedFlag] = useState(false);

  const collarNotesForMe = snapshot.notes.filter(
    (n) => n.type === 'collar' && n.petId === petId && n.receiver === seat
  );

  // Mark incoming collar notes read when viewing this pet
  useEffect(() => {
    for (const n of collarNotesForMe) {
      if (n.readAt === null) {
        void onMarkNoteRead(n.id);
      }
    }
  }, [collarNotesForMe, onMarkNoteRead]);

  const displayName = getPetDisplayName(petId, snapshot, locale);

  return (
    <StorybookDrawer
      title={displayName}
      subtitle={`${pickText(def.breedName, locale)} · ${t(
        locale,
        prog.stage === 2 ? 'pet.stage2' : 'pet.stage1'
      )}`}
      locale={locale}
      onClose={onClose}
    >
      {/* Portrait & Bond Progress */}
      <div className="story-card highlight" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <img
          src={getPetPoseUrl(petId, prog.isAway ? 'sleep' : 'happy')}
          alt={displayName}
          style={{ width: 92, height: 92, objectFit: 'contain', flexShrink: 0 }}
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 12.5, color: '#6F5442' }}>
            {prog.isAway ? t(locale, 'pet.awaySunbathing') : t(locale, 'pet.inRoomNow')}
          </div>
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
            <span>{t(locale, 'pet.bond')}</span>
            <span>
              {prog.bond} / {GAME_BALANCE.petMaxBond}
            </span>
          </div>
          <div style={{ height: 8, borderRadius: 99, background: '#E9DBC5', overflow: 'hidden', marginTop: 4 }}>
            <div
              style={{
                width: `${prog.bond}%`,
                height: '100%',
                background: prog.stage === 2 ? '#6E9C59' : '#E29B6B',
              }}
            />
          </div>
          {!prog.isAway && (
            <button
              type="button"
              className="story-btn primary"
              style={{ marginTop: 10, padding: '6px 14px', fontSize: 12.5 }}
              onClick={() => onPatPet(petId)}
            >
              {t(locale, 'pet.patBtn')}
            </button>
          )}
        </div>
      </div>

      {/* Incoming Collar Notes from Partner */}
      {collarNotesForMe.length > 0 && (
        <div className="story-card" style={{ background: '#FFF5DF', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'pet.collarNoteTitle')}</div>
          {collarNotesForMe.slice(-3).reverse().map((n) => (
            <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {n.stampId && (
                <img
                  src={getAssetUrl(n.stampId)}
                  alt=""
                  style={{ width: 38, height: 38, objectFit: 'contain', flexShrink: 0 }}
                />
              )}
              <div>
                <div style={{ fontSize: 11.5, color: '#8C5A3C', fontWeight: 700 }}>
                  {t(locale, 'pet.collarNoteFrom', {
                    actor: pickText(PLAYERS[n.author].shortLabel, locale),
                  })}
                </div>
                <div style={{ fontSize: 13.5, marginTop: 2, wordBreak: 'break-word' }}>
                  {n.content || '♥'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Personality & Keepsake Bio */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
          {prog.stage === 2 ? pickText(def.fullBio, locale) : pickText(def.personalityShort, locale)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 6, borderTop: '1px dashed #E5D4BE' }}>
          <img
            src={getAssetUrl(def.keepsake.assetId)}
            alt=""
            style={{
              width: 44,
              height: 44,
              objectFit: 'contain',
              filter: prog.stage === 2 ? 'none' : 'brightness(0.25) opacity(0.35)',
            }}
          />
          <div style={{ fontSize: 12, color: prog.stage === 2 ? '#4E783D' : '#7D6351' }}>
            {prog.stage === 2
              ? t(locale, 'pet.keepsakeUnlocked', { title: pickText(def.keepsake.title, locale) })
              : t(locale, 'pet.keepsakeLocked')}
          </div>
        </div>
      </div>

      {/* Shared Renaming & Memo */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'pet.rename')}</div>
        <input
          type="text"
          className="story-input"
          maxLength={20}
          value={nameInput}
          onChange={(e) => {
            setNameInput(e.target.value);
            setSavedFlag(false);
          }}
          placeholder={t(locale, 'pet.renamePlaceholder')}
        />
        {prog.renamedBy && (
          <div style={{ fontSize: 11.5, color: '#8C5A3C' }}>
            {t(locale, 'pet.renamedMeta', {
              actor: pickText(PLAYERS[prog.renamedBy].shortLabel, locale),
            })}
          </div>
        )}
        <div style={{ fontWeight: 700, fontSize: 13, marginTop: 4 }}>{t(locale, 'pet.memoLabel')}</div>
        <textarea
          className="story-textarea"
          rows={2}
          maxLength={80}
          value={memoInput}
          onChange={(e) => {
            setMemoInput(e.target.value);
            setSavedFlag(false);
          }}
          placeholder={t(locale, 'pet.memoPlaceholder')}
        />
        <button
          type="button"
          className="story-btn moss"
          onClick={async () => {
            await onRenamePet(petId, nameInput, memoInput);
            setSavedFlag(true);
          }}
        >
          {savedFlag ? '✓ ' : ''}
          {t(locale, 'pet.saveName')}
        </button>
      </div>

      {/* Tie a Collar Note for Partner */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'pet.collarNoteBtn')}</div>
        <textarea
          className="story-textarea"
          rows={2}
          maxLength={GAME_BALANCE.noteMaxLength}
          value={collarText}
          onChange={(e) => setCollarText(e.target.value)}
          placeholder={t(locale, 'pet.collarPlaceholder')}
        />
        <StampPicker locale={locale} selected={collarStamp} onSelect={setCollarStamp} />
        <button
          type="button"
          className="story-btn primary"
          onClick={async () => {
            const ok = await onSendCollarNote(petId, collarText, collarStamp);
            if (ok) {
              setCollarText('');
            }
          }}
        >
          {t(locale, 'pet.sendCollar')}
        </button>
      </div>
    </StorybookDrawer>
  );
};

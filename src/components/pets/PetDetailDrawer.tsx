import React, { useEffect, useMemo, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { GAME_BALANCE, PET_PACING_CONFIG, PLAYERS } from '@/data/config';
import { PET_RECOMMENDED_NAMES, PETS } from '@/data/pets';
import { RECIPES } from '@/data/recipes';
import { PetRig } from '@/components/pets/PetRig';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { getPetGrowthArchive, getSharedDailyBondEarned } from '@/game/pets/petPacingEngine';
import { formatStampLine } from '@/game/v2/format';
import { pickText, t } from '@/i18n';
import { getLocalTimeSnapshot } from '@/services/time/gameClock';
import '@/styles/v22Goods.css';
import type {
  Locale,
  PetGrowthBand,
  PetId,
  PetMilestoneKind,
  PlayerId,
  RoomSnapshot,
  StampId,
} from '@/types/game';

interface PetDetailDrawerProps {
  petId: PetId;
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs?: number;
  onPatPet: (petId: PetId) => void;
  onRenamePet: (petId: PetId, name: string, memo: string) => Promise<void>;
  onSendCollarNote: (petId: PetId, content: string, stampId: StampId | null) => Promise<boolean>;
  onMarkNoteRead: (noteId: string) => Promise<void>;
  onClose: () => void;
}

const BAND_MEANING: Record<PetGrowthBand, { 'zh-CN': string; 'es-CL': string }> = {
  newcomer: {
    'zh-CN': '刚来到家里，还在慢慢认识每一块地板和角落。',
    'es-CL': 'Recién llegado, conociendo cada rincón despacito.',
  },
  familiar: {
    'zh-CN': '开始记住你们的脚步声，解锁第一段专属小记。',
    'es-CL': 'Ya reconoce sus pasos y desbloqueó su primera nota.',
  },
  fond: {
    'zh-CN': '喜欢窝在熟悉的角落，也会更常留在心仪的位置。',
    'es-CL': 'Se siente cómodo y prefiere quedarse en sus rincones favoritos.',
  },
  close: {
    'zh-CN': '已经是很信任的伙伴，记住了你们一起照顾它的日子。',
    'es-CL': 'Compañero cercano que guarda el cariño compartido.',
  },
  family: {
    'zh-CN': '会主动靠近打招呼，偶尔飘出一颗温暖的小爱心。',
    'es-CL': 'Se acerca a saludar con cariñito y corazones.',
  },
  forever: {
    'zh-CN': '永远的家人，专属纪念信物已珍藏在展示柜里。',
    'es-CL': 'Familia para siempre; su recuerdo especial brilla en la vitrina.',
  },
};

const MILESTONE_LABEL: Record<PetMilestoneKind, { 'zh-CN': string; 'es-CL': string }> = {
  day7: { 'zh-CN': '到家第 7 天', 'es-CL': 'Día 7 en casa' },
  day30: { 'zh-CN': '到家第 30 天', 'es-CL': 'Día 30 en casa' },
  day100: { 'zh-CN': '到家第 100 天', 'es-CL': 'Día 100 en casa' },
  first_both_care: { 'zh-CN': '首次双方照顾', 'es-CL': 'Primer cuidado mutuo' },
  max_bond: { 'zh-CN': '亲密度满级', 'es-CL': 'Vínculo completo' },
  anniversary_1y: { 'zh-CN': '相伴一周年', 'es-CL': 'Primer aniversario' },
};

export const PetDetailDrawer: React.FC<PetDetailDrawerProps> = ({
  petId,
  snapshot,
  seat,
  locale,
  nowMs,
  onPatPet,
  onRenamePet,
  onSendCollarNote,
  onMarkNoteRead,
  onClose,
}) => {
  const effectiveNowMs = nowMs ?? Date.now();
  const def = PETS[petId];
  const prog = snapshot.pets[petId];
  const canName = prog.unlockedBy === seat;
  const [nameInput, setNameInput] = useState(prog.customName ?? '');
  const [memoInput, setMemoInput] = useState(prog.memo ?? '');
  const [collarText, setCollarText] = useState('');
  const [collarStamp, setCollarStamp] = useState<StampId | null>('stamp_paw');
  const [savedFlag, setSavedFlag] = useState(false);

  const archive = useMemo(
    () => getPetGrowthArchive(snapshot, petId, effectiveNowMs),
    [snapshot, petId, effectiveNowMs]
  );

  const capNotice = useMemo(() => {
    const localDate = getLocalTimeSnapshot(seat, effectiveNowMs).localDate;
    const myPats = prog.dailyPatCounts?.[`${seat}:${localDate}`] ?? 0;
    const sharedToday = getSharedDailyBondEarned(snapshot, petId, effectiveNowMs);
    if (prog.bond >= PET_PACING_CONFIG.maxBond) {
      return pickText(
        {
          'zh-CN': '亲密度已经满级啦，摸摸头随时可以，也不会再往下掉哦。',
          'es-CL': 'Ya llegó al máximo vínculo. Puedes acariciarlo siempre; nunca bajará.',
        },
        locale
      );
    }
    if (sharedToday >= PET_PACING_CONFIG.familyDailyBondCapPerPet) {
      return pickText(
        {
          'zh-CN': '今天全家陪它收获满满（每日 +8 亲密度上限已到），摸头反馈依然随时有。',
          'es-CL': 'Hoy ya sumaron mucho cariño (+8 compartido al día). Igual puedes acariciarlo cuando quieras.',
        },
        locale
      );
    }
    if (myPats >= PET_PACING_CONFIG.patDailyEffectiveCapPerSeat) {
      return pickText(
        {
          'zh-CN': '你今天的 2 次有效摸头已经记下啦，继续摸摸头它还是会开心摇摇。',
          'es-CL': 'Tus 2 caricias con puntos de hoy ya están listas; igual se pone feliz si sigues.',
        },
        locale
      );
    }
    return null;
  }, [snapshot, petId, prog, seat, effectiveNowMs, locale]);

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
  const noRecord = pickText({ 'zh-CN': '暂无记录', 'es-CL': 'Sin registro aún' }, locale);
  const sinceRecord = pickText(
    { 'zh-CN': '从记录开始', 'es-CL': 'Desde que empezó el diario' },
    locale
  );

  const participationText = (() => {
    const seats = Array.from(
      new Set([...(archive.participants ?? []), ...(archive.careSeats ?? [])])
    ) as PlayerId[];
    if (seats.length === 0) return sinceRecord;
    return seats.map((pid) => pickText(PLAYERS[pid].shortLabel, locale)).join(' · ');
  })();

  return (
    <StorybookDrawer
      title={displayName}
      subtitle={`${pickText(def.breedName, locale)} · ${pickText(archive.band.label, locale)}`}
      locale={locale}
      onClose={onClose}
    >
      {/* Nickname / breed & provenance stay clearly separated */}
      <div className="story-card pet-identity-card">
        <div className="pet-identity-row">
          <span>{t(locale, 'pet.nickname')}</span>
          <strong>{prog.customName || '—'}</strong>
        </div>
        <div className="pet-identity-row">
          <span>{t(locale, 'pet.breedLabel')}</span>
          <strong>{pickText(def.breedName, locale)}</strong>
        </div>
        <div className="pet-identity-row">
          <span>{t(locale, 'pet.intakeLabel')}</span>
          <strong>
            {prog.unlockedBy
              ? t(locale, 'pet.unlockedBy', {
                  actor: pickText(PLAYERS[prog.unlockedBy].shortLabel, locale),
                })
              : t(locale, 'pet.legacyProvenanceShort')}
          </strong>
        </div>
        {!canName && prog.unlockedBy && (
          <div className="pet-identity-note">
            {t(locale, 'pet.namingRightsNote', {
              actor: pickText(PLAYERS[prog.unlockedBy].shortLabel, locale),
            })}
          </div>
        )}
        {!prog.unlockedBy && (
          <div className="pet-identity-note">{t(locale, 'pet.legacyProvenance')}</div>
        )}
      </div>

      {/* Portrait & Bond Progress */}
      <div className="story-card highlight" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div style={{ width: 100, height: 100, flexShrink: 0 }}>
          <PetRig
            petId={petId}
            pose={prog.isAway ? 'sleep' : 'happy'}
            alt={displayName}
          />
        </div>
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
                background: prog.bond >= 100 ? '#6E9C59' : '#E29B6B',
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
          {capNotice && <div className="v221-cap-note">{capNotice}</div>}
        </div>
      </div>

      {/* V2.2.1 Growth Archive (honest historical nulls, zero countdowns!) */}
      <div className="story-card v221-archive-card" data-pet-growth-archive={petId}>
        <div className="v221-archive-header">
          <strong style={{ fontSize: 13.5 }}>
            {pickText({ 'zh-CN': '成长档案', 'es-CL': 'Diario de crecimiento' }, locale)}
          </strong>
          <span className="v221-band-badge">
            {pickText(archive.band.label, locale)} · {archive.bond}/100
          </span>
        </div>
        <div className="v221-band-meaning">{pickText(BAND_MEANING[archive.band.id], locale)}</div>

        <div className="v221-archive-grid">
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '第一次相遇', 'es-CL': 'Primer encuentro' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.firstMetAt ? formatStampLine(archive.firstMetAt, locale) : noRecord}
            </span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '正式入住', 'es-CL': 'Llegada oficial' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.adoptedAt
                ? `${formatStampLine(archive.adoptedAt, locale)} · ${pickText(
                    {
                      'zh-CN': `到家第 ${archive.daysHome} 天`,
                      'es-CL': `Día ${archive.daysHome} en casa`,
                    },
                    locale
                  )}`
                : noRecord}
            </span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '起名权 / 迎接人', 'es-CL': 'Nombre / Recibió' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.unlockedBy ? pickText(PLAYERS[archive.unlockedBy].shortLabel, locale) : noRecord}
              {' / '}
              {archive.welcomedBy ? pickText(PLAYERS[archive.welcomedBy].shortLabel, locale) : sinceRecord}
            </span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '实际命名人', 'es-CL': 'Le puso nombre' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.renamedBy ? pickText(PLAYERS[archive.renamedBy].shortLabel, locale) : noRecord}
            </span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '双方参与', 'es-CL': 'Cuidado compartido' }, locale)}
            </span>
            <span className="v221-archive-value">{participationText}</span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '偏好料理', 'es-CL': 'Platos favoritos' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.favoriteRecipes
                .map((rid) => (RECIPES[rid] ? pickText(RECIPES[rid].name, locale) : rid))
                .join('、')}
            </span>
          </div>
          <div className="v221-archive-row">
            <span className="v221-archive-label">
              {pickText({ 'zh-CN': '累计摸头 / 喂食', 'es-CL': 'Caricias / Comidas' }, locale)}
            </span>
            <span className="v221-archive-value">
              {archive.totalPats === 0 && archive.totalFeeds === 0
                ? sinceRecord
                : `${archive.totalPats} / ${archive.totalFeeds}`}
            </span>
          </div>
        </div>

        <div style={{ paddingTop: 6, borderTop: '1px dashed #E5D4BE', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#6F5442' }}>
            {pickText({ 'zh-CN': '永久成长回忆', 'es-CL': 'Recuerdos permanentes' }, locale)}
          </div>
          {archive.milestones.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#927764' }}>{sinceRecord}</div>
          ) : (
            <div className="v221-milestone-list">
              {archive.milestones.map((ms) => (
                <div key={ms.key} className="v221-milestone-chip">
                  <strong>{pickText(MILESTONE_LABEL[ms.kind], locale)}</strong>
                  <span>{formatStampLine(ms.achievedAt, locale)}</span>
                </div>
              ))}
            </div>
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
          {prog.bond >= 20 ? pickText(def.fullBio, locale) : pickText(def.personalityShort, locale)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 6, borderTop: '1px dashed #E5D4BE' }}>
          <img
            src={getAssetUrl(def.keepsake.assetId)}
            alt=""
            style={{
              width: 44,
              height: 44,
              objectFit: 'contain',
              filter: archive.keepsakeUnlocked ? 'none' : 'brightness(0.25) opacity(0.35)',
            }}
          />
          <div style={{ fontSize: 12, color: archive.keepsakeUnlocked ? '#4E783D' : '#7D6351' }}>
            {archive.keepsakeUnlocked
              ? t(locale, 'pet.keepsakeUnlocked', { title: pickText(def.keepsake.title, locale) })
              : t(locale, 'pet.keepsakeLocked')}
          </div>
        </div>
      </div>

      {/* Shared Renaming & Memo */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'pet.rename')}</div>
        {canName && (
          <div className="pet-reco-row">
            {PET_RECOMMENDED_NAMES[petId].map((name) => (
              <button
                key={name['zh-CN']}
                type="button"
                className="pet-reco-chip"
                onClick={() => {
                  setNameInput(pickText(name, locale));
                  setSavedFlag(false);
                }}
              >
                {pickText(name, locale)}
              </button>
            ))}
          </div>
        )}
        <input
          type="text"
          className="story-input"
          maxLength={20}
          value={nameInput}
          disabled={!canName}
          onChange={(e) => {
            setNameInput(e.target.value);
            setSavedFlag(false);
          }}
          placeholder={canName ? t(locale, 'pet.renamePlaceholder') : t(locale, 'pet.nameLocked')}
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

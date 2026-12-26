import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PLAYERS } from '@/data/config';
import { PETS } from '@/data/pets';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import { MEMORY_LIST } from '@/data/v22/album';
import { FESTIVE_STAMP_LIST, FESTIVE_STAMPS } from '@/data/v22/christmas';
import { formatStampLine } from '@/game/v2/format';
import { pickText } from '@/i18n';
import type {
  ChristmasActionResult,
  FestiveStampId,
  Locale,
  MemoryId,
  PetId,
  PlayerId,
  RoomSnapshot,
} from '@/types/game';

interface MemoryAlbumPanelProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onStampMemory: (memoryId: MemoryId, stampId: FestiveStampId) => Promise<ChristmasActionResult>;
}

export const MemoryAlbumPanel: React.FC<MemoryAlbumPanelProps> = ({
  snapshot,
  seat,
  locale,
  onStampMemory,
}) => {
  const [selectedId, setSelectedId] = useState<MemoryId | null>(null);
  const [busy, setBusy] = useState(false);

  const album = snapshot.christmas.album;
  const unlockedCount = MEMORY_LIST.filter((m) => Boolean(album[m.id])).length;

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedId]);

  const selectedDef = selectedId ? MEMORY_LIST.find((m) => m.id === selectedId) : null;
  const selectedRec = selectedId ? album[selectedId] : undefined;

  const handleStamp = async (memoryId: MemoryId, stampId: FestiveStampId) => {
    setBusy(true);
    try {
      await onStampMemory(memoryId, stampId);
    } finally {
      setBusy(false);
    }
  };

  const visitorLabel = (visitorPetId: string | null) => {
    if (!visitorPetId) return null;
    const pet = PETS[visitorPetId as PetId];
    return pet ? pickText(pet.breedName, locale) : null;
  };

  return (
    <>
      <div className="xmas-card">
        <div className="xmas-row between">
          <div>
            <h3 className="xmas-card-title">
              {pickText({ 'zh-CN': '永久回忆相册', 'es-CL': 'Álbum de recuerdos permanente' }, locale)}
            </h3>
            <p className="xmas-card-sub">
              {pickText(
                {
                  'zh-CN': '点亮圣诞树、交换礼物、下厨与一起玩掌机的瞬间都会留在这里，季节结束后也能随时翻看盖章。',
                  'es-CL': 'Cada momento del árbol, los regalos y la cocina queda guardado aquí para siempre.',
                },
                locale
              )}
            </p>
          </div>
          <span className="xmas-pill gold">{unlockedCount}/{MEMORY_LIST.length}</span>
        </div>
      </div>

      <div className="xmas-album-grid">
        {MEMORY_LIST.map((def) => {
          const rec = album[def.id];
          const unlocked = Boolean(rec);
          const myStamp = rec?.stamps[seat];
          const otherStamp = rec?.stamps[seat === 'cn' ? 'cl' : 'cn'];

          return (
            <button
              key={def.id}
              type="button"
              className={`xmas-memory-card ${unlocked ? '' : 'locked'}`}
              disabled={!unlocked}
              onClick={() => unlocked && setSelectedId(def.id)}
            >
              <div className={`xmas-memory-thumb ${unlocked ? '' : 'locked-placeholder'}`}>
                {unlocked ? (
                  <img
                    src={getV22AssetUrl(def.assetId as V22AssetId)}
                    alt={pickText(def.title, locale)}
                    loading="lazy"
                  />
                ) : (
                  <span aria-hidden="true">✦</span>
                )}
              </div>
              <div className="xmas-memory-meta">
                <div className="xmas-memory-title">{pickText(def.title, locale)}</div>
                <div className="xmas-memory-hint">
                  {unlocked
                    ? pickText({ 'zh-CN': '点击放大查看', 'es-CL': 'Toca para ampliar' }, locale)
                    : pickText(def.triggerHint, locale)}
                </div>
                {unlocked && (myStamp || otherStamp) && (
                  <div className="xmas-row" style={{ gap: 4, marginTop: 2 }}>
                    {myStamp && (
                      <img
                        src={getV22AssetUrl(FESTIVE_STAMPS[myStamp].assetId as V22AssetId)}
                        alt={pickText(FESTIVE_STAMPS[myStamp].name, locale)}
                        style={{ width: 20, height: 20, objectFit: 'contain' }}
                      />
                    )}
                    {otherStamp && (
                      <img
                        src={getV22AssetUrl(FESTIVE_STAMPS[otherStamp].assetId as V22AssetId)}
                        alt={pickText(FESTIVE_STAMPS[otherStamp].name, locale)}
                        style={{ width: 20, height: 20, objectFit: 'contain' }}
                      />
                    )}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Tap-to-zoom lightbox viewer */}
      {selectedDef && selectedRec && (() => {
        const modalNode = (
          <div
            className="xmas-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={pickText(selectedDef.title, locale)}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedId(null);
            }}
          >
            <div className="xmas-modal-card">
              <img
                src={getV22AssetUrl(selectedDef.assetId as V22AssetId)}
                alt={pickText(selectedDef.title, locale)}
                className="xmas-album-zoom-img"
              />
              <h3 className="xmas-card-title" style={{ fontSize: 17 }}>
                {pickText(selectedDef.title, locale)}
              </h3>
              <div className="xmas-row" style={{ justifyContent: 'center' }}>
                <span className="xmas-pill pine">
                  {pickText(
                    {
                      'zh-CN': `由 ${pickText(PLAYERS[selectedRec.triggerSeat].shortLabel, locale)} 留存`,
                      'es-CL': `Guardado por ${pickText(PLAYERS[selectedRec.triggerSeat].shortLabel, locale)}`,
                    },
                    locale
                  )}
                </span>
                {visitorLabel(selectedRec.visitorPetId) && (
                  <span className="xmas-pill mint">
                    {pickText(
                      {
                        'zh-CN': `访客留影 · ${visitorLabel(selectedRec.visitorPetId)}`,
                        'es-CL': `Visita · ${visitorLabel(selectedRec.visitorPetId)}`,
                      },
                      locale
                    )}
                  </span>
                )}
              </div>
              <div className="xmas-small-muted">{formatStampLine(selectedRec.unlockedAt, locale)}</div>
              <p className="xmas-card-sub" style={{ textAlign: 'left', width: '100%' }}>
                {pickText(selectedRec.story, locale)}
              </p>
              {selectedRec.visitorPetId && (
                <div className="xmas-small-muted" style={{ textAlign: 'left', width: '100%' }}>
                  {pickText(
                    {
                      'zh-CN': '说明：相册里的访客留影不会改变日常宠物解锁进度。',
                      'es-CL': 'Nota: esta foto de visita no cambia el progreso de tus mascotas.',
                    },
                    locale
                  )}
                </div>
              )}

              <hr className="xmas-divider" style={{ width: '100%' }} />

              <div style={{ width: '100%', textAlign: 'left' }}>
                <div className="xmas-small-muted" style={{ marginBottom: 6, fontWeight: 700 }}>
                  {pickText(
                    { 'zh-CN': '盖一枚节日小印章回应', 'es-CL': 'Deja un sello navideño' },
                    locale
                  )}
                </div>
                <div className="xmas-stamp-grid">
                  {FESTIVE_STAMP_LIST.map((st) => {
                    const selected = selectedRec.stamps[seat] === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        className={`xmas-stamp-btn ${selected ? 'selected' : ''}`}
                        disabled={busy}
                        onClick={() => void handleStamp(selectedDef.id, st.id)}
                      >
                        <img src={getV22AssetUrl(st.assetId as V22AssetId)} alt={pickText(st.name, locale)} />
                        <span>{pickText(st.name, locale)}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="xmas-row" style={{ marginTop: 8, justifyContent: 'space-between' }}>
                  {(['cn', 'cl'] as PlayerId[]).map((sid) => {
                    const stId = selectedRec.stamps[sid];
                    return (
                      <span key={sid} className="xmas-small-muted">
                        {pickText(PLAYERS[sid].shortLabel, locale)}:{' '}
                        {stId
                          ? pickText(FESTIVE_STAMPS[stId].name, locale)
                          : pickText({ 'zh-CN': '未盖章', 'es-CL': 'sin sello' }, locale)}
                      </span>
                    );
                  })}
                </div>
              </div>

              <button type="button" className="xmas-btn primary block" onClick={() => setSelectedId(null)}>
                {pickText({ 'zh-CN': '收起回忆', 'es-CL': 'Cerrar recuerdo' }, locale)}
              </button>
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
      })()}
    </>
  );
};

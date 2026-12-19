import React, { useState } from 'react';
import { PLAYERS, getPartnerId } from '@/data/config';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId } from '@/types/game';

interface SettingsDrawerProps {
  seat: PlayerId;
  perspective: PlayerId;
  locale: Locale;
  storageMode: 'local' | 'supabase';
  onSetLocale: (loc: Locale) => void;
  onSetPerspective: (pid: PlayerId) => void;
  onResetSeat: () => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  seat,
  perspective,
  locale,
  storageMode,
  onSetLocale,
  onSetPerspective,
  onResetSeat,
  onClose,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const partnerId = getPartnerId(seat);

  return (
    <StorybookDrawer
      title={t(locale, 'settings.title')}
      locale={locale}
      onClose={onClose}
    >
      {/* Language Switch */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'settings.language')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            className={`story-btn ${locale === 'zh-CN' ? 'primary' : 'soft'}`}
            onClick={() => onSetLocale('zh-CN')}
          >
            简体中文 (zh-CN)
          </button>
          <button
            type="button"
            className={`story-btn ${locale === 'es-CL' ? 'primary' : 'soft'}`}
            onClick={() => onSetLocale('es-CL')}
          >
            Español · Chile (es-CL)
          </button>
        </div>
      </div>

      {/* Seat & Sky Perspective (strictly decoupled!) */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'settings.seatLabel')}</div>
        <div style={{ fontSize: 13.5, color: '#8C5A3C', fontWeight: 700 }}>
          {pickText(PLAYERS[seat].city, locale)} ({seat.toUpperCase()})
        </div>

        <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8 }}>
          {t(locale, 'settings.perspectiveLabel')}
        </div>
        <div style={{ fontSize: 12, color: '#6F5442' }}>{t(locale, 'settings.perspectiveHint')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            className={`story-btn ${perspective === seat ? 'moss' : 'soft'}`}
            onClick={() => onSetPerspective(seat)}
          >
            {pickText(PLAYERS[seat].shortLabel, locale)} ({t(locale, 'hud.returnMyView')})
          </button>
          <button
            type="button"
            className={`story-btn ${perspective === partnerId ? 'moss' : 'soft'}`}
            onClick={() => onSetPerspective(partnerId)}
          >
            {pickText(PLAYERS[partnerId].shortLabel, locale)} ({t(locale, 'hud.switchPerspective')})
          </button>
        </div>
      </div>

      {/* Storage Mode & Device Reset */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'settings.storageMode')}</div>
        <div style={{ fontSize: 13, color: '#6F5442' }}>
          {t(locale, storageMode === 'supabase' ? 'settings.storageCloud' : 'settings.storageLocal')}
        </div>
        <div style={{ fontSize: 12, color: '#7D6351' }}>{t(locale, 'settings.inviteCopyHint')}</div>

        {!confirmingReset ? (
          <button
            type="button"
            className="story-btn soft"
            style={{ marginTop: 6 }}
            onClick={() => setConfirmingReset(true)}
          >
            {t(locale, 'settings.resetSeat')}
          </button>
        ) : (
          <div style={{ background: '#FBECE4', padding: 10, borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t(locale, 'settings.resetConfirm')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="story-btn primary" onClick={onResetSeat}>
                {t(locale, 'settings.resetSeat')}
              </button>
              <button type="button" className="story-btn soft" onClick={() => setConfirmingReset(false)}>
                {t(locale, 'hud.back')}
              </button>
            </div>
          </div>
        )}
      </div>
    </StorybookDrawer>
  );
};

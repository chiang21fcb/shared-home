import React from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { t } from '@/i18n';
import type { Locale } from '@/types/game';

interface PwaUpdateNoticeProps {
  locale: Locale;
  /** When true (e.g. active 45s catch game or cloud write/sync in flight), defer showing the reload banner. */
  deferUpdate?: boolean;
}

export const PwaUpdateNotice: React.FC<PwaUpdateNoticeProps> = ({
  locale,
  deferUpdate = false,
}) => {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      // Gently check for new builds every 60 minutes while app stays open
      if (registration) {
        window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void registration.update();
          }
        }, 60 * 60 * 1000);
      }
    },
  });

  if (!needRefresh || deferUpdate) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 58px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 130,
        width: 'min(440px, calc(100vw - 24px))',
        background: '#FFF9EC',
        border: '1.5px solid #5C4332',
        borderRadius: 16,
        padding: '10px 14px',
        boxShadow: '0 10px 28px rgba(74, 53, 40, 0.22)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <span style={{ fontSize: 12.5, fontWeight: 600, color: '#4A3528', lineHeight: 1.4 }}>
        {t(locale, 'settings.pwaUpdate')}
      </span>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          className="story-btn primary"
          style={{ padding: '6px 11px', fontSize: 12 }}
          disabled={deferUpdate}
          onClick={() => {
            if (!deferUpdate) void updateServiceWorker(true);
          }}
        >
          {t(locale, 'settings.refreshNow')}
        </button>
        <button
          type="button"
          className="story-btn soft"
          style={{ padding: '6px 9px', fontSize: 12 }}
          onClick={() => setNeedRefresh(false)}
        >
          {t(locale, 'hud.close')}
        </button>
      </div>
    </div>
  );
};

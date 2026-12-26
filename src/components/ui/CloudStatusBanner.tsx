import React from 'react';
import { APP_CONFIG } from '@/data/config';
import { t, type MessageKey } from '@/i18n';
import type { CloudState } from '@/types/cloud';
import type { Locale } from '@/types/game';

interface CloudMissingConfigScreenProps {
  locale: Locale;
  onRetry?: () => void;
}

/**
 * Hard stop screen for production cloud builds missing public Supabase configuration.
 * Intentionally NEVER falls back silently to writable local IndexedDB storage.
 */
export const CloudMissingConfigScreen: React.FC<CloudMissingConfigScreenProps> = ({
  locale,
  onRetry,
}) => (
  <div className="onboarding-backdrop" data-cloud-state="missing_config">
    <div className="onboarding-card" role="alert">
      <div style={{ fontSize: 12, fontWeight: 700, color: '#8C5A3C' }}>
        {APP_CONFIG.names['zh-CN']} · {APP_CONFIG.names['es-CL']}
      </div>
      <h1 style={{ margin: 0, fontSize: 20, lineHeight: 1.3, color: '#4A3528' }}>
        {t(locale, 'cloud.missingConfig.title')}
      </h1>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: '#6F5442' }}>
        {t(locale, 'cloud.missingConfig.body')}
      </p>
      <button
        type="button"
        className="story-btn primary"
        style={{ width: '100%' }}
        onClick={() => (onRetry ? onRetry() : window.location.reload())}
      >
        {t(locale, 'cloud.missingConfig.retry')}
      </button>
    </div>
  </div>
);

interface CloudStatusBannerProps {
  cloudState: CloudState;
  locale: Locale;
  onRetry?: () => void;
}

const VISIBLE_STATES = new Set<CloudState>([
  'connecting',
  'syncing',
  'offline',
  'reconnecting',
  'auth_expired',
  'backend_outdated',
  'service_unavailable',
]);

const RETRY_STATES = new Set<CloudState>([
  'offline',
  'reconnecting',
  'backend_outdated',
  'service_unavailable',
]);

const STATUS_STYLE: Record<
  CloudState,
  { bg: string; border: string; color: string }
> = {
  connecting: { bg: '#FFF7E8', border: '#D9A773', color: '#5C4332' },
  unbound: { bg: '#FFF7E8', border: '#D9A773', color: '#5C4332' },
  bound: { bg: '#EDF5E8', border: '#8BA888', color: '#3F6536' },
  connected: { bg: '#EDF5E8', border: '#8BA888', color: '#3F6536' },
  syncing: { bg: '#FFF8EC', border: '#D9B27E', color: '#6F4E33' },
  offline: { bg: '#F6E3D7', border: '#C98A68', color: '#6E3B25' },
  reconnecting: { bg: '#FFF1D7', border: '#D2A86C', color: '#6D4C31' },
  auth_expired: { bg: '#FBECE4', border: '#B95D47', color: '#8A301F' },
  backend_outdated: { bg: '#F5EBF6', border: '#A889B0', color: '#593A61' },
  service_unavailable: { bg: '#FBECE4', border: '#B95D47', color: '#8A301F' },
};

export const CloudStatusBanner: React.FC<CloudStatusBannerProps> = ({
  cloudState,
  locale,
  onRetry,
}) => {
  if (!VISIBLE_STATES.has(cloudState)) return null;

  const style = STATUS_STYLE[cloudState];
  const msgKey = `cloud.status.${cloudState}` as MessageKey;

  return (
    <div
      role="status"
      aria-live="polite"
      data-cloud-banner={cloudState}
      style={{
        position: 'fixed',
        top: 'calc(max(10px, env(safe-area-inset-top)) + 44px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 55,
        width: 'min(480px, calc(100vw - 20px))',
        background: style.bg,
        border: `1.4px solid ${style.border}`,
        borderRadius: 14,
        padding: '6px 12px',
        color: style.color,
        boxShadow: '0 6px 18px rgba(74, 53, 40, 0.14)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        fontSize: 12,
        fontWeight: 700,
        lineHeight: 1.35,
      }}
    >
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t(locale, msgKey)}</span>
      {onRetry && RETRY_STATES.has(cloudState) && (
        <button
          type="button"
          className="story-btn soft tiny"
          style={{ flexShrink: 0, padding: '3px 9px', fontSize: 11 }}
          onClick={onRetry}
        >
          {t(locale, 'cloud.retryBtn')}
        </button>
      )}
    </div>
  );
};

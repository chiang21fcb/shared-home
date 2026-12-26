import React, { useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { APP_CONFIG, PLAYERS } from '@/data/config';
import { formatClockTime, getWorldTimeSnapshot } from '@/services/time/gameClock';
import { detectBrowserPreferredLocale } from '@/stores/useGameStore';
import { IS_OFFLINE_APP } from '@/services/runtime/offlineEntry';
import type { InvitePreview } from '@/services/repositories/gameRepository';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId } from '@/types/game';

interface OnboardingGateProps {
  storageMode: 'local' | 'supabase';
  pendingInviteToken: string | null;
  invitePreview: InvitePreview | null;
  inviteError: string | null;
  busy?: boolean;
  onConfirmSeat: (playerId: PlayerId) => void;
  onRedeemInvite?: (token: string) => void;
  onPreviewManualToken?: (rawInput: string) => void;
}

export const OnboardingGate: React.FC<OnboardingGateProps> = ({
  storageMode,
  pendingInviteToken,
  invitePreview,
  inviteError,
  busy = false,
  onConfirmSeat,
  onRedeemInvite,
  onPreviewManualToken,
}) => {
  const [chosen, setChosen] = useState<PlayerId>('cn');
  const [manualInput, setManualInput] = useState('');
  const [cloudLocale, setCloudLocale] = useState<Locale>(() =>
    invitePreview?.playerId === 'cl'
      ? 'es-CL'
      : invitePreview?.playerId === 'cn'
        ? 'zh-CN'
        : detectBrowserPreferredLocale()
  );

  // Cloud Mode: strictly invite-bound seat ONLY — never read ?seat= or expose arbitrary seat switching!
  if (storageMode === 'supabase') {
    const invitedSeat = invitePreview?.valid ? invitePreview.playerId ?? null : null;
    const activeLocale: Locale = invitedSeat
      ? invitedSeat === 'cl'
        ? 'es-CL'
        : 'zh-CN'
      : cloudLocale;
    const world = getWorldTimeSnapshot(invitedSeat ?? 'cn');

    return (
      <div className="onboarding-backdrop">
        <div className="onboarding-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={getAssetUrl('pet_g01_yellowdog_happy')}
                alt="Welcome dog"
                style={{ width: 68, height: 68, objectFit: 'contain', flexShrink: 0 }}
              />
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#8C5A3C' }}>
                  {APP_CONFIG.names['zh-CN']} · {APP_CONFIG.names['es-CL']}
                </div>
                <h1 style={{ margin: '2px 0 0', fontSize: 19, lineHeight: 1.3 }}>
                  {invitedSeat
                    ? t(activeLocale, 'cloud.inviteHeading')
                    : t(activeLocale, 'cloud.inviteRequiredTitle')}
                </h1>
              </div>
            </div>
            {!invitedSeat && (
              <button
                type="button"
                className="story-btn soft"
                style={{ padding: '5px 10px', fontSize: 12, flexShrink: 0 }}
                onClick={() => setCloudLocale(activeLocale === 'zh-CN' ? 'es-CL' : 'zh-CN')}
              >
                {activeLocale === 'zh-CN' ? 'ES' : '中文'}
              </button>
            )}
          </div>

          {invitedSeat && pendingInviteToken ? (
            <>
              <p style={{ margin: 0, fontSize: 13.5, color: '#6F5442', lineHeight: 1.55 }}>
                {t(activeLocale, 'cloud.inviteConfirmDesc')}
              </p>

              <div className="seat-option selected" style={{ cursor: 'default' }}>
                <img
                  src={getAssetUrl(invitedSeat === 'cn' ? 'obj_basket_china' : 'obj_basket_chile')}
                  alt={invitedSeat}
                  style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>
                    {t(activeLocale, 'cloud.inviteSeatLocked', {
                      city: pickText(PLAYERS[invitedSeat].city, activeLocale),
                    })}
                  </div>
                  <div style={{ fontSize: 12, color: '#6F5442', marginTop: 2 }}>
                    {t(activeLocale, invitedSeat === 'cn' ? 'onboarding.cnSub' : 'onboarding.clSub')}
                  </div>
                  <div style={{ fontSize: 12, color: '#8C5A3C', marginTop: 4, fontWeight: 600 }}>
                    {pickText(PLAYERS[invitedSeat].shortLabel, activeLocale)} ·{' '}
                    {formatClockTime(
                      (invitedSeat === 'cn' ? world.cn : world.cl).hour,
                      (invitedSeat === 'cn' ? world.cn : world.cl).minute
                    )}{' '}
                    · {t(activeLocale, `season.${(invitedSeat === 'cn' ? world.cn : world.cl).season}` as const)}
                  </div>
                </div>
              </div>

              {inviteError && (
                <div style={{ fontSize: 12.5, color: '#9C3B24', fontWeight: 600 }}>{inviteError}</div>
              )}

              <button
                type="button"
                className="story-btn primary"
                disabled={busy}
                style={{ width: '100%', padding: '12px 18px', fontSize: 15 }}
                onClick={() => onRedeemInvite?.(pendingInviteToken)}
              >
                {busy ? '…' : t(activeLocale, 'cloud.inviteButton')}
              </button>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 13.5, color: '#6F5442', lineHeight: 1.55 }}>
                {t(activeLocale, 'cloud.inviteRequiredDesc')}
              </p>

              {inviteError && (
                <div
                  style={{
                    fontSize: 12.5,
                    color: '#9C3B24',
                    background: '#FBECE4',
                    padding: '9px 12px',
                    borderRadius: 12,
                    fontWeight: 600,
                  }}
                >
                  {inviteError}
                </div>
              )}

              <input
                type="text"
                className="story-input"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={t(activeLocale, 'cloud.invitePlaceholder')}
              />

              <button
                type="button"
                className="story-btn primary"
                disabled={busy || manualInput.trim().length < 16}
                style={{ width: '100%', padding: '12px 18px', fontSize: 15 }}
                onClick={() => onPreviewManualToken?.(manualInput)}
              >
                {busy ? '…' : t(activeLocale, 'cloud.inviteSubmit')}
              </button>
              <div style={{ fontSize: 11.5, color: '#7D6351', textAlign: 'center', lineHeight: 1.45 }}>
                {t(activeLocale, 'cloud.noSeatSpoofHint')}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // Local Mock Mode: allow freely picking China or Chile seat for local testing!
  const locale: Locale = chosen === 'cl' ? 'es-CL' : 'zh-CN';
  const world = getWorldTimeSnapshot(chosen);

  return (
    <div className="onboarding-backdrop">
      <div className="onboarding-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <img
            src={getAssetUrl('pet_g01_yellowdog_happy')}
            alt="Welcome dog"
            style={{ width: 72, height: 72, objectFit: 'contain', flexShrink: 0 }}
          />
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#8C5A3C' }}>
              {APP_CONFIG.names['zh-CN']} · {APP_CONFIG.names['es-CL']}
            </div>
            <h1 style={{ margin: '2px 0 0', fontSize: 20, lineHeight: 1.3 }}>
              {t(locale, 'onboarding.welcome')}
            </h1>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 13.5, color: '#6F5442', lineHeight: 1.55 }}>
          {t(locale, 'onboarding.desc')}
        </p>

        {IS_OFFLINE_APP && (
          <div className="onboarding-local-hint">{t(locale, 'onboarding.localV2Hint')}</div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(['cn', 'cl'] as PlayerId[]).map((pid) => {
            const pTime = pid === 'cn' ? world.cn : world.cl;
            const isSelected = chosen === pid;
            const seasonKey = `season.${pTime.season}` as const;
            return (
              <button
                key={pid}
                type="button"
                className={`seat-option ${isSelected ? 'selected' : ''}`}
                onClick={() => setChosen(pid)}
              >
                <img
                  src={getAssetUrl(pid === 'cn' ? 'obj_basket_china' : 'obj_basket_chile')}
                  alt={pid}
                  style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>
                    {t(locale, pid === 'cn' ? 'onboarding.cnTitle' : 'onboarding.clTitle')}
                  </div>
                  <div style={{ fontSize: 12, color: '#6F5442', marginTop: 2 }}>
                    {t(locale, pid === 'cn' ? 'onboarding.cnSub' : 'onboarding.clSub')}
                  </div>
                  <div style={{ fontSize: 12, color: '#8C5A3C', marginTop: 4, fontWeight: 600 }}>
                    {pickText(PLAYERS[pid].shortLabel, locale)} · {formatClockTime(pTime.hour, pTime.minute)} ·{' '}
                    {t(locale, seasonKey)} · {t(locale, pTime.isDaylight ? 'time.day' : 'time.night')}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="story-btn primary"
          style={{ width: '100%', padding: '12px 18px', fontSize: 15 }}
          onClick={() => onConfirmSeat(chosen)}
        >
          {t(locale, 'onboarding.confirm')}
        </button>

        <div style={{ fontSize: 12, color: '#7D6351', textAlign: 'center' }}>
          {t(locale, 'onboarding.rememberNote')}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { APP_CONFIG, PLAYERS } from '@/data/config';
import { formatClockTime, getWorldTimeSnapshot } from '@/services/time/gameClock';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId } from '@/types/game';

interface OnboardingGateProps {
  onConfirmSeat: (playerId: PlayerId) => void;
}

export const OnboardingGate: React.FC<OnboardingGateProps> = ({ onConfirmSeat }) => {
  const [chosen, setChosen] = useState<PlayerId>('cn');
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

import React from 'react';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS, getPartnerId } from '@/data/config';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import {
  formatClockTime,
  formatTimeInZone,
  type WorldTimeSnapshot,
} from '@/services/time/gameClock';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId } from '@/types/game';

interface ClockAndSeasonsDrawerProps {
  mode: 'clocks' | 'hooks';
  worldTime: WorldTimeSnapshot;
  seat: PlayerId;
  perspective: PlayerId;
  locale: Locale;
  onSwitchPerspective: (pid: PlayerId) => void;
  onClose: () => void;
}

export const ClockAndSeasonsDrawer: React.FC<ClockAndSeasonsDrawerProps> = ({
  mode,
  worldTime,
  seat,
  perspective,
  locale,
  onSwitchPerspective,
  onClose,
}) => {
  const partnerId = getPartnerId(seat);
  const viewingPartner = perspective !== seat;

  const dayDeltaKey =
    worldTime.partnerDayDelta === -1
      ? 'time.partnerYesterday'
      : worldTime.partnerDayDelta === 1
        ? 'time.partnerTomorrow'
        : 'time.partnerSameDay';

  return (
    <StorybookDrawer
      title={t(locale, mode === 'hooks' ? 'time.hooksTitle' : 'time.clockTitle')}
      subtitle={
        mode === 'hooks'
          ? t(locale, 'time.hooksDesc')
          : t(locale, 'time.diffHours', { hours: worldTime.hourDifference })
      }
      locale={locale}
      onClose={onClose}
    >
      {worldTime.isSunsetConvergence && (
        <div className="story-card highlight" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src={getAssetUrl('sky_sunset_glow')}
            alt="Sunset convergence"
            style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 10, border: '1.5px solid #5C4332' }}
          />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'time.sunsetConvergence')}</div>
            <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 2 }}>
              {t(locale, 'time.sunsetBanner')}
            </div>
          </div>
        </div>
      )}

      {mode === 'hooks' && (
        <div className="story-card" style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', gap: 12 }}>
          <div style={{ textAlign: 'center' }}>
            <img
              src={getAssetUrl(
                worldTime.cn.season === 'winter' || worldTime.cn.season === 'autumn'
                  ? 'obj_hook_winter'
                  : 'obj_hook_summer'
              )}
              alt="China season"
              style={{ width: 76, height: 76, objectFit: 'contain' }}
            />
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>
              {t(locale, 'time.hooksCnSide', { season: t(locale, `season.${worldTime.cn.season}` as const) })}
            </div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <img
              src={getAssetUrl(
                worldTime.cl.season === 'winter' || worldTime.cl.season === 'autumn'
                  ? 'obj_hook_winter'
                  : 'obj_hook_summer'
              )}
              alt="Chile season"
              style={{ width: 76, height: 76, objectFit: 'contain' }}
            />
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>
              {t(locale, 'time.hooksClSide', { season: t(locale, `season.${worldTime.cl.season}` as const) })}
            </div>
          </div>
        </div>
      )}

      {/* Dual City Live Time Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
        {(['cn', 'cl'] as PlayerId[]).map((pid) => {
          const info = pid === 'cn' ? worldTime.cn : worldTime.cl;
          const isBigWin = pid === perspective;
          const sky = isBigWin ? worldTime.bigWindowSky : worldTime.smallWindowSky;
          return (
            <div key={pid} className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{pickText(PLAYERS[pid].city, locale)}</strong>
                <span style={{ fontSize: 11.5, color: '#8C5A3C', fontWeight: 600 }}>
                  {t(locale, isBigWin ? 'time.windowBigTitle' : 'time.windowSmallTitle')}
                </span>
              </div>
              <img
                src={getAssetUrl(sky)}
                alt={sky}
                style={{
                  width: '100%',
                  height: 76,
                  objectFit: 'cover',
                  borderRadius: 12,
                  border: '1.5px solid #DECAB1',
                }}
              />
              <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: 1 }}>
                {formatClockTime(info.hour, info.minute)}
              </div>
              <div style={{ fontSize: 12.5, color: '#6F5442', display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span>
                  {t(locale, 'time.localDate')}：{info.localDate}
                </span>
                <span>
                  {t(locale, 'time.localSeason')}：{t(locale, `season.${info.season}` as const)} ·{' '}
                  {t(locale, info.isDaylight ? 'time.day' : 'time.night')}
                </span>
                <span>
                  {t(locale, 'time.sunTimes')}：{formatTimeInZone(info.sunriseMs, info.timezone)} /{' '}
                  {formatTimeInZone(info.sunsetMs, info.timezone)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="story-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, dayDeltaKey)}</div>
          <div style={{ fontSize: 12, color: '#6F5442' }}>
            {t(locale, 'time.diffLabel')}：{t(locale, 'time.diffHours', { hours: worldTime.hourDifference })}
          </div>
        </div>
        <button
          type="button"
          className="story-btn soft"
          onClick={() => onSwitchPerspective(viewingPartner ? seat : partnerId)}
        >
          {t(locale, viewingPartner ? 'hud.returnMyView' : 'hud.switchPerspective')}
        </button>
      </div>
    </StorybookDrawer>
  );
};

import React, { useRef, useState } from 'react';
import { PLAYERS, getPartnerId } from '@/data/config';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import type { MigrationImportResult } from '@/services/repositories/gameRepository';
import { pickText, t } from '@/i18n';
import type { Locale, PlayerId, RoomSnapshot } from '@/types/game';

interface SettingsDrawerProps {
  seat: PlayerId;
  perspective: PlayerId;
  locale: Locale;
  storageMode: 'local' | 'supabase';
  onSetLocale: (loc: Locale) => void;
  onSetPerspective: (pid: PlayerId) => void;
  v2Enabled: boolean;
  shareFootprints: boolean;
  mapPlaques: boolean | null;
  onSetShareFootprints: (enabled: boolean) => void;
  onSetMapPlaques: (enabled: boolean | null) => void;
  christmasStarted?: boolean;
  christmasVisualEnabled?: boolean;
  onSetChristmasVisualEnabled?: (enabled: boolean) => void;
  onExportSnapshotCopy?: () => Promise<RoomSnapshot | null>;
  onImportMigratedCopy?: (rawSnapshot: unknown) => Promise<MigrationImportResult>;
  onReplayTutorial: () => void;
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
  v2Enabled,
  shareFootprints,
  mapPlaques,
  onSetShareFootprints,
  onSetMapPlaques,
  christmasStarted = false,
  christmasVisualEnabled = true,
  onSetChristmasVisualEnabled,
  onExportSnapshotCopy,
  onImportMigratedCopy,
  onReplayTutorial,
  onResetSeat,
  onClose,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [migrationText, setMigrationText] = useState('');
  const [migrationStatus, setMigrationStatus] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const partnerId = getPartnerId(seat);

  const handleExport = async () => {
    if (!onExportSnapshotCopy) return;
    const copy = await onExportSnapshotCopy();
    if (!copy) return;
    const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `casa-manana-v221-copy-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMigrationStatus({ tone: 'ok', text: t(locale, 'settings.migrationExported') });
  };

  const handleImport = async (rawStr: string) => {
    if (!onImportMigratedCopy || !rawStr.trim()) return;
    setMigrationBusy(true);
    setMigrationStatus(null);
    try {
      const parsed: unknown = JSON.parse(rawStr);
      const res = await onImportMigratedCopy(parsed);
      if (res.ok) {
        setMigrationText('');
        setMigrationStatus({
          tone: 'ok',
          text: t(locale, 'settings.migrationSuccess', {
            cards: res.report.mappedCards,
            packs: res.report.mappedPacks,
          }),
        });
      } else {
        setMigrationStatus({
          tone: 'err',
          text: res.errorKey ? t(locale, res.errorKey) : t(locale, 'settings.migrationFailed'),
        });
      }
    } catch {
      setMigrationStatus({ tone: 'err', text: t(locale, 'settings.migrationFailed') });
    } finally {
      setMigrationBusy(false);
    }
  };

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

      {v2Enabled && (
        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'settings.v2Title')}</div>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={shareFootprints}
              onChange={(e) => onSetShareFootprints(e.target.checked)}
            />
            <span>
              <strong>{t(locale, 'settings.shareFootprints')}</strong>
              <em>{t(locale, 'settings.shareFootprintsHint')}</em>
            </span>
          </label>
          {onSetChristmasVisualEnabled && (
            <label className="settings-check">
              <input
                type="checkbox"
                checked={christmasVisualEnabled}
                onChange={(e) => onSetChristmasVisualEnabled(e.target.checked)}
              />
              <span>
                <strong>{t(locale, 'settings.christmasVisual')}</strong>
                <em>
                  {christmasStarted
                    ? t(locale, 'settings.christmasVisualHint')
                    : t(locale, 'settings.christmasNotStarted')}
                </em>
              </span>
            </label>
          )}
          <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 4 }}>{t(locale, 'settings.mapPlaques')}</div>
          <div className="settings-segment">
            <button
              type="button"
              className={`story-btn tiny ${mapPlaques === null ? 'primary' : 'soft'}`}
              onClick={() => onSetMapPlaques(null)}
            >
              {t(locale, 'settings.mapAuto')}
            </button>
            <button
              type="button"
              className={`story-btn tiny ${mapPlaques === true ? 'primary' : 'soft'}`}
              onClick={() => onSetMapPlaques(true)}
            >
              {t(locale, 'settings.mapOn')}
            </button>
            <button
              type="button"
              className={`story-btn tiny ${mapPlaques === false ? 'primary' : 'soft'}`}
              onClick={() => onSetMapPlaques(false)}
            >
              {t(locale, 'settings.mapOff')}
            </button>
          </div>
          <div style={{ fontSize: 12, color: '#6F5442' }}>{t(locale, 'settings.mapHint')}</div>
          <button type="button" className="story-btn soft tiny" onClick={onReplayTutorial}>
            {t(locale, 'tutorial.replay')}
          </button>
          <div className="settings-privacy">
            <strong>{t(locale, 'settings.privacyTitle')}</strong>
            <span>{t(locale, 'settings.privacyBody')}</span>
          </div>
        </div>
      )}

      {/* Optional V2.1 Copy Export / Import Upgrade (strictly isolated!) */}
      {v2Enabled && storageMode === 'local' && (onExportSnapshotCopy || onImportMigratedCopy) && (
        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'settings.migrationTitle')}</div>
          <div style={{ fontSize: 12, color: '#6F5442', lineHeight: 1.45 }}>
            {t(locale, 'settings.migrationDesc')}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {onExportSnapshotCopy && (
              <button type="button" className="story-btn soft tiny" onClick={() => void handleExport()}>
                {t(locale, 'settings.migrationExport')}
              </button>
            )}
            {onImportMigratedCopy && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void file.text().then((txt) => void handleImport(txt));
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="story-btn soft tiny"
                  disabled={migrationBusy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t(locale, 'settings.migrationChooseFile')}
                </button>
              </>
            )}
          </div>
          {onImportMigratedCopy && (
            <>
              <textarea
                className="story-textarea"
                rows={3}
                value={migrationText}
                onChange={(e) => setMigrationText(e.target.value)}
                placeholder={t(locale, 'settings.migrationPlaceholder')}
              />
              <button
                type="button"
                className="story-btn moss tiny"
                disabled={migrationBusy || !migrationText.trim()}
                onClick={() => void handleImport(migrationText)}
              >
                {t(locale, 'settings.migrationImportBtn')}
              </button>
            </>
          )}
          {migrationStatus && (
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '6px 9px',
                borderRadius: 10,
                background: migrationStatus.tone === 'ok' ? '#EDF5E8' : '#FBECE2',
                color: migrationStatus.tone === 'ok' ? '#42602F' : '#8A3F2C',
              }}
            >
              {migrationStatus.text}
            </div>
          )}
        </div>
      )}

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

import React, { useEffect } from 'react';
import { getAssetUrl } from '@/data/assets';
import { STAMP_LIST } from '@/data/stamps';
import { pickText, t } from '@/i18n';
import type { Locale, StampId } from '@/types/game';

interface StorybookDrawerProps {
  title: string;
  subtitle?: string;
  locale: Locale;
  onClose: () => void;
  children: React.ReactNode;
}

export const StorybookDrawer: React.FC<StorybookDrawerProps> = ({
  title,
  subtitle,
  locale,
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-sheet">
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">{title}</h2>
            {subtitle && <p className="drawer-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="drawer-close" onClick={onClose}>
            {t(locale, 'hud.close')}
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
};

interface StampPickerProps {
  locale: Locale;
  selected: StampId | null;
  onSelect: (stampId: StampId | null) => void;
}

export const StampPicker: React.FC<StampPickerProps> = ({
  locale,
  selected,
  onSelect,
}) => {
  return (
    <div className="stamp-grid">
      {STAMP_LIST.map((st) => {
        const isSel = selected === st.id;
        return (
          <button
            key={st.id}
            type="button"
            className={`stamp-tile ${isSel ? 'selected' : ''}`}
            title={pickText(st.meaning, locale)}
            onClick={() => onSelect(isSel ? null : st.id)}
          >
            <img src={getAssetUrl(st.id)} alt={pickText(st.name, locale)} />
            <span>{pickText(st.name, locale)}</span>
          </button>
        );
      })}
    </div>
  );
};

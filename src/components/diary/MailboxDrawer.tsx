import React from 'react';
import { getAssetUrl, getPetPoseUrl } from '@/data/assets';
import { PLAYERS } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { buildPetDiaryReport } from '@/game/diary/diaryEngine';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText, t } from '@/i18n';
import type { Locale, PetId, PlayerId, RecipeId, RoomEvent, RoomSnapshot, StampId } from '@/types/game';

interface MailboxDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onMarkDiaryRead: (lastEventId: string) => void;
  onClose: () => void;
}

function summarizeHistoryEvent(ev: RoomEvent, snapshot: RoomSnapshot, locale: Locale): string {
  const actor = pickText(PLAYERS[ev.actor].shortLabel, locale);
  const dish =
    typeof ev.data.recipeId === 'string' && RECIPES[ev.data.recipeId as RecipeId]
      ? pickText(RECIPES[ev.data.recipeId as RecipeId].name, locale)
      : '';
  const pet =
    typeof ev.data.petId === 'string'
      ? getPetDisplayName(ev.data.petId as PetId, snapshot, locale)
      : '';
  const st =
    typeof ev.data.stampId === 'string' && STAMPS[ev.data.stampId as StampId]
      ? pickText(STAMPS[ev.data.stampId as StampId].name, locale)
      : '';

  if (locale === 'es-CL') {
    switch (ev.type) {
      case 'collect_basket':
        return `${actor} guardó su canasta matutina en el refri.`;
      case 'help_collect_basket':
        return `${actor} ayudó a guardar la canasta del otro lado.`;
      case 'cook_meal':
        return `${actor} cocinó «${dish}».`;
      case 'leave_meal':
        return `${actor} dejó «${dish}» bajo la campana de vidrio.`;
      case 'receive_meal':
        return `${actor} recibió «${dish}» de la mesa.`;
      case 'start_relay':
        return `${actor} encendió la olla lenta con «${dish}».`;
      case 'finish_relay':
        return `${actor} destapó y completó el relevo de «${dish}».`;
      case 'feed_pet':
        return `${actor} le dio de comer a ${pet}.`;
      case 'pet_arrived':
        return `¡${pet} llegó por primera vez al hogar!`;
      case 'pet_renamed':
        return `${actor} le puso nombre a ${pet}.`;
      case 'rescue_home':
        return `${actor} completó un rescate del hogar ✓`;
      case 'write_note':
        return `${actor} dejó una notita nueva.`;
      case 'send_stamp':
        return `${actor} envió el sticker «${st}».`;
      case 'both_online':
        return `¡Coincidieron los dos en casa al mismo tiempo!`;
      default:
        return `${actor} pasó a cuidar la casa.`;
    }
  }

  switch (ev.type) {
    case 'collect_basket':
      return `${actor} 收下了清晨补给篮。`;
    case 'help_collect_basket':
      return `${actor} 帮对方把清晨篮搬进了共享冰箱。`;
    case 'cook_meal':
      return `${actor} 做了「${dish}」。`;
    case 'leave_meal':
      return `${actor} 盖上餐罩留了一份「${dish}」。`;
    case 'receive_meal':
      return `${actor} 开心收下了餐桌上的「${dish}」。`;
    case 'start_relay':
      return `${actor} 启动了双人接力锅「${dish}」。`;
    case 'finish_relay':
      return `${actor} 揭盖完成了接力料理「${dish}」。`;
    case 'feed_pet':
      return `${actor} 喂了 ${pet} 吃热乎料理。`;
    case 'pet_arrived':
      return `新朋友 ${pet} 推门加入了我们的小家！`;
    case 'pet_renamed':
      return `${actor} 为小伙伴起名为「${pet}」。`;
    case 'rescue_home':
      return `${actor} 完成了队友救场「今日小家由我保卫成功 ✓」。`;
    case 'write_note':
      return `${actor} 留下了一张暖心小纸条。`;
    case 'send_stamp':
      return `${actor} 贴上了一枚「${st}」心情印章。`;
    case 'both_online':
      return `两人难得同时推门回到了小家，落地灯悄悄变暖。`;
    default:
      return `${actor} 回来照料了小家。`;
  }
}

export const MailboxDrawer: React.FC<MailboxDrawerProps> = ({
  snapshot,
  seat,
  locale,
  onMarkDiaryRead,
  onClose,
}) => {
  const report = buildPetDiaryReport(snapshot, seat, locale);
  const recentNotes = [...snapshot.notes].reverse().slice(0, 8);
  const recentEvents = [...snapshot.events].reverse().slice(0, 14);

  return (
    <StorybookDrawer
      title={t(locale, 'mailbox.title')}
      subtitle={t(locale, 'mailbox.subtitle')}
      locale={locale}
      onClose={onClose}
    >
      {/* Pet-Voice Asynchronous Diary */}
      <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#8C5A3C' }}>
          {t(locale, 'mailbox.diarySection')}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <img
            src={getPetPoseUrl(report.narratorPetId, report.hasPartnerEvents ? 'happy' : 'idle')}
            alt={report.narratorName}
            style={{ width: 72, height: 72, objectFit: 'contain', flexShrink: 0 }}
          />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4 }}>
              {report.narratorName}
            </div>
            {report.lines.map((line, idx) => (
              <p key={idx} style={{ margin: '0 0 5px', fontSize: 13.5, lineHeight: 1.55 }}>
                “{line}”
              </p>
            ))}
          </div>
        </div>
        {report.hasPartnerEvents && report.latestEventId && (
          <button
            type="button"
            className="story-btn primary"
            onClick={() => onMarkDiaryRead(report.latestEventId!)}
          >
            {t(locale, 'mailbox.markRead')}
          </button>
        )}
      </div>

      {/* Recent Notes & Stamps */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'mailbox.notesSection')}</div>
        {recentNotes.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#6F5442' }}>{t(locale, 'fridge.noNotes')}</div>
        ) : (
          recentNotes.map((n) => (
            <div
              key={n.id}
              style={{
                background: '#FFFDF8',
                border: '1px solid #E5D4BE',
                borderRadius: 12,
                padding: '8px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              {n.stampId && (
                <img
                  src={getAssetUrl(n.stampId)}
                  alt={n.stampId}
                  style={{ width: 34, height: 34, objectFit: 'contain' }}
                />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11.5, color: '#8C5A3C', fontWeight: 700 }}>
                  {pickText(PLAYERS[n.author].shortLabel, locale)} ·{' '}
                  {n.type === 'collar'
                    ? t(locale, 'pet.collarNoteTitle')
                    : n.type === 'meal_card'
                      ? t(locale, 'cloche.title')
                      : t(locale, 'fridge.notesTab')}
                </div>
                <div style={{ fontSize: 13, marginTop: 2, wordBreak: 'break-word' }}>
                  {n.content || (n.stampId ? pickText(STAMPS[n.stampId].meaning, locale) : '')}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Recent Structured Event History */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t(locale, 'mailbox.historySection')}</div>
        {recentEvents.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#6F5442' }}>{t(locale, 'mailbox.emptyDiary')}</div>
        ) : (
          recentEvents.map((ev) => (
            <div
              key={ev.id}
              style={{
                fontSize: 12.5,
                color: '#5C4332',
                padding: '5px 0',
                borderBottom: '1px dashed #E9DAC4',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>{summarizeHistoryEvent(ev, snapshot, locale)}</span>
              <span style={{ fontSize: 11, color: '#927764', flexShrink: 0 }}>
                {new Date(ev.createdAt).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          ))
        )}
      </div>
    </StorybookDrawer>
  );
};

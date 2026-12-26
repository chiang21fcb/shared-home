import React, { useEffect, useState } from 'react';
import { getAssetUrl, getPetPoseUrl } from '@/data/assets';
import { PLAYERS } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { FootprintsTimeline } from '@/components/diary/FootprintsTimeline';
import { CardBookPanel, PacksPanel } from '@/components/packs/CardBookAndPacks';
import { buildPetDiaryReport } from '@/game/diary/diaryEngine';
import { getPetDisplayName } from '@/game/pets/petEngine';
import type { GiftPackResult, OpenPackResult } from '@/game/v2/packsEngine';
import type { SetTimelineStampResult } from '@/game/v2/timeline';
import { MUG_DRINKS } from '@/data/v22/goods';
import { FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { pickText, t } from '@/i18n';
import type {
  FestiveRecipeId,
  Locale,
  MugDrinkId,
  PetId,
  PlaceableGoodId,
  PlayerId,
  RecipeId,
  RoomEvent,
  RoomSnapshot,
  SeriesCardId,
  StampId,
} from '@/types/game';

export type MailboxTab = 'diary' | 'timeline' | 'cards' | 'packs';

interface MailboxDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  v2Enabled: boolean;
  initialTab?: MailboxTab;
  initialFocusCardKey?: string | null;
  onMarkDiaryRead: (lastEventId: string) => void;
  onSetTimelineStamp: (cardKey: string, stampId: StampId) => Promise<SetTimelineStampResult>;
  onOpenPack: (packId: string) => Promise<OpenPackResult>;
  onGiftPack: (packId: string, note: string) => Promise<GiftPackResult>;
  onSetCardReview: (cardId: SeriesCardId, text: string) => Promise<void>;
  onOpenGoodsForCard?: (goodId: PlaceableGoodId) => void;
  onAcknowledgePetMilestones?: () => void;
  onOpenVisitor?: () => void;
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
  const drink =
    typeof ev.data.drinkId === 'string' && MUG_DRINKS[ev.data.drinkId as MugDrinkId]
      ? pickText(MUG_DRINKS[ev.data.drinkId as MugDrinkId].name, locale)
      : '';
  const festDish =
    typeof ev.data.recipeId === 'string' && FESTIVE_RECIPES[ev.data.recipeId as FestiveRecipeId]
      ? pickText(FESTIVE_RECIPES[ev.data.recipeId as FestiveRecipeId].name, locale)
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
        return `¡${pet} se mudó oficialmente a casa!`;
      case 'visitor_trace':
        return `Aparecieron huellitas nuevas cerca de la puerta.`;
      case 'visitor_arrived':
        return `Un amiguito curioso se asomó por la entrada.`;
      case 'visitor_interacted':
        return `${actor} compartió un ratito con ${pet} en la entrada.`;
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
      case 'good_moon_note':
        return `${actor} dejó una nota en la lámpara lunar.`;
      case 'good_drink_sent':
        return `${actor} preparó «${drink || 'bebida'}» en los tazones.`;
      case 'good_drink_claimed':
        return `${actor} tomó «${drink || 'bebida'}» de su tazón.`;
      case 'good_snow_sent':
        return `${actor} envió una nevada desde la bola de nieve.`;
      case 'good_petals_sent':
        return `${actor} envió pétalos de jacarandá.`;
      case 'good_cookie_baked':
        return `${actor} horneó galletas para el frasco.`;
      case 'fest_season_started':
        return `${actor} inauguró la temporada de Navidad.`;
      case 'fest_tree_lit':
        return `¡Se encendió el árbol de Navidad de dos hemisferios!`;
      case 'fest_gift_sent':
        // Zero-leak: never reference giftType or note!
        return `${actor} dejó un regalo secreto bajo el árbol.`;
      case 'fest_gift_opened':
        return `${actor} abrió su regalo secreto bajo el árbol.`;
      case 'fest_stocking_sent':
        return `${actor} dejó un detalle en la bota navideña.`;
      case 'fest_stocking_claimed':
        return `${actor} abrió un detalle de la bota navideña.`;
      case 'fest_dish_cooked':
        return `${actor} preparó «${festDish || 'plato navideño'}».`;
      case 'fest_dinner_prepared':
        return `${actor} preparó parte de la cena de Navidad.`;
      case 'fest_dinner_enjoyed':
        return `${actor} disfrutó la cena navideña.`;
      case 'catch_challenge_sent':
        return `${actor} dejó un desafío de Atrapa los regalos.`;
      case 'catch_challenge_completed':
        return `${actor} completó el desafío de Atrapa los regalos.`;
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
      return `新家人 ${pet} 正式搬进了我们的小家！`;
    case 'visitor_trace':
      return `门口悄悄出现了一串新的小爪印。`;
    case 'visitor_arrived':
      return `玄关有位小家伙探头张望啦。`;
    case 'visitor_interacted':
      return `${actor} 陪玄关的 ${pet} 玩了一会儿。`;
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
    case 'good_moon_note':
      return `${actor} 在月亮灯上留了一句话。`;
    case 'good_drink_sent':
      return `${actor} 泡了一杯「${drink || '热饮'}」放进双人马克杯。`;
    case 'good_drink_claimed':
      return `${actor} 喝掉了杯里的「${drink || '饮品'}」。`;
    case 'good_snow_sent':
      return `${actor} 摇雪景球寄去了一场小雪。`;
    case 'good_petals_sent':
      return `${actor} 寄去了一阵蓝花楹花瓣。`;
    case 'good_cookie_baked':
      return `${actor} 烤了一炉小曲奇放进共享罐。`;
    case 'fest_season_started':
      return `${actor} 开启了第一场圣诞季。`;
    case 'fest_tree_lit':
      return `双半球圣诞树被正式点亮啦！`;
    case 'fest_gift_sent':
      // Zero-leak: never reveal giftType or note!
      return `${actor} 在圣诞树下放了一只秘密礼盒。`;
    case 'fest_gift_opened':
      return `${actor} 拆开了圣诞树下的秘密礼盒。`;
    case 'fest_stocking_sent':
      return `${actor} 往圣诞袜里放了一份小心意。`;
    case 'fest_stocking_claimed':
      return `${actor} 拆开了圣诞袜里的小礼物。`;
    case 'fest_dish_cooked':
      return `${actor} 做了节日料理「${festDish || '圣诞小食'}」。`;
    case 'fest_dinner_prepared':
      return `${actor} 准备了双半球圣诞大餐的一道菜。`;
    case 'fest_dinner_enjoyed':
      return `${actor} 享用了双半球圣诞大餐。`;
    case 'catch_challenge_sent':
      return `${actor} 发起了一场《圣诞接礼物》挑战。`;
    case 'catch_challenge_completed':
      return `${actor} 完成了《圣诞接礼物》挑战。`;
    default:
      return `${actor} 回来照料了小家。`;
  }
}

export const MailboxDrawer: React.FC<MailboxDrawerProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  v2Enabled,
  initialTab = 'diary',
  initialFocusCardKey = null,
  onMarkDiaryRead,
  onSetTimelineStamp,
  onOpenPack,
  onGiftPack,
  onSetCardReview,
  onOpenGoodsForCard,
  onAcknowledgePetMilestones,
  onOpenVisitor,
  onClose,
}) => {
  const [tab, setTab] = useState<MailboxTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const report = buildPetDiaryReport(snapshot, seat, locale);
  const recentNotes = [...snapshot.notes].reverse().slice(0, 8);
  const recentEvents = [...snapshot.events].reverse().slice(0, 14);
  const unopenedPackCount = snapshot.packs.filter(
    (pack) =>
      pack.status === 'unopened' &&
      (pack.recipient === seat || pack.location === 'entry')
  ).length;

  return (
    <StorybookDrawer
      title={t(locale, 'mailbox.title')}
      subtitle={t(locale, 'mailbox.subtitle')}
      locale={locale}
      onClose={onClose}
    >
      {v2Enabled && (
        <div className="story-tabs">
          <button
            type="button"
            className={`story-tab ${tab === 'diary' ? 'active' : ''}`}
            onClick={() => setTab('diary')}
          >
            {t(locale, 'mailbox.tabDiary')}
          </button>
          <button
            type="button"
            className={`story-tab ${tab === 'timeline' ? 'active' : ''}`}
            onClick={() => setTab('timeline')}
          >
            {t(locale, 'mailbox.tabTimeline')}
          </button>
          <button
            type="button"
            className={`story-tab ${tab === 'cards' ? 'active' : ''}`}
            onClick={() => setTab('cards')}
          >
            {t(locale, 'mailbox.tabCards')}
          </button>
          <button
            type="button"
            className={`story-tab ${tab === 'packs' ? 'active' : ''}`}
            onClick={() => setTab('packs')}
          >
            {t(locale, 'mailbox.tabPacks')} ({unopenedPackCount})
          </button>
        </div>
      )}

      {tab === 'diary' && (
        <>
      {snapshot.petPacing.activeVisitor && onOpenVisitor && (
        <div
          className="story-card"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#FFF5E4' }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#5C4332' }}>
            {snapshot.petPacing.activeVisitor.stage === 'ready_to_welcome'
              ? t(locale, 'pet.visitor.readyNote')
              : snapshot.petPacing.activeVisitor.stage === 'visiting'
                ? t(locale, 'pet.visitor.arrivedNote')
                : t(locale, 'pet.visitor.traceNote')}
          </span>
          <button type="button" className="story-btn primary tiny" onClick={onOpenVisitor}>
            {t(locale, 'pet.visitor.openBtn')}
          </button>
        </div>
      )}

      {snapshot.petPacing.pendingMilestoneNoticeKeys.length > 0 && (
        <div
          className="story-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 6, background: '#EDF5E8' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 12.5, color: '#3F6536' }}>
              {t(locale, 'pet.milestone.bannerTitle', {
                count: snapshot.petPacing.pendingMilestoneNoticeKeys.length,
              })}
            </strong>
            {onAcknowledgePetMilestones && (
              <button type="button" className="story-btn moss tiny" onClick={onAcknowledgePetMilestones}>
                {t(locale, 'pet.milestone.bannerAction')}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {snapshot.petPacing.pendingMilestoneNoticeKeys.slice(0, 6).map((key) => {
              const rec = snapshot.petPacing.milestones.find((m) => m.key === key);
              if (!rec) return null;
              return (
                <span
                  key={key}
                  style={{
                    fontSize: 11,
                    background: '#FFFDF8',
                    border: '1px solid #C5D9B8',
                    borderRadius: 999,
                    padding: '2px 8px',
                    color: '#3F6536',
                  }}
                >
                  {getPetDisplayName(rec.petId, snapshot, locale)} · {t(locale, `pet.milestone.${rec.kind}` as const)}
                </span>
              );
            })}
          </div>
        </div>
      )}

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
        </>
      )}

      {v2Enabled && tab === 'timeline' && (
        <FootprintsTimeline
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={nowMs}
          onSetStamp={onSetTimelineStamp}
          initialFocusCardKey={initialFocusCardKey}
        />
      )}

      {v2Enabled && tab === 'cards' && (
        <CardBookPanel
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onSetReview={onSetCardReview}
          onOpenGoodsForCard={onOpenGoodsForCard}
        />
      )}

      {v2Enabled && tab === 'packs' && (
        <PacksPanel
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          onOpenPack={onOpenPack}
          onGiftPack={onGiftPack}
          onGoToCards={() => setTab('cards')}
          onOpenGoodsForCard={onOpenGoodsForCard}
        />
      )}
    </StorybookDrawer>
  );
};

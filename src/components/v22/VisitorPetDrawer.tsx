import React, { useMemo, useState } from 'react';
import { PetRig } from '@/components/pets/PetRig';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { PLAYERS } from '@/data/config';
import { PETS } from '@/data/pets';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { pickText } from '@/i18n';
import '@/styles/v22Goods.css';
import type {
  Locale,
  PetId,
  PetPacingErrorKey,
  PlayerId,
  RoomSnapshot,
  VisitorInteractionKind,
  VisitorInteractResult,
  WelcomeVisitorResult,
} from '@/types/game';

export interface VisitorPetDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onInteract: (expectedPetId: PetId, kind: VisitorInteractionKind) => Promise<VisitorInteractResult>;
  onWelcome: (expectedPetId: PetId) => Promise<WelcomeVisitorResult>;
  onClose: () => void;
}

const ERROR_COPY: Record<PetPacingErrorKey, { 'zh-CN': string; 'es-CL': string }> = {
  'error.noActiveVisitor': {
    'zh-CN': '门口此刻安静得很，没有等待的小访客啦。',
    'es-CL': 'La puerta está tranquilita; no hay ninguna visita esperando ahora.',
  },
  'error.visitorChanged': {
    'zh-CN': '门口的小访客已经换了状态，请关掉再重新打开看看。',
    'es-CL': 'La visita cambió de estado; cierra y vuelve a abrir esta ventanita.',
  },
  'error.visitorNotReady': {
    'zh-CN': '它还有一点点害羞，先打个招呼、多陪它一会儿吧。',
    'es-CL': 'Todavía está un poquito tímido; salúdalo primero y dale un rato más.',
  },
  'error.visitorAlreadyWelcomed': {
    'zh-CN': '这只小家伙已经正式住进家里啦。',
    'es-CL': 'Este pequeñito ya se mudó oficialmente a casa.',
  },
};

export const VisitorPetDrawer: React.FC<VisitorPetDrawerProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  onInteract,
  onWelcome,
  onClose,
}) => {
  void nowMs;
  const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
  const visitor = snapshot.petPacing?.activeVisitor ?? null;
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [welcomedPetId, setWelcomedPetId] = useState<PetId | null>(null);

  const goldenName = useMemo(
    () => getPetDisplayName('g01', snapshot, locale),
    [snapshot, locale]
  );

  // Empty or already-welcomed guard so stale drawers can never adopt another pet.
  if (!visitor) {
    const justWelcomedDef = welcomedPetId ? PETS[welcomedPetId] : null;
    return (
      <StorybookDrawer
        title={
          justWelcomedDef
            ? pickText(
                {
                  'zh-CN': `欢迎 ${pickText(justWelcomedDef.breedName, locale)} 回家`,
                  'es-CL': `¡Bienvenido a casa, ${pickText(justWelcomedDef.breedName, locale)}!`,
                },
                locale
              )
            : pickText({ 'zh-CN': '门口的小访客', 'es-CL': 'Visita en la puerta' }, locale)
        }
        locale={locale}
        onClose={onClose}
      >
        <div className="story-card v221-visitor-empty">
          {justWelcomedDef && welcomedPetId && (
            <div className="v221-visitor-portrait">
              <PetRig petId={welcomedPetId} pose="happy" />
            </div>
          )}
          <div style={{ fontSize: 13.5, lineHeight: 1.55, color: '#4A3528' }}>
            {justWelcomedDef
              ? pickText(
                  {
                    'zh-CN': '它已经正式成为家里的一分子啦。稍后可以去图鉴看它的成长档案。',
                    'es-CL': 'Ya es parte oficial de la familia. Puedes ver su diario en el álbum.',
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': '门口暂时安静着，过一阵子也许会有新的小家伙顺着香味找来。',
                    'es-CL': 'La puerta está tranquila por ahora. Con calma aparecerá algún amigo nuevo.',
                  },
                  locale
                )}
          </div>
          {errorText && <div className="v221-visitor-error">{errorText}</div>}
          <button type="button" className="story-btn soft" onClick={onClose}>
            {pickText({ 'zh-CN': '回客厅看看', 'es-CL': 'Volver al living' }, locale)}
          </button>
        </div>
      </StorybookDrawer>
    );
  }

  const def = PETS[visitor.petId];
  const breedLabel = pickText(def.breedName, locale);
  const myInteraction = visitor.interactions[seat];
  const partnerInteraction = visitor.interactions[partner];
  const partnerSharesFootprints = snapshot.members[partner]?.shareFootprints !== false;
  const showPartnerVisited = partnerInteraction.count > 0 && partnerSharesFootprints;
  const attractedLabel = pickText(PLAYERS[visitor.attractedBy].shortLabel, locale);
  const partnerLabel = pickText(PLAYERS[partner].shortLabel, locale);

  const traceStory = (() => {
    switch (visitor.traceHintKind) {
      case 'basket_fur':
        return pickText(
          {
            'zh-CN': `清晨篮边落着几根软乎乎的小绒毛，${goldenName}凑过去轻嗅了好久。`,
            'es-CL': `Junto a la canasta quedaron unos pelitos suaves; ${goldenName} los olfateó con mucha curiosidad.`,
          },
          locale
        );
      case 'door_watch':
        return pickText(
          {
            'zh-CN': `${goldenName}今天总爱蹲在玄关望着门外，轻轻摇着尾巴。`,
            'es-CL': `${goldenName} pasó un buen rato mirando la puerta y moviendo la cola despacito.`,
          },
          locale
        );
      default:
        return pickText(
          {
            'zh-CN': `${goldenName}今天绕着门口那串小爪印闻了好久。`,
            'es-CL': `${goldenName} estuvo olfateando unas huellitas chiquitas frente a la puerta.`,
          },
          locale
        );
    }
  })();

  const handleInteract = async (kind: VisitorInteractionKind) => {
    setBusy(true);
    setErrorText(null);
    setFeedback(null);
    try {
      const res = await onInteract(visitor.petId, kind);
      if (!res.ok) {
        setErrorText(
          res.errorKey ? pickText(ERROR_COPY[res.errorKey], locale) : pickText(ERROR_COPY['error.visitorChanged'], locale)
        );
        return;
      }
      const line =
        kind === 'greet'
          ? pickText(
              { 'zh-CN': '你轻轻招了招手，它歪着头看了你一眼。', 'es-CL': 'Lo saludaste despacito y ladeó la cabeza.' },
              locale
            )
          : kind === 'gentle_pat'
            ? pickText(
                { 'zh-CN': '它没有躲开，悄悄蹭了蹭你的手背。', 'es-CL': 'No se escondió y se acercó a tu mano.' },
                locale
              )
            : pickText(
                { 'zh-CN': '你在门边放了一碗清水，它小口喝了几口。', 'es-CL': 'Le dejaste agüita fresca y tomó unos sorbos.' },
                locale
              );
      setFeedback(line);
    } finally {
      setBusy(false);
    }
  };

  const handleWelcome = async () => {
    const targetPetId = visitor.petId;
    setBusy(true);
    setErrorText(null);
    try {
      const res = await onWelcome(targetPetId);
      if (!res.ok) {
        setErrorText(
          res.errorKey ? pickText(ERROR_COPY[res.errorKey], locale) : pickText(ERROR_COPY['error.visitorNotReady'], locale)
        );
        return;
      }
      setWelcomedPetId(targetPetId);
    } finally {
      setBusy(false);
    }
  };

  // Stage 1: trace only (no exact countdowns!)
  if (visitor.stage === 'trace') {
    return (
      <StorybookDrawer
        title={pickText({ 'zh-CN': '玄关的新踪迹', 'es-CL': 'Una pista en la puerta' }, locale)}
        subtitle={pickText(
          { 'zh-CN': '好像有新朋友正在附近打量这个家', 'es-CL': 'Parece que un amigo nuevo anda cerca' },
          locale
        )}
        locale={locale}
        onClose={onClose}
      >
        <div className="v22-stage v221-visitor-stage">
          <div className="v221-visitor-portrait is-silhouette">
            <PetRig petId={visitor.petId} pose="idle" alt="" />
          </div>
          <div className="v221-trace-story">{traceStory}</div>
          <div className="v221-visitor-note">
            {pickText(
              {
                'zh-CN': '不用急，过一阵子它也许会鼓起勇气来门口坐一会儿。',
                'es-CL': 'Sin apuro; cuando tome confianza quizá pase a saludar.',
              },
              locale
            )}
          </div>
        </div>
        <button type="button" className="story-btn soft" onClick={onClose}>
          {pickText({ 'zh-CN': '稍后再说', 'es-CL': 'Más tarde' }, locale)}
        </button>
      </StorybookDrawer>
    );
  }

  const isReady = visitor.stage === 'ready_to_welcome';

  return (
    <StorybookDrawer
      title={
        isReady
          ? pickText(
              {
                'zh-CN': `${breedLabel} 愿意留下来啦`,
                'es-CL': `${breedLabel} quiere quedarse en casa`,
              },
              locale
            )
          : pickText(
              {
                'zh-CN': `门口来了一位小访客 · ${breedLabel}`,
                'es-CL': `Visita en la puerta · ${breedLabel}`,
              },
              locale
            )
      }
      subtitle={pickText(
        {
          'zh-CN': '免费互动就能慢慢熟络，不会消耗珍稀菜肴或常驻印章。',
          'es-CL': 'Puedes acompañarlo gratis, sin gastar platos especiales.',
        },
        locale
      )}
      locale={locale}
      onClose={onClose}
    >
      <div className="v22-stage v221-visitor-stage">
        <div className="v221-visitor-portrait">
          <PetRig petId={visitor.petId} pose={isReady ? 'happy' : 'idle'} alt={breedLabel} />
        </div>
        <div className="v221-visitor-status-pill">
          {isReady
            ? pickText({ 'zh-CN': '已经和你俩很亲近啦', 'es-CL': 'Ya se siente muy cómodo aquí' }, locale)
            : pickText({ 'zh-CN': '正探头张望这个温暖的家', 'es-CL': 'Asomándose despacito al hogar' }, locale)}
        </div>
        {myInteraction.count > 0 && (
          <div className="v221-visitor-note">
            {pickText(
              {
                'zh-CN': '你已经陪它待过一会儿啦。',
                'es-CL': 'Ya pasaste a acompañarlo un ratito.',
              },
              locale
            )}
          </div>
        )}
        {showPartnerVisited && (
          <div className="v221-partner-note">
            {pickText(
              {
                'zh-CN': `${partnerLabel} 也来陪过这只小家伙。`,
                'es-CL': `${partnerLabel} también pasó a acompañarlo.`,
              },
              locale
            )}
          </div>
        )}
      </div>

      {/* Honest naming ownership note */}
      <div className="story-card v221-naming-transparency">
        {pickText(
          {
            'zh-CN': `最初引它来的席位：${attractedLabel}（点「欢迎回家」不会改变起名权归属）。`,
            'es-CL': `Quien lo atrajo primero: ${attractedLabel} (darle la bienvenida no cambia quién elige su nombre).`,
          },
          locale
        )}
      </div>

      {/* 3 free interactions */}
      <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
          {pickText({ 'zh-CN': '轻声陪陪它（免费）', 'es-CL': 'Acompáñalo un rato (gratis)' }, locale)}
        </div>
        <div className="v221-visitor-actions">
          <button
            type="button"
            className="story-btn soft"
            disabled={busy}
            onClick={() => void handleInteract('greet')}
          >
            {pickText({ 'zh-CN': '打招呼', 'es-CL': 'Saludar' }, locale)}
          </button>
          <button
            type="button"
            className="story-btn soft"
            disabled={busy}
            onClick={() => void handleInteract('gentle_pat')}
          >
            {pickText({ 'zh-CN': '轻摸一下', 'es-CL': 'Acariciar' }, locale)}
          </button>
          <button
            type="button"
            className="story-btn soft"
            disabled={busy}
            onClick={() => void handleInteract('offer_water')}
          >
            {pickText({ 'zh-CN': '放一碗水', 'es-CL': 'Poner agüita' }, locale)}
          </button>
        </div>
        {feedback && <div className="v221-visitor-feedback">{feedback}</div>}
        {errorText && <div className="v221-visitor-error">{errorText}</div>}
      </div>

      {/* Explicit confirmation CTA ONLY when ready_to_welcome */}
      {isReady && (
        <button
          type="button"
          className="story-btn moss v221-welcome-cta"
          disabled={busy}
          data-visitor-welcome-btn="true"
          onClick={() => void handleWelcome()}
        >
          {pickText(
            {
              'zh-CN': '欢迎它成为我们的家人',
              'es-CL': 'Darle la bienvenida a la familia',
            },
            locale
          )}
        </button>
      )}

      <div className="v22-action-row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="story-btn soft" onClick={onClose}>
          {pickText({ 'zh-CN': '稍后再说', 'es-CL': 'Más tarde' }, locale)}
        </button>
      </div>
    </StorybookDrawer>
  );
};

import React, { useEffect, useMemo, useRef } from 'react';
import { PLAYERS } from '@/data/config';
import { RECIPES } from '@/data/recipes';
import {
  TUTORIAL_STEP_8_SUBSTEPS,
  resolveTutorialStep8Phase,
} from '@/game/v2/tutorial';
import { pickText, t, type MessageKey } from '@/i18n';
import type { Locale, PlayerId, RecipeId, RoomSnapshot } from '@/types/game';

interface TutorialCardProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  onFocusStep: (step: number) => void;
  onAdvance: (completedStep: number, nextStep: number, finish: boolean) => void;
  onSkip: () => void;
  onGrantKit: () => void;
  onFocusHerbs: () => void;
  pendingCookedRecipeId?: RecipeId | null;
}

const STEP_KEYS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function stepDone(step: number, snapshot: RoomSnapshot, seat: PlayerId): boolean {
  const tutorial = snapshot.tutorials[seat];
  if (tutorial?.completedSteps.includes(step)) return true;
  switch (step) {
    case 1: {
      const g01 = snapshot.pets.g01;
      return Boolean(g01?.customName) || (g01?.unlockedBy !== null && g01?.unlockedBy !== seat);
    }
    case 2:
      return false;
    case 3:
      return snapshot.baskets.some((basket) => basket.owner === seat && basket.claimedAt !== null);
    case 4:
      return (
        Boolean(snapshot.orders[seat]) ||
        snapshot.notes.some((note) => note.author === seat && note.type === 'fridge')
      );
    case 5:
      return (
        snapshot.events.some((event) => event.actor === seat && event.type === 'cook_meal') ||
        Object.values(snapshot.recipes).some((recipe) => recipe.unlockedBy === seat)
      );
    case 6:
      return (
        snapshot.events.some((event) => event.actor === seat && event.type === 'leave_meal') ||
        Object.values(snapshot.leftMeals).some((meal) => meal?.createdBy === seat)
      );
    case 7:
      return snapshot.events.some(
        (event) =>
          event.actor === seat &&
          (event.type === 'start_relay' || event.type === 'finish_relay')
      );
    case 8:
      return resolveTutorialStep8Phase(snapshot, seat) === 'done';
    default:
      return false;
  }
}

export const TutorialCard: React.FC<TutorialCardProps> = ({
  snapshot,
  seat,
  locale,
  onFocusStep,
  onAdvance,
  onSkip,
  onGrantKit,
  onFocusHerbs,
  pendingCookedRecipeId = null,
}) => {
  const tutorial = snapshot.tutorials[seat];
  const step = Math.min(8, tutorial.step + 1);
  const done = useMemo(() => stepDone(step, snapshot, seat), [step, snapshot, seat]);
  const step8Phase = useMemo(
    () => (step === 8 ? resolveTutorialStep8Phase(snapshot, seat) : null),
    [step, snapshot, seat]
  );
  const finished = tutorial.completed || tutorial.skipped;
  const pendingDish = pendingCookedRecipeId ? RECIPES[pendingCookedRecipeId] : null;
  const relayDish = pickText(RECIPES.d17.name, locale);
  const focusedStep1Ref = useRef(false);

  useEffect(() => {
    if (finished) return;
    if (step === 7 && snapshot.tutorialKitGrantedBy === null) {
      onGrantKit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, step, snapshot.tutorialKitGrantedBy]);

  useEffect(() => {
    if (finished) return;
    if (step !== 1) {
      focusedStep1Ref.current = false;
      return;
    }
    if (!done || focusedStep1Ref.current) return;
    focusedStep1Ref.current = true;
    onFocusStep(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, step, done]);

  if (finished) return null;

  const title = t(locale, `tutorial.step${step}.title` as MessageKey);
  const bodyKey =
    step === 6 && pendingDish
      ? 'tutorial.step6.bodyExisting'
      : (`tutorial.step${step}.body` as MessageKey);
  const body = t(locale, bodyKey, {
    dish: pendingDish
      ? pickText(pendingDish.name, locale)
      : step === 7
        ? relayDish
        : '',
  });
  const actionKey: MessageKey =
    step === 6 && pendingDish
      ? 'tutorial.step6.actionExisting'
      : step === 8 && step8Phase === 'inspect_good'
        ? 'tutorial.step8.action.inspect_good'
        : step === 8 && step8Phase === 'try_place'
          ? 'tutorial.step8.action.try_place'
          : step === 8 && step8Phase === 'send_warmth'
            ? 'tutorial.step8.action.send_warmth'
            : (`tutorial.step${step}.action` as MessageKey);
  const action = t(locale, actionKey);

  return (
    <aside className="tutorial-card" aria-label={t(locale, 'tutorial.title')}>
      <div className="tutorial-head">
        <div>
          <div className="tutorial-kicker">{t(locale, 'tutorial.title')}</div>
          <div className="tutorial-step-label">{t(locale, 'tutorial.stepOf', { step })}</div>
        </div>
        <button type="button" className="tutorial-mini-btn" onClick={onSkip}>
          {t(locale, 'tutorial.later')}
        </button>
      </div>
      <div className="tutorial-dots">
        {STEP_KEYS.map((n) => (
          <span key={n} className={`tutorial-dot ${n === step ? 'current' : ''} ${n < step ? 'done' : ''}`} />
        ))}
      </div>
      <h3 className="tutorial-title">{title}</h3>
      <p className="tutorial-body">{body}</p>
      {step === 7 && (
        <>
          <button
            type="button"
            className="story-btn moss tiny tutorial-herbs-btn"
            onClick={onFocusHerbs}
          >
            {t(locale, 'tutorial.herbsAction')}
          </button>
          {snapshot.tutorialKitGrantedBy && (
            <div className="tutorial-kit">
              {snapshot.tutorialKitGrantedBy === seat
                ? t(locale, 'tutorial.kitMine', { dish: relayDish })
                : t(locale, 'tutorial.kitPartner', {
                    actor: pickText(
                      PLAYERS[snapshot.tutorialKitGrantedBy].shortLabel,
                      locale
                    ),
                  })}
            </div>
          )}
        </>
      )}
      {step === 8 && (
        <div className="tutorial-kit">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 5 }}>
            {TUTORIAL_STEP_8_SUBSTEPS.map((sub) => {
              const order = ['open_pack', 'inspect_good', 'try_place', 'send_warmth', 'done'];
              const curIdx = step8Phase ? order.indexOf(step8Phase) : 0;
              const subIdx = order.indexOf(sub.phase);
              const subDone = curIdx > subIdx;
              const isCurrent = curIdx === subIdx;
              return (
                <div
                  key={sub.phase}
                  style={{
                    fontSize: 11,
                    fontWeight: isCurrent ? 800 : 600,
                    color: subDone ? '#42602F' : isCurrent ? '#4A3528' : '#927764',
                  }}
                >
                  {subDone ? '✓ ' : isCurrent ? '→ ' : '· '}
                  {pickText(sub.title, locale)}
                </div>
              );
            })}
          </div>
          <div>{t(locale, 'tutorial.rewardStillAvailable')}</div>
        </div>
      )}
      <div className="tutorial-actions">
        {done ? (
          <button
            type="button"
            className="story-btn primary"
            onClick={() => {
              if (step === 8) onAdvance(step, step, true);
              else onAdvance(step, step + 1, false);
            }}
          >
            {step === 8 ? t(locale, 'tutorial.finish') : t(locale, 'tutorial.next')}
          </button>
        ) : (
          <button
            type="button"
            className="story-btn primary"
            onClick={() => {
              onFocusStep(step);
              if (step === 2) {
                onAdvance(step, step + 1, false);
              }
            }}
          >
            {action}
          </button>
        )}
        {!done && step !== 2 && (
          <button
            type="button"
            className="story-btn soft"
            onClick={() => {
              if (step === 8) onAdvance(step, step, true);
              else onAdvance(step, step + 1, false);
            }}
          >
            {t(locale, 'tutorial.continueAnyway')}
          </button>
        )}
        <button type="button" className="story-btn soft" onClick={onSkip}>
          {t(locale, 'tutorial.skip')}
        </button>
      </div>
      <div className="tutorial-foot">{t(locale, 'tutorial.replayNote')}</div>
    </aside>
  );
};

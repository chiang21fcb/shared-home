import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import {
  CATCH_ASSET_IDS,
  CATCH_GAME_CONFIG,
  CATCH_ITEM_TYPES,
  CATCH_RULES_VERSION,
  CATCH_STAGE_HEIGHT,
  CATCH_STAGE_WIDTH,
  buildCatchRunSummary,
  cancelCatchGame,
  clearTargetX,
  clientPointToLogicalStage,
  createCatchGameState,
  generateRandomCatchSeed,
  getCatchDebugGeometry,
  getCountdownDisplayNumber,
  getItemHitboxRect,
  getItemSpriteRect,
  getRemainingPlaySeconds,
  getSockMouthRect,
  getSockSpriteRect,
  pauseCatchGame,
  resumeCatchGame,
  setMoveDirection,
  setTargetX,
  startCatchGame,
  stepCatchGame,
  type CatchGameMode,
  type CatchGamePhase,
  type CatchGameRunSummary,
  type CatchGameState,
  type CatchInputEvent,
  type CatchMoveDirection,
} from '@/game/v22/catchGameEngine';
import '@/styles/catchGame.css';

export type CatchLocale = 'zh-CN' | 'es-CL';

/** Completed run summary enriched with optional `inputEvents` alias matching replay verifier contract. */
export type CatchGameRunSummaryWithReplay = CatchGameRunSummary & {
  inputEvents: CatchInputEvent[];
};

export interface CatchGameChallengeInput {
  challengeId: string;
  seed: number;
  rulesVersion: string;
  targetScore: number;
  fromSeat?: 'cn' | 'cl';
  fromLabel?: string;
  alreadyResponded?: boolean;
}

export interface CatchGameLabels {
  title: string;
  subtitle: string;
  scoreLabel: string;
  comboLabel: string;
  timeLabel: string;
  pauseAria: string;
  resumeBtn: string;
  closeAria: string;
  freePlayBtn: string;
  acceptChallengeBtn: string;
  challengeRespondedBadge: string;
  personalBestLabel: string;
  partnerBestLabel: string;
  opponentTargetLabel: string;
  rulesNote: string;
  countdownHint: string;
  pausedTitle: string;
  pausedSubtitle: string;
  restartBtn: string;
  exitBtn: string;
  confirmExitTitle: string;
  confirmExitBody: string;
  confirmExitYes: string;
  confirmExitNo: string;
  resultTitleFree: string;
  resultTitleChallenge: string;
  finalScoreLabel: string;
  newBestBadge: string;
  maxComboLabel: string;
  catchesLabel: string;
  missesLabel: string;
  challengeWinText: string;
  challengeLoseText: string;
  challengeTieText: string;
  challengeCompareLine: string;
  replayBtn: string;
  sendChallengeBtn: string;
  sendChallengeSending: string;
  sendChallengeSent: string;
  sendChallengeFailed: string;
  closeBtn: string;
  controlHint: string;
  ariaStarted: string;
  ariaPaused: string;
  ariaResumed: string;
  ariaFinished: string;
  ariaComboBonus: string;
  modeFreeTag: string;
  modeChallengeTag: string;
}

const DEFAULT_LABELS: Record<CatchLocale, CatchGameLabels> = {
  'zh-CN': {
    title: '圣诞接礼物',
    subtitle: '45 秒接住飘来的礼物和星光，随时可暂停退出。',
    scoreLabel: '分数',
    comboLabel: '连击',
    timeLabel: '倒计时',
    pauseAria: '暂停游戏',
    resumeBtn: '继续游戏',
    closeAria: '退出小游戏',
    freePlayBtn: '自由玩一局',
    acceptChallengeBtn: '接受 TA 的挑战',
    challengeRespondedBadge: '已回应过此挑战，仍可自由重玩',
    personalBestLabel: '我的纪录',
    partnerBestLabel: 'TA 的纪录',
    opponentTargetLabel: 'TA 目标',
    rulesNote: '每连击 5 次额外 +10 分；漏接只断连击，不扣分、不损失物品。',
    countdownHint: '准备好！左右拖动或点按移动袜口',
    pausedTitle: '已暂停',
    pausedSubtitle: '时钟已冻结，点继续再回到这一局。',
    restartBtn: '重新开始',
    exitBtn: '退出这局',
    confirmExitTitle: '要退出这局吗？',
    confirmExitBody: '未完成的这一局不会计入纪录或发放奖励。',
    confirmExitYes: '确认退出',
    confirmExitNo: '留在游戏',
    resultTitleFree: '这一局完成啦',
    resultTitleChallenge: '挑战完成',
    finalScoreLabel: '本局得分',
    newBestBadge: '新纪录！',
    maxComboLabel: '最高连击',
    catchesLabel: '接到',
    missesLabel: '错过',
    challengeWinText: '超过 TA 啦！',
    challengeLoseText: '只差一点点，再来试试！',
    challengeTieText: '和 TA 刚好打平！默契满分',
    challengeCompareLine: 'TA {target} 分 · 你 {score} 分（{diff}）',
    replayBtn: '再玩一局',
    sendChallengeBtn: '留给 TA 挑战',
    sendChallengeSending: '正在发送…',
    sendChallengeSent: '已留给 TA 挑战',
    sendChallengeFailed: '发送失败，点此重试',
    closeBtn: '返回房间',
    controlHint: '拖动 / 点按 / ← → / A D',
    ariaStarted: '圣诞接礼物开始',
    ariaPaused: '游戏已暂停',
    ariaResumed: '游戏继续',
    ariaFinished: '游戏结束，最终得分 {score} 分',
    ariaComboBonus: '五连击奖励加十分',
    modeFreeTag: '自由局',
    modeChallengeTag: '挑战局',
  },
  'es-CL': {
    title: 'Atrapa los regalos',
    subtitle: '45 s para atrapar regalos y estrellas. Puedes pausar o salir cuando quieras.',
    scoreLabel: 'Pts',
    comboLabel: 'Racha',
    timeLabel: 'Tiempo',
    pauseAria: 'Pausar juego',
    resumeBtn: 'Continuar',
    closeAria: 'Cerrar minijuego',
    freePlayBtn: 'Jugar libre',
    acceptChallengeBtn: 'Aceptar desafío',
    challengeRespondedBadge: 'Desafío ya respondido; puedes volver a jugar',
    personalBestLabel: 'Mi récord',
    partnerBestLabel: 'Récord de tu pareja',
    opponentTargetLabel: 'Meta',
    rulesNote: 'Cada 5 seguidos da +10 extra. Fallar solo corta la racha, sin restar puntos.',
    countdownHint: '¡Listo! Arrastra o toca para mover la bota',
    pausedTitle: 'En pausa',
    pausedSubtitle: 'El reloj está detenido. Pulsa continuar para seguir.',
    restartBtn: 'Reiniciar',
    exitBtn: 'Salir',
    confirmExitTitle: '¿Salir de esta partida?',
    confirmExitBody: 'Si sales antes de terminar, esta partida no contará ni dará premios.',
    confirmExitYes: 'Salir',
    confirmExitNo: 'Seguir aquí',
    resultTitleFree: '¡Partida terminada!',
    resultTitleChallenge: 'Desafío completado',
    finalScoreLabel: 'Puntaje final',
    newBestBadge: '¡Nuevo récord!',
    maxComboLabel: 'Máx. racha',
    catchesLabel: 'Atrapados',
    missesLabel: 'Perdidos',
    challengeWinText: '¡Superaste la meta!',
    challengeLoseText: '¡Estuviste muy cerca!',
    challengeTieText: '¡Empate perfecto! Gran sintonía',
    challengeCompareLine: 'Meta {target} · Tú {score} ({diff})',
    replayBtn: 'Jugar otra vez',
    sendChallengeBtn: 'Dejar desafío',
    sendChallengeSending: 'Enviando…',
    sendChallengeSent: 'Desafío enviado',
    sendChallengeFailed: 'No se pudo enviar, reintentar',
    closeBtn: 'Volver',
    controlHint: 'Arrastra / Toca / ← → / A D',
    ariaStarted: 'Comienza Atrapa los regalos',
    ariaPaused: 'Juego en pausa',
    ariaResumed: 'Juego reanudado',
    ariaFinished: 'Partida terminada, {score} puntos',
    ariaComboBonus: 'Bono de racha más diez',
    modeFreeTag: 'Libre',
    modeChallengeTag: 'Desafío',
  },
};

export interface CatchGameModalProps {
  isOpen?: boolean;
  locale?: CatchLocale;
  playerSeat?: 'cn' | 'cl';
  personalBest?: number;
  partnerBest?: number | null;
  activeChallenge?: CatchGameChallengeInput | null;
  forcedSeed?: number;
  issuedRun?: { runId: string; seed: number; rulesVersion: string } | null;
  requireServerRun?: boolean;
  onRequestRun?: (
    mode: CatchGameMode,
    challengeId?: string | null
  ) =>
    | { runId: string; seed: number; rulesVersion: string }
    | null
    | Promise<{ runId: string; seed: number; rulesVersion: string } | null>;
  debugShowHitboxes?: boolean;
  reducedMotion?: boolean;
  vibrationEnabled?: boolean;
  autoStartMode?: CatchGameMode;
  onFinishRun?: (run: CatchGameRunSummaryWithReplay) => void;
  onSendChallenge?: (run: CatchGameRunSummaryWithReplay) => void | boolean | Promise<void | boolean>;
  onClose?: () => void;
  labels?: Partial<CatchGameLabels>;
  className?: string;
}

interface HudSnapshot {
  phase: CatchGamePhase;
  mode: CatchGameMode;
  score: number;
  combo: number;
  maxCombo: number;
  timeRemainingSec: number;
  countdownNum: number;
  catches: number;
  misses: number;
  seed: number;
  runId: string;
  rulesVersion: string;
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function toHudSnapshot(state: CatchGameState): HudSnapshot {
  return {
    phase: state.phase,
    mode: state.mode,
    score: state.score,
    combo: state.combo,
    maxCombo: state.maxCombo,
    timeRemainingSec: getRemainingPlaySeconds(state),
    countdownNum: getCountdownDisplayNumber(state),
    catches: state.catches,
    misses: state.misses,
    seed: state.seed,
    runId: state.runId,
    rulesVersion: state.rulesVersion,
  };
}

function formatDiff(diff: number): string {
  if (diff > 0) return `+${diff}`;
  return `${diff}`;
}

export const CatchGameModal: React.FC<CatchGameModalProps> = ({
  isOpen = true,
  locale = 'zh-CN',
  personalBest = 0,
  partnerBest = null,
  activeChallenge = null,
  forcedSeed,
  issuedRun = null,
  requireServerRun = false,
  onRequestRun,
  debugShowHitboxes = false,
  reducedMotion,
  vibrationEnabled = false,
  autoStartMode,
  onFinishRun,
  onSendChallenge,
  onClose,
  labels: labelOverrides,
  className,
}) => {
  const t = useMemo<CatchGameLabels>(
    () => ({ ...DEFAULT_LABELS[locale], ...labelOverrides }),
    [locale, labelOverrides]
  );

  const effectiveReducedMotion = reducedMotion ?? getPrefersReducedMotion();

  const modalRef = useRef<HTMLDivElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CatchGameState>(
    createCatchGameState({
      mode: 'free',
      seed: forcedSeed ?? 20261225,
      rulesVersion: CATCH_RULES_VERSION,
      startImmediately: false,
    })
  );
  const imagesRef = useRef<Partial<Record<V22AssetId, HTMLImageElement>>>({});
  const activePointerIdRef = useRef<number | null>(null);
  const heldKeysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const finishedReportedRef = useRef<Set<string>>(new Set());
  const sentChallengeRef = useRef<Set<string>>(new Set());
  const lastHudSyncMsRef = useRef<number>(0);

  const [hud, setHud] = useState<HudSnapshot>(() => toHudSnapshot(engineRef.current));
  const [summary, setSummary] = useState<CatchGameRunSummaryWithReplay | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [challengeStatus, setChallengeStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [liveMsg, setLiveMsg] = useState('');
  const [prevBestBeforeRun, setPrevBestBeforeRun] = useState(personalBest);

  const vibrate = useCallback(
    (pattern: number | number[]) => {
      if (!vibrationEnabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
        return;
      }
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore vibration permission rejections.
      }
    },
    [vibrationEnabled]
  );

  const syncDomDataHooks = useCallback((state: CatchGameState) => {
    const modalEl = modalRef.current;
    if (modalEl) {
      modalEl.dataset.catchMode = state.mode;
      modalEl.dataset.catchState = state.phase;
      modalEl.dataset.catchScore = String(state.score);
      modalEl.dataset.catchCombo = String(state.combo);
      modalEl.dataset.catchMaxCombo = String(state.maxCombo);
      modalEl.dataset.catchTime = getRemainingPlaySeconds(state).toFixed(1);
      modalEl.dataset.catchSeed = String(state.seed);
      modalEl.dataset.catchRulesVersion = state.rulesVersion;
      modalEl.dataset.catchRunId = state.runId;
      modalEl.dataset.catchCatches = String(state.catches);
      modalEl.dataset.catchMisses = String(state.misses);
    }

    const stageEl = stageWrapRef.current;
    if (stageEl) {
      const mouth = getSockMouthRect(state.sockX, state.config);
      stageEl.dataset.logicalWidth = String(CATCH_STAGE_WIDTH);
      stageEl.dataset.logicalHeight = String(CATCH_STAGE_HEIGHT);
      stageEl.dataset.catchSockX = state.sockX.toFixed(1);
      stageEl.dataset.catchSockMouthLeft = mouth.x.toFixed(1);
      stageEl.dataset.catchSockMouthRight = (mouth.x + mouth.w).toFixed(1);
      stageEl.dataset.catchSockMouthTop = mouth.y.toFixed(1);
      stageEl.dataset.catchSockMouthBottom = (mouth.y + mouth.h).toFixed(1);
      const activeItems = state.items.filter((it) => !it.caught && !it.missed);
      stageEl.dataset.catchItemCount = String(activeItems.length);
      stageEl.dataset.catchItemsJson = JSON.stringify(
        activeItems.map((it) => {
          const hb = getItemHitboxRect(it);
          return {
            id: it.id,
            type: it.type,
            x: Math.round(it.x * 10) / 10,
            y: Math.round(it.y * 10) / 10,
            hbX: Math.round(hb.x * 10) / 10,
            hbY: Math.round(hb.y * 10) / 10,
            hbW: Math.round(hb.w * 10) / 10,
            hbH: Math.round(hb.h * 10) / 10,
            speed: it.speed,
          };
        })
      );
    }
  }, []);

  const drawFrame = useCallback(
    (state: CatchGameState) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const scaleX = canvas.width / CATCH_STAGE_WIDTH;
      const scaleY = canvas.height / CATCH_STAGE_HEIGHT;
      if (scaleX <= 0 || scaleY <= 0) return;

      ctx.save();
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

      // 1. Backdrop (catch_backdrop.webp)
      const bgImg = imagesRef.current.catch_backdrop;
      if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        ctx.drawImage(bgImg, 0, 0, CATCH_STAGE_WIDTH, CATCH_STAGE_HEIGHT);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 0, CATCH_STAGE_HEIGHT);
        grad.addColorStop(0, '#8cb8e6');
        grad.addColorStop(0.72, '#d5c7df');
        grad.addColorStop(1, '#a9c79b');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, CATCH_STAGE_WIDTH, CATCH_STAGE_HEIGHT);
      }

      // 2. Subtle ambient snow specks (skipped when reduced motion is enabled)
      if (!effectiveReducedMotion) {
        const tSec = state.playTicks / state.config.tickHz;
        ctx.fillStyle = 'rgba(255, 252, 245, 0.55)';
        for (let i = 0; i < 14; i++) {
          const sx = ((i * 73 + 29 + Math.sin(tSec * 0.6 + i) * 10) % CATCH_STAGE_WIDTH + CATCH_STAGE_WIDTH) % CATCH_STAGE_WIDTH;
          const sy = ((i * 97 + tSec * (14 + (i % 4) * 5)) % (CATCH_STAGE_HEIGHT - 60));
          const sr = i % 3 === 0 ? 2.1 : 1.4;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. Falling items
      for (const item of state.items) {
        const sr = getItemSpriteRect(item);
        const img = imagesRef.current[item.assetId];
        ctx.save();
        if (item.missed) {
          ctx.globalAlpha = 0.55;
        }
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, sr.x, sr.y, sr.w, sr.h);
        } else {
          ctx.fillStyle = item.type === 'star' ? '#f6c85f' : '#f49a7a';
          ctx.beginPath();
          ctx.arc(item.x, item.y, sr.w * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Ground shadow under the sock
      const sockSprite = getSockSpriteRect(state.sockX, state.config);
      const sockMouth = getSockMouthRect(state.sockX, state.config);
      ctx.save();
      ctx.fillStyle = 'rgba(34, 48, 66, 0.2)';
      ctx.beginPath();
      ctx.ellipse(
        sockSprite.x + sockSprite.w * 0.5,
        sockSprite.y + sockSprite.h * 0.89,
        sockSprite.w * 0.31,
        7.5,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      // 5. Player sock sprite
      const sockImg = imagesRef.current.catch_sock;
      ctx.save();
      const pivotX = sockMouth.x + sockMouth.w / 2;
      const pivotY = sockMouth.y + sockMouth.h / 2;
      ctx.translate(pivotX, pivotY);
      if (!effectiveReducedMotion) {
        const tiltRad = state.sockTilt * 0.085;
        const bounce = state.sockBounce > 0 ? Math.sin(state.sockBounce * Math.PI) * 0.085 : 0;
        ctx.rotate(tiltRad);
        ctx.scale(1 + bounce * 0.9, 1 - bounce * 0.7);
      }
      if (sockImg && sockImg.complete && sockImg.naturalWidth > 0) {
        ctx.drawImage(
          sockImg,
          sockSprite.x - pivotX,
          sockSprite.y - pivotY,
          sockSprite.w,
          sockSprite.h
        );
      } else {
        ctx.fillStyle = '#c84b44';
        ctx.fillRect(
          sockSprite.x - pivotX + 12,
          sockSprite.y - pivotY + 12,
          sockSprite.w - 24,
          sockSprite.h - 20
        );
      }
      ctx.restore();

      // 6. Catch burst particles
      if (!effectiveReducedMotion) {
        for (const pt of state.particles) {
          const alpha = Math.max(0, 1 - pt.ageSec / pt.durationSec);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 7. Score popups with buttercream pill backdrop (readable over light top sky!)
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const pop of state.popups) {
        const alpha = Math.max(0, 1 - Math.pow(pop.ageSec / pop.durationSec, 1.8));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = pop.isBonus
          ? '900 13.5px system-ui, -apple-system, sans-serif'
          : '800 13px system-ui, -apple-system, sans-serif';
        const metrics = ctx.measureText(pop.text);
        const padX = 7;
        const boxW = Math.max(34, metrics.width + padX * 2);
        const boxH = 21;
        const bx = Math.max(boxW / 2 + 4, Math.min(CATCH_STAGE_WIDTH - boxW / 2 - 4, pop.x));
        const by = Math.max(18, pop.y);

        ctx.fillStyle = pop.isBonus ? '#ffe38d' : pop.isStar ? '#fff5c8' : 'rgba(255, 249, 236, 0.94)';
        ctx.strokeStyle = pop.isBonus ? '#b87616' : '#598c80';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(bx - boxW / 2, by - boxH / 2, boxW, boxH, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = pop.isBonus ? '#573304' : '#3a2c20';
        ctx.fillText(pop.text, bx, by + 0.5);
        ctx.restore();
      }

      // 8. DEV hitbox debug overlay
      if (debugShowHitboxes) {
        const dbg = getCatchDebugGeometry(state);
        ctx.save();
        ctx.lineWidth = 1;

        // Spawn rails
        ctx.strokeStyle = 'rgba(255, 248, 235, 0.65)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(dbg.spawnBounds.minX, 0);
        ctx.lineTo(dbg.spawnBounds.minX, CATCH_STAGE_HEIGHT);
        ctx.moveTo(dbg.spawnBounds.maxX, 0);
        ctx.lineTo(dbg.spawnBounds.maxX, CATCH_STAGE_HEIGHT);
        ctx.stroke();

        // Sock full transparent sprite rect (cyan dashed)
        ctx.strokeStyle = '#38bdf8';
        ctx.strokeRect(
          dbg.sockSpriteRect.x,
          dbg.sockSpriteRect.y,
          dbg.sockSpriteRect.w,
          dbg.sockSpriteRect.h
        );
        // Sock catch mouth rect (lime solid)
        ctx.setLineDash([]);
        ctx.strokeStyle = '#22c55e';
        ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
        ctx.fillRect(
          dbg.sockMouthRect.x,
          dbg.sockMouthRect.y,
          dbg.sockMouthRect.w,
          dbg.sockMouthRect.h
        );
        ctx.strokeRect(
          dbg.sockMouthRect.x,
          dbg.sockMouthRect.y,
          dbg.sockMouthRect.w,
          dbg.sockMouthRect.h
        );

        // Items
        for (const it of dbg.items) {
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = '#f59e0b';
          ctx.strokeRect(it.spriteRect.x, it.spriteRect.y, it.spriteRect.w, it.spriteRect.h);
          ctx.setLineDash([]);
          ctx.strokeStyle = it.missed ? '#94a3b8' : '#ef4444';
          ctx.fillStyle = it.missed ? 'rgba(148, 163, 184, 0.15)' : 'rgba(239, 68, 68, 0.18)';
          ctx.fillRect(it.hitboxRect.x, it.hitboxRect.y, it.hitboxRect.w, it.hitboxRect.h);
          ctx.strokeRect(it.hitboxRect.x, it.hitboxRect.y, it.hitboxRect.w, it.hitboxRect.h);
        }
        ctx.restore();
      }

      ctx.restore();
    },
    [debugShowHitboxes, effectiveReducedMotion]
  );

  // Preload ONLY the 8 catch_* WebPs
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    for (const id of CATCH_ASSET_IDS) {
      if (imagesRef.current[id]) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!active) return;
        drawFrame(engineRef.current);
      };
      img.src = getV22AssetUrl(id);
      imagesRef.current[id] = img;
    }
    return () => {
      active = false;
    };
  }, [drawFrame, isOpen]);

  // Keep canvas resolution synced with viewport (DPR capped at 2)
  useEffect(() => {
    if (!isOpen) return;
    const resize = () => {
      const stageEl = stageWrapRef.current;
      const canvas = canvasRef.current;
      if (!stageEl || !canvas) return;
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      drawFrame(engineRef.current);
      syncDomDataHooks(engineRef.current);
    };

    resize();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageWrapRef.current) {
      ro = new ResizeObserver(resize);
      ro.observe(stageWrapRef.current);
    }
    window.addEventListener('resize', resize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [drawFrame, isOpen, syncDomDataHooks]);

  const applyHeldKeys = useCallback(() => {
    const { left, right } = heldKeysRef.current;
    let dir: CatchMoveDirection = 0;
    if (left && !right) dir = -1;
    else if (right && !left) dir = 1;
    setMoveDirection(engineRef.current, dir);
  }, []);

  const clearAllInputs = useCallback(() => {
    heldKeysRef.current = { left: false, right: false };
    activePointerIdRef.current = null;
    setMoveDirection(engineRef.current, 0);
    clearTargetX(engineRef.current);
  }, []);

  const applyStartRun = useCallback(
    (
      mode: CatchGameMode,
      effectiveIssued: { runId: string; seed: number; rulesVersion: string } | null
    ) => {
      const isChallenge = mode === 'challenge' && activeChallenge !== null;
      const seed = effectiveIssued
        ? effectiveIssued.seed
        : isChallenge
          ? activeChallenge.seed
          : forcedSeed !== undefined
            ? forcedSeed
            : generateRandomCatchSeed();
      const rulesVersion = effectiveIssued
        ? effectiveIssued.rulesVersion
        : isChallenge
          ? activeChallenge.rulesVersion
          : CATCH_RULES_VERSION;
      const nextState = createCatchGameState({
        mode: isChallenge ? 'challenge' : 'free',
        runId: effectiveIssued?.runId,
        seed,
        rulesVersion,
        challengeId: isChallenge ? activeChallenge.challengeId : null,
        targetScore: isChallenge ? activeChallenge.targetScore : null,
        startImmediately: false,
      });
      startCatchGame(nextState, false);
      engineRef.current = nextState;
      setSummary(null);
      setShowExitConfirm(false);
      setChallengeStatus('idle');
      setPrevBestBeforeRun(personalBest);
      clearAllInputs();
      setHud(toHudSnapshot(nextState));
      syncDomDataHooks(nextState);
      drawFrame(nextState);
      setLiveMsg(t.ariaStarted);
      modalRef.current?.focus({ preventScroll: true });
    },
    [activeChallenge, clearAllInputs, drawFrame, forcedSeed, personalBest, syncDomDataHooks, t.ariaStarted]
  );

  const startRun = useCallback(
    (mode: CatchGameMode) => {
      const isChallenge = mode === 'challenge' && activeChallenge !== null;
      if (!onRequestRun) {
        if (requireServerRun && !issuedRun) {
          return;
        }
        applyStartRun(mode, issuedRun);
        return;
      }
      Promise.resolve(
        onRequestRun(isChallenge ? 'challenge' : 'free', isChallenge ? activeChallenge.challengeId : null)
      )
        .then((requested) => {
          const effective = requested ?? issuedRun;
          if (requireServerRun && !effective) {
            return;
          }
          applyStartRun(mode, effective);
        })
        .catch(() => {
          if (requireServerRun && !issuedRun) {
            return;
          }
          applyStartRun(mode, issuedRun);
        });
    },
    [activeChallenge, applyStartRun, issuedRun, onRequestRun, requireServerRun]
  );

  // Optional auto-start prop (for direct cartridge launch or E2E)
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (isOpen && autoStartMode && !autoStartedRef.current) {
      autoStartedRef.current = true;
      startRun(autoStartMode);
    }
    if (!isOpen) {
      autoStartedRef.current = false;
    }
  }, [autoStartMode, isOpen, startRun]);

  const handlePause = useCallback(() => {
    const state = engineRef.current;
    if (pauseCatchGame(state)) {
      clearAllInputs();
      setHud(toHudSnapshot(state));
      syncDomDataHooks(state);
      drawFrame(state);
      setLiveMsg(t.ariaPaused);
    }
  }, [clearAllInputs, drawFrame, syncDomDataHooks, t.ariaPaused]);

  const handleResume = useCallback(() => {
    const state = engineRef.current;
    if (resumeCatchGame(state)) {
      setShowExitConfirm(false);
      lastHudSyncMsRef.current = 0;
      setHud(toHudSnapshot(state));
      syncDomDataHooks(state);
      drawFrame(state);
      setLiveMsg(t.ariaResumed);
      modalRef.current?.focus({ preventScroll: true });
    }
  }, [drawFrame, syncDomDataHooks, t.ariaResumed]);

  const handleRequestClose = useCallback(() => {
    const state = engineRef.current;
    if (state.phase === 'idle' || state.phase === 'finished' || state.phase === 'cancelled') {
      clearAllInputs();
      onClose?.();
      return;
    }
    if (state.phase === 'countdown' || state.phase === 'playing') {
      pauseCatchGame(state);
      clearAllInputs();
      setHud(toHudSnapshot(state));
      syncDomDataHooks(state);
      drawFrame(state);
      setLiveMsg(t.ariaPaused);
    }
    setShowExitConfirm(true);
  }, [clearAllInputs, drawFrame, onClose, syncDomDataHooks, t.ariaPaused]);

  const handleConfirmExit = useCallback(() => {
    const state = engineRef.current;
    // Leaving mid-run NEVER calls onFinishRun.
    cancelCatchGame(state);
    clearAllInputs();
    setShowExitConfirm(false);
    syncDomDataHooks(state);
    onClose?.();
  }, [clearAllInputs, onClose, syncDomDataHooks]);

  const handleSendChallenge = useCallback(async () => {
    if (!summary || !onSendChallenge) return;
    if (challengeStatus === 'sending' || challengeStatus === 'sent') return;
    if (sentChallengeRef.current.has(summary.runId)) {
      setChallengeStatus('sent');
      return;
    }
    setChallengeStatus('sending');
    try {
      const result = await onSendChallenge(summary);
      if (result === false) {
        setChallengeStatus('error');
        return;
      }
      sentChallengeRef.current.add(summary.runId);
      setChallengeStatus('sent');
    } catch {
      setChallengeStatus('error');
    }
  }, [challengeStatus, onSendChallenge, summary]);

  // Auto-pause on window blur or document hidden; NEVER auto-resume.
  useEffect(() => {
    if (!isOpen) return;
    const onBlurOrHidden = () => {
      const state = engineRef.current;
      if (state.phase === 'countdown' || state.phase === 'playing') {
        pauseCatchGame(state);
        clearAllInputs();
        setHud(toHudSnapshot(state));
        syncDomDataHooks(state);
        drawFrame(state);
        setLiveMsg(t.ariaPaused);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) onBlurOrHidden();
    };
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [clearAllInputs, drawFrame, isOpen, syncDomDataHooks, t.ariaPaused]);

  // Keyboard controls (ArrowLeft / ArrowRight / A / D / Escape)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showExitConfirm) {
          setShowExitConfirm(false);
        } else {
          handleRequestClose();
        }
        return;
      }
      const state = engineRef.current;
      if (state.phase !== 'countdown' && state.phase !== 'playing') return;

      if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
        e.preventDefault();
        e.stopPropagation();
        heldKeysRef.current.left = true;
        applyHeldKeys();
      } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
        e.preventDefault();
        e.stopPropagation();
        heldKeysRef.current.right = true;
        applyHeldKeys();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key;
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
        heldKeysRef.current.left = false;
        applyHeldKeys();
      } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
        heldKeysRef.current.right = false;
        applyHeldKeys();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [applyHeldKeys, handleRequestClose, isOpen, showExitConfirm]);

  // Decoupled requestAnimationFrame loop feeding fixed-timestep engine
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      const dtSec = Math.max(0, (ts - lastTs) / 1000);
      lastTs = ts;
      const state = engineRef.current;

      if (state.phase === 'countdown' || state.phase === 'playing') {
        const events = stepCatchGame(state, dtSec);
        if (events.caughtItems.length > 0) {
          vibrate(events.comboBonuses > 0 ? [18, 24, 24] : 12);
          if (events.comboBonuses > 0) {
            setLiveMsg(t.ariaComboBonus);
          }
        }
        if (events.startedPlaying) {
          setLiveMsg(t.ariaStarted);
        }
        if (events.finished) {
          const baseSummary = buildCatchRunSummary(state);
          if (baseSummary) {
            const finalSummary: CatchGameRunSummaryWithReplay = {
              ...baseSummary,
              inputEvents: baseSummary.inputLog.map((e) => ({ ...e })),
            };
            setSummary(finalSummary);
            setLiveMsg(t.ariaFinished.replace('{score}', String(finalSummary.score)));
            if (!finishedReportedRef.current.has(finalSummary.runId)) {
              finishedReportedRef.current.add(finalSummary.runId);
              onFinishRun?.(finalSummary);
            }
          }
          setHud(toHudSnapshot(state));
        } else if (
          events.caughtItems.length > 0 ||
          events.missedItems.length > 0 ||
          events.countdownTickChanged !== null ||
          events.phaseChanged !== null ||
          ts - lastHudSyncMsRef.current >= 90
        ) {
          lastHudSyncMsRef.current = ts;
          setHud(toHudSnapshot(state));
        }
        drawFrame(state);
        syncDomDataHooks(state);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    drawFrame(engineRef.current);
    syncDomDataHooks(engineRef.current);
    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [drawFrame, isOpen, onFinishRun, syncDomDataHooks, t.ariaComboBonus, t.ariaFinished, t.ariaStarted, vibrate]);

  // Pointer controls strictly scoped to playfield canvas
  const mapEventToStageX = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return clientPointToLogicalStage(e.clientX, e.clientY, rect).x;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.stopPropagation();
      const state = engineRef.current;
      if (state.phase !== 'countdown' && state.phase !== 'playing') return;
      if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
        return;
      }
      e.preventDefault();
      activePointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic tests.
      }
      const x = mapEventToStageX(e);
      if (x !== null) {
        setTargetX(state, x);
      }
    },
    [mapEventToStageX]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.stopPropagation();
      const state = engineRef.current;
      if (state.phase !== 'countdown' && state.phase !== 'playing') return;

      const isCaptured = activePointerIdRef.current === e.pointerId;
      const isMouseHover = e.pointerType === 'mouse' && activePointerIdRef.current === null;
      if (!isCaptured && !isMouseHover) return;

      if (isCaptured) e.preventDefault();
      const x = mapEventToStageX(e);
      if (x !== null) {
        setTargetX(state, x);
      }
    },
    [mapEventToStageX]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (activePointerIdRef.current === e.pointerId) {
      activePointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Safe cleanup.
      }
    }
    // Keep targetX so quick tap-to-move glides cleanly to the tapped location.
  }, []);

  const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (activePointerIdRef.current === e.pointerId) {
      activePointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Safe cleanup.
      }
      clearTargetX(engineRef.current);
    }
  }, []);

  if (!isOpen) return null;

  const isBonusCombo = hud.combo > 0 && hud.combo % CATCH_GAME_CONFIG.comboBonusInterval === 0;
  const isTimeUrgent = hud.phase === 'playing' && hud.timeRemainingSec <= 10;
  const isNewBest = summary !== null && summary.score > prevBestBeforeRun;
  const canPause = hud.phase === 'countdown' || hud.phase === 'playing';
  const showChallengePanel =
    summary !== null && summary.mode === 'challenge' && typeof summary.targetScore === 'number';
  const diff = summary?.scoreDiff ?? 0;

  return (
    <div
      ref={modalRef}
      className={`catch-overlay${effectiveReducedMotion ? ' is-reduced-motion' : ''}${className ? ` ${className}` : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      tabIndex={-1}
      data-catch-modal="true"
      data-catch-mode={hud.mode}
      data-catch-state={hud.phase}
      data-catch-score={hud.score}
      data-catch-combo={hud.combo}
      data-catch-max-combo={hud.maxCombo}
      data-catch-time={hud.timeRemainingSec.toFixed(1)}
      data-catch-seed={hud.seed}
      data-catch-rules-version={hud.rulesVersion}
      data-catch-run-id={hud.runId}
      data-catch-catches={hud.catches}
      data-catch-misses={hud.misses}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="catch-sr-only" aria-live="polite" aria-atomic="true">
        {liveMsg}
      </div>

      <div className="catch-handheld-shell">
        {/* Top bar OUTSIDE canvas for rock-solid contrast & accessibility */}
        <header className="catch-shell-header">
          <div className="catch-hud-stats">
            <div className="catch-hud-pill catch-hud-pill--score">
              <span className="catch-hud-label">{t.scoreLabel}</span>
              <span className="catch-hud-value">{hud.score}</span>
            </div>
            <div className={`catch-hud-pill catch-hud-pill--combo${isBonusCombo ? ' is-bonus' : ''}`}>
              <span className="catch-hud-label">{t.comboLabel}</span>
              <span className="catch-hud-value">×{hud.combo}</span>
            </div>
            <div
              className={`catch-hud-pill catch-hud-pill--time${isTimeUrgent ? ' is-urgent' : ''}`}
              aria-label={`${t.timeLabel} ${Math.ceil(hud.timeRemainingSec)}s`}
            >
              <span className="catch-hud-value">{hud.timeRemainingSec.toFixed(1)}s</span>
            </div>
          </div>

          <div className="catch-hud-actions">
            {canPause && (
              <button
                type="button"
                className="catch-icon-btn"
                aria-label={t.pauseAria}
                data-catch-action="pause"
                onClick={handlePause}
              >
                ⏸
              </button>
            )}
            <button
              type="button"
              className="catch-icon-btn catch-icon-btn--close"
              aria-label={t.closeAria}
              data-catch-action="close"
              onClick={handleRequestClose}
            >
              ×
            </button>
          </div>
        </header>

        {hud.mode === 'challenge' && activeChallenge && (
          <div className="catch-challenge-strip" data-catch-challenge-strip="true">
            <span className="catch-challenge-chip">
              {t.modeChallengeTag}
            </span>
            <span className="catch-challenge-chip">
              {t.opponentTargetLabel}: {activeChallenge.targetScore}
            </span>
          </div>
        )}

        {/* Generous 2:3 playfield screen bezel */}
        <div className="catch-screen-bezel">
          <div
            ref={stageWrapRef}
            className="catch-stage-wrap"
            data-catch-stage="true"
            data-logical-width={CATCH_STAGE_WIDTH}
            data-logical-height={CATCH_STAGE_HEIGHT}
          >
            <canvas
              ref={canvasRef}
              className="catch-canvas"
              data-catch-canvas="true"
              aria-label={t.title}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse' && activePointerIdRef.current === null) {
                  clearTargetX(engineRef.current);
                }
              }}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            />

            {/* 3-2-1 Countdown overlay */}
            {hud.phase === 'countdown' && hud.countdownNum > 0 && (
              <div className="catch-countdown-layer" data-catch-countdown={hud.countdownNum}>
                <div key={hud.countdownNum} className="catch-countdown-num">
                  {hud.countdownNum}
                </div>
                <div className="catch-countdown-label">{t.countdownHint}</div>
              </div>
            )}

            {/* Idle / Title & Rules */}
            {hud.phase === 'idle' && (
              <div className="catch-panel-backdrop" data-catch-panel="idle">
                <div className="catch-panel-card">
                  <div className="catch-title-row">
                    <img
                      className="catch-cartridge-thumb"
                      src={getV22AssetUrl('catch_cartridge')}
                      alt=""
                      draggable={false}
                    />
                    <div>
                      <h2 className="catch-panel-title">{t.title}</h2>
                      <p className="catch-panel-subtitle">{t.subtitle}</p>
                    </div>
                  </div>

                  <div className="catch-records-row">
                    <div className="catch-record-box">
                      <span className="catch-record-label">{t.personalBestLabel}</span>
                      <span className="catch-record-val">{personalBest}</span>
                    </div>
                    <div className="catch-record-box catch-record-box--partner">
                      <span className="catch-record-label">{t.partnerBestLabel}</span>
                      <span className="catch-record-val">
                        {partnerBest !== null && partnerBest !== undefined ? partnerBest : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="catch-legend-grid" aria-label={t.rulesNote}>
                    {CATCH_ITEM_TYPES.map((itemType) => {
                      const spec = CATCH_GAME_CONFIG.items[itemType];
                      return (
                        <div className="catch-legend-item" key={itemType}>
                          <img src={getV22AssetUrl(spec.assetId)} alt="" draggable={false} />
                          <span className="catch-legend-pts">+{spec.points}</span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="catch-rules-note">{t.rulesNote}</p>

                  {activeChallenge?.alreadyResponded && (
                    <p className="catch-rules-note" style={{ color: '#3b6f63', fontWeight: 700 }}>
                      {t.challengeRespondedBadge}
                    </p>
                  )}

                  <div className="catch-btn-stack">
                    {activeChallenge && !activeChallenge.alreadyResponded && (
                      <button
                        type="button"
                        className="catch-btn catch-btn--challenge"
                        data-catch-action="start-challenge"
                        onClick={() => startRun('challenge')}
                      >
                        {t.acceptChallengeBtn} ({activeChallenge.targetScore})
                      </button>
                    )}
                    <button
                      type="button"
                      className="catch-btn catch-btn--primary"
                      data-catch-action="start-free"
                      onClick={() => startRun('free')}
                    >
                      {t.freePlayBtn}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Paused Overlay (explicit click required to resume) */}
            {hud.phase === 'paused' && !showExitConfirm && (
              <div className="catch-panel-backdrop" data-catch-panel="paused">
                <div className="catch-panel-card">
                  <h2 className="catch-panel-title" style={{ textAlign: 'center' }}>
                    {t.pausedTitle}
                  </h2>
                  <p className="catch-panel-subtitle" style={{ textAlign: 'center' }}>
                    {t.pausedSubtitle}
                  </p>
                  <div className="catch-btn-stack">
                    <button
                      type="button"
                      className="catch-btn catch-btn--primary"
                      data-catch-action="resume"
                      onClick={handleResume}
                    >
                      {t.resumeBtn}
                    </button>
                    <button
                      type="button"
                      className="catch-btn catch-btn--secondary"
                      data-catch-action="restart"
                      onClick={() => startRun(hud.mode)}
                    >
                      {t.restartBtn}
                    </button>
                    <button
                      type="button"
                      className="catch-btn catch-btn--danger"
                      data-catch-action="request-exit"
                      onClick={() => setShowExitConfirm(true)}
                    >
                      {t.exitBtn}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Exit Confirmation Overlay */}
            {showExitConfirm && (
              <div className="catch-panel-backdrop" data-catch-panel="confirm-exit">
                <div className="catch-panel-card">
                  <h2 className="catch-panel-title" style={{ textAlign: 'center' }}>
                    {t.confirmExitTitle}
                  </h2>
                  <p className="catch-panel-subtitle" style={{ textAlign: 'center' }}>
                    {t.confirmExitBody}
                  </p>
                  <div className="catch-btn-stack">
                    <button
                      type="button"
                      className="catch-btn catch-btn--danger"
                      data-catch-action="confirm-exit"
                      onClick={handleConfirmExit}
                    >
                      {t.confirmExitYes}
                    </button>
                    <button
                      type="button"
                      className="catch-btn catch-btn--secondary"
                      data-catch-action="cancel-exit"
                      onClick={() => setShowExitConfirm(false)}
                    >
                      {t.confirmExitNo}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Result Summary Screen */}
            {hud.phase === 'finished' && summary && !showExitConfirm && (
              <div className="catch-panel-backdrop" data-catch-panel="result">
                <div className="catch-panel-card">
                  <div className="catch-title-row">
                    <img
                      className="catch-cartridge-thumb"
                      src={getV22AssetUrl('catch_cartridge')}
                      alt=""
                      draggable={false}
                      style={{ width: 42, height: 42 }}
                    />
                    <div>
                      <h2 className="catch-panel-title">
                        {summary.mode === 'challenge' ? t.resultTitleChallenge : t.resultTitleFree}
                      </h2>
                      <p className="catch-panel-subtitle">
                        {summary.mode === 'challenge' ? t.modeChallengeTag : t.modeFreeTag}
                      </p>
                    </div>
                  </div>

                  <div className="catch-result-hero">
                    <span className="catch-result-score-label">{t.finalScoreLabel}</span>
                    <span className="catch-result-score" data-catch-result-score={summary.score}>
                      {summary.score}
                    </span>
                    {isNewBest && <span className="catch-new-best-badge">{t.newBestBadge}</span>}
                  </div>

                  {showChallengePanel && (
                    <div
                      className={`catch-compare-box${diff > 0 ? ' is-win' : diff === 0 ? ' is-tie' : ''}`}
                      data-catch-challenge-diff={diff}
                    >
                      <span>
                        {diff > 0
                          ? t.challengeWinText
                          : diff === 0
                            ? t.challengeTieText
                            : t.challengeLoseText}
                      </span>
                      <span>
                        {t.challengeCompareLine
                          .replace('{target}', String(summary.targetScore))
                          .replace('{score}', String(summary.score))
                          .replace('{diff}', formatDiff(diff))}
                      </span>
                    </div>
                  )}

                  <div className="catch-stats-grid">
                    <div className="catch-stat-tile">
                      <span className="catch-stat-k">{t.maxComboLabel}</span>
                      <span className="catch-stat-v">{summary.maxCombo}</span>
                    </div>
                    <div className="catch-stat-tile">
                      <span className="catch-stat-k">{t.personalBestLabel}</span>
                      <span className="catch-stat-v">{Math.max(personalBest, summary.score)}</span>
                    </div>
                    <div className="catch-stat-tile">
                      <span className="catch-stat-k">
                        {t.catchesLabel} / {t.missesLabel}
                      </span>
                      <span className="catch-stat-v">
                        {summary.catches}/{summary.misses}
                      </span>
                    </div>
                  </div>

                  <div className="catch-btn-stack">
                    {onSendChallenge && (
                      <button
                        type="button"
                        className="catch-btn catch-btn--challenge"
                        data-catch-action="send-challenge"
                        disabled={challengeStatus === 'sending' || challengeStatus === 'sent'}
                        onClick={() => void handleSendChallenge()}
                      >
                        {challengeStatus === 'sent'
                          ? t.sendChallengeSent
                          : challengeStatus === 'sending'
                            ? t.sendChallengeSending
                            : challengeStatus === 'error'
                              ? t.sendChallengeFailed
                              : t.sendChallengeBtn}
                      </button>
                    )}
                    <button
                      type="button"
                      className="catch-btn catch-btn--primary"
                      data-catch-action="replay"
                      onClick={() => startRun('free')}
                    >
                      {t.replayBtn}
                    </button>
                    {onClose && (
                      <button
                        type="button"
                        className="catch-btn catch-btn--secondary"
                        data-catch-action="finish-close"
                        onClick={onClose}
                      >
                        {t.closeBtn}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Compact decorative mint handheld chin */}
        <footer className="catch-shell-footer">
          <span className="catch-shell-hint">{t.controlHint}</span>
          <span className="catch-shell-leds" aria-hidden="true">
            <span className="catch-dot" />
            <span className="catch-dot catch-dot--coral" />
          </span>
        </footer>
      </div>
    </div>
  );
};

export default CatchGameModal;

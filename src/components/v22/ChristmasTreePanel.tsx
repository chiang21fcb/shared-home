import React, { useMemo, useState } from 'react';
import { getPartnerId, PLAYERS } from '@/data/config';
import { getV22AssetUrl, getWinterTreeAssetId } from '@/data/v22/assets';
import { V22_CONFIG } from '@/data/v22/config';
import { formatStampLine } from '@/game/v2/format';
import {
  isSeasonActive,
  isSeasonEnded,
  type TreeLightActionMode,
} from '@/game/v22/christmasEngine';
import { getBasketLocalDate } from '@/services/time/gameClock';
import { pickText } from '@/i18n';
import type {
  ChristmasActionResult,
  Locale,
  PlayerId,
  RoomSnapshot,
  TreeStarSourceKind,
} from '@/types/game';

interface ChristmasTreePanelProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  bothOnline: boolean;
  onHangStars: (count: number | 'all') => Promise<ChristmasActionResult>;
  onLightTree: (mode: TreeLightActionMode) => Promise<ChristmasActionResult>;
  onReplayLight: () => Promise<void>;
}

interface ChecklistRow {
  kind: TreeStarSourceKind;
  scope: 'unique' | 'daily';
  reward: number;
  label: string;
  done: boolean;
  partnerDone?: boolean;
}

export const ChristmasTreePanel: React.FC<ChristmasTreePanelProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  bothOnline,
  onHangStars,
  onLightTree,
  onReplayLight,
}) => {
  const [busy, setBusy] = useState(false);
  const [replayBurstKey, setReplayBurstKey] = useState(0);

  const partner = getPartnerId(seat);
  const tree = snapshot.christmas.tree;
  const active = isSeasonActive(snapshot, nowMs);
  const ended = isSeasonEnded(snapshot, nowMs);
  const maxStars = V22_CONFIG.christmas.treeMaxStars;
  const unhung = Math.max(0, tree.earnedStars - tree.hungStars);
  const isLit = tree.litAt !== null;
  const readyToLight = tree.hungStars >= maxStars && !isLit;
  const seasonId = snapshot.christmas.seasonId;
  const todayKey = getBasketLocalDate(seat, nowMs);

  const treeAssetId = getWinterTreeAssetId(tree.stage);

  const checklistRows = useMemo<ChecklistRow[]>(() => {
    const hasKey = (sourceKey: string) =>
      tree.ledger.some((entry) => entry.sourceKey === sourceKey);
    return [
      {
        kind: 'join',
        scope: 'unique',
        reward: V22_CONFIG.christmas.starRewards.join,
        label: pickText({ 'zh-CN': '加入本季圣诞活动', 'es-CL': 'Unirse a esta temporada' }, locale),
        done: hasKey(`star:${seasonId}:join:${seat}`),
        partnerDone: hasKey(`star:${seasonId}:join:${partner}`),
      },
      {
        kind: 'gift_send',
        scope: 'unique',
        reward: V22_CONFIG.christmas.starRewards.giftSend,
        label: pickText({ 'zh-CN': '寄出 1 份秘密礼盒', 'es-CL': 'Enviar 1 regalo secreto' }, locale),
        done: hasKey(`star:${seasonId}:gift_send:${seat}`),
        partnerDone: hasKey(`star:${seasonId}:gift_send:${partner}`),
      },
      {
        kind: 'gift_receive',
        scope: 'unique',
        reward: V22_CONFIG.christmas.starRewards.giftReceive,
        label: pickText({ 'zh-CN': '拆开 TA 送的秘密礼盒', 'es-CL': 'Abrir el regalo secreto' }, locale),
        done: hasKey(`star:${seasonId}:gift_receive:${seat}`),
        partnerDone: hasKey(`star:${seasonId}:gift_receive:${partner}`),
      },
      {
        kind: 'pat',
        scope: 'daily',
        reward: V22_CONFIG.christmas.starRewards.patDaily,
        label: pickText({ 'zh-CN': '今日摸摸宠物', 'es-CL': 'Acariciar a una mascota hoy' }, locale),
        done: hasKey(`star:${seasonId}:pat:${seat}:${todayKey}`),
      },
      {
        kind: 'cook',
        scope: 'daily',
        reward: V22_CONFIG.christmas.starRewards.cookDaily,
        label: pickText({ 'zh-CN': '今日做一道日常菜', 'es-CL': 'Cocinar un plato diario hoy' }, locale),
        done: hasKey(`star:${seasonId}:cook:${seat}:${todayKey}`),
      },
      {
        kind: 'leave_meal',
        scope: 'daily',
        reward: V22_CONFIG.christmas.starRewards.leaveMealDaily,
        label: pickText({ 'zh-CN': '今日留一份热饭给 TA', 'es-CL': 'Dejar una comida para tu pareja' }, locale),
        done: hasKey(`star:${seasonId}:leave_meal:${seat}:${todayKey}`),
      },
      {
        kind: 'fest_cook',
        scope: 'daily',
        reward: V22_CONFIG.christmas.starRewards.festCookDaily,
        label: pickText({ 'zh-CN': '今日做一道节日料理', 'es-CL': 'Preparar un plato navideño hoy' }, locale),
        done: hasKey(`star:${seasonId}:fest_cook:${seat}:${todayKey}`),
      },
      {
        kind: 'catch_run',
        scope: 'daily',
        reward: V22_CONFIG.christmas.starRewards.catchRunDaily,
        label: pickText({ 'zh-CN': '今日完成一局《圣诞接礼物》', 'es-CL': 'Jugar una partida de Atrapa los regalos' }, locale),
        done: hasKey(`star:${seasonId}:catch:${seat}:${todayKey}`),
      },
    ];
  }, [tree.ledger, seasonId, seat, partner, todayKey, locale]);

  const handleHang = async (count: number | 'all') => {
    setBusy(true);
    try {
      await onHangStars(count);
    } finally {
      setBusy(false);
    }
  };

  const handleLight = async (mode: TreeLightActionMode) => {
    setBusy(true);
    try {
      const res = await onLightTree(mode);
      if (res.ok && mode !== 'cancel_wait' && mode !== 'leave_for_partner') {
        const data = res.data as { lit?: boolean } | undefined;
        if (data?.lit) setReplayBurstKey((k) => k + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReplay = async () => {
    setReplayBurstKey((k) => k + 1);
    await onReplayLight();
  };

  const hungPct = (tree.hungStars / maxStars) * 100;
  const unhungPct = (unhung / maxStars) * 100;
  const partnerName = pickText(PLAYERS[partner].shortLabel, locale);
  const litByName = tree.litBy ? pickText(PLAYERS[tree.litBy].shortLabel, locale) : '';

  return (
    <>
      <div className={`xmas-tree-stage ${isLit ? 'is-lit' : ''}`}>
        <div className="xmas-tree-frame">
          {isLit && <div className="xmas-tree-glow" aria-hidden="true" />}
          <img
            src={getV22AssetUrl(treeAssetId)}
            alt={pickText(
              isLit
                ? { 'zh-CN': '已点亮的共同圣诞树', 'es-CL': 'Árbol de Navidad encendido' }
                : {
                    'zh-CN': `正在装扮的共同圣诞树（第 ${tree.stage} 阶段）`,
                    'es-CL': `Árbol de Navidad en etapa ${tree.stage}`,
                  },
              locale
            )}
            className="xmas-tree-img"
          />
          {replayBurstKey > 0 && (
            <div key={replayBurstKey} className="xmas-tree-replay-burst" aria-hidden="true" />
          )}
        </div>

        <div className="xmas-tree-stats">
          <div className="xmas-stat-box">
            <div className="xmas-stat-val amber">{unhung}</div>
            <div className="xmas-stat-lbl">
              {pickText({ 'zh-CN': '已攒待挂', 'es-CL': 'Por colgar' }, locale)}
            </div>
          </div>
          <div className="xmas-stat-box">
            <div className="xmas-stat-val">
              {tree.hungStars}/{maxStars}
            </div>
            <div className="xmas-stat-lbl">
              {pickText({ 'zh-CN': '已挂上树', 'es-CL': 'Colgadas' }, locale)}
            </div>
          </div>
          <div className="xmas-stat-box">
            <div className="xmas-stat-val">
              {isLit
                ? pickText({ 'zh-CN': '已点亮', 'es-CL': '¡Brilla!' }, locale)
                : `${tree.stage}/5`}
            </div>
            <div className="xmas-stat-lbl">
              {pickText({ 'zh-CN': '圣诞树阶段', 'es-CL': 'Etapa' }, locale)}
            </div>
          </div>
        </div>

        <div style={{ width: '100%', marginTop: 8 }}>
          <div className="xmas-progress-track" aria-label={`${tree.hungStars} / ${maxStars}`}>
            <div className="xmas-progress-hung" style={{ width: `${hungPct}%` }} />
            <div className="xmas-progress-earned" style={{ width: `${unhungPct}%` }} />
          </div>
          <div className="xmas-small-muted" style={{ marginTop: 4, textAlign: 'center' }}>
            {pickText(
              {
                'zh-CN': `深金 = 已挂上（${tree.hungStars}） · 斜纹 = 已攒待挂（${unhung}） · 共需 ${maxStars} 颗`,
                'es-CL': `Dorado = colgadas (${tree.hungStars}) · Rayas = por colgar (${unhung}) · Meta ${maxStars}`,
              },
              locale
            )}
          </div>
        </div>
      </div>

      {/* Hang stars controls */}
      {!isLit && (
        <div className="xmas-card">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '把星星挂上树', 'es-CL': 'Colgar estrellas en el árbol' }, locale)}
          </h3>
          <p className="xmas-card-sub">
            {unhung > 0
              ? pickText(
                  {
                    'zh-CN': `袋子里还有 ${unhung} 颗闪亮的小星星，挂满 20 颗就能一起点亮啦。`,
                    'es-CL': `Tienes ${unhung} estrellas guardadas. Al colgar las 20 podrán encender el árbol.`,
                  },
                  locale
                )
              : readyToLight
                ? pickText(
                    {
                      'zh-CN': '20 颗星星已经全部就位，快选一个温柔的方式点亮吧！',
                      'es-CL': '¡Las 20 estrellas están listas! Elige cómo quieren encenderlas.',
                    },
                    locale
                  )
                : pickText(
                    {
                      'zh-CN': '暂无待挂星星，去完成下方日常小事或打开礼盒攒星星吧。',
                      'es-CL': 'Aún no hay estrellas por colgar; revisa la lista de abajo para sumar más.',
                    },
                    locale
                  )}
          </p>
          <div className="xmas-row">
            <button
              type="button"
              className="xmas-btn primary"
              disabled={busy || unhung <= 0}
              onClick={() => void handleHang(1)}
            >
              {pickText({ 'zh-CN': '挂一颗', 'es-CL': 'Colgar 1' }, locale)}
            </button>
            <button
              type="button"
              className="xmas-btn gold"
              disabled={busy || unhung <= 0}
              onClick={() => void handleHang('all')}
            >
              {pickText(
                { 'zh-CN': `全部挂上（${unhung}）`, 'es-CL': `Colgar todas (${unhung})` },
                locale
              )}
            </button>
          </div>
        </div>
      )}

      {/* Stage 4 -> 5 explicit lighting options */}
      {readyToLight && (
        <div className="xmas-card">
          <h3 className="xmas-card-title">
            {pickText(
              { 'zh-CN': '20 颗星已满 · 一起点亮圣诞树', 'es-CL': '20 estrellas listas · Enciendan el árbol' },
              locale
            )}
          </h3>

          {tree.lightingMode === 'waiting_both' && (
            <div className="xmas-banner mint">
              {bothOnline
                ? pickText(
                    {
                      'zh-CN': '你们两个此刻同时在线！点下面按钮就能完成“并肩点亮”。',
                      'es-CL': '¡Los dos están en línea ahora mismo! Presiona para encenderlo juntos.',
                    },
                    locale
                  )
                : pickText(
                    {
                      'zh-CN': `正在等你们两人同时在线一起点亮（发起方：${
                        tree.waitingBy ? pickText(PLAYERS[tree.waitingBy].shortLabel, locale) : ''
                      }）。也可以随时取消等待或立即点亮。`,
                      'es-CL': `Esperando a que ambos estén en línea (${
                        tree.waitingBy ? pickText(PLAYERS[tree.waitingBy].shortLabel, locale) : ''
                      }). Puedes cancelar cuando quieras.`,
                    },
                    locale
                  )}
            </div>
          )}

          {tree.lightingMode === 'left_for_partner' && (
            <div className="xmas-banner warn">
              {tree.leftForSeat === seat
                ? pickText(
                    {
                      'zh-CN': `${partnerName} 把点亮圣诞树的这一刻留给了你！`,
                      'es-CL': `¡${partnerName} te dejó el honor de encender el árbol!`,
                    },
                    locale
                  )
                : pickText(
                    {
                      'zh-CN': `你已经把点亮时刻留给了 ${partnerName}，等 TA 上线按下开关就好。`,
                      'es-CL': `Ya le dejaste el encendido a ${partnerName}.`,
                    },
                    locale
                  )}
            </div>
          )}

          <div className="xmas-row">
            <button
              type="button"
              className="xmas-btn gold"
              disabled={busy}
              onClick={() =>
                void handleLight(tree.lightingMode === 'waiting_both' && bothOnline ? 'wait_both_online' : 'light_now')
              }
            >
              {tree.lightingMode === 'waiting_both' && bothOnline
                ? pickText({ 'zh-CN': '现在一起点亮！', 'es-CL': '¡Encender juntos!' }, locale)
                : pickText({ 'zh-CN': '立即点亮', 'es-CL': 'Encender ahora' }, locale)}
            </button>

            <button
              type="button"
              className="xmas-btn ghost"
              disabled={busy || tree.leftForSeat === partner}
              onClick={() => void handleLight('leave_for_partner')}
            >
              {pickText({ 'zh-CN': '留给 TA 点亮', 'es-CL': 'Dejarlo para tu pareja' }, locale)}
            </button>

            {tree.lightingMode === 'waiting_both' ? (
              <button
                type="button"
                className="xmas-btn cranberry"
                disabled={busy}
                onClick={() => void handleLight('cancel_wait')}
              >
                {pickText({ 'zh-CN': '取消等待', 'es-CL': 'Cancelar espera' }, locale)}
              </button>
            ) : (
              <button
                type="button"
                className="xmas-btn mint"
                disabled={busy}
                onClick={() => void handleLight('wait_both_online')}
              >
                {pickText(
                  { 'zh-CN': '等两人同时在线一起点亮', 'es-CL': 'Esperar a estar juntos' },
                  locale
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Lit celebration state */}
      {isLit && (
        <div className="xmas-card">
          <h3 className="xmas-card-title">
            {pickText(
              { 'zh-CN': '圣诞树已经点亮啦！', 'es-CL': '¡El árbol está encendido!' },
              locale
            )}
          </h3>
          <p className="xmas-card-sub">
            {tree.litTogether
              ? pickText(
                  {
                    'zh-CN': '你们在同一刻隔着冬夏一起点亮了这棵树，双人光影已永久收藏在相册。',
                    'es-CL': 'Lo encendieron al mismo tiempo desde dos hemisferios; el recuerdo quedó guardado.',
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': `由 ${litByName} 按下了点亮开关，温暖的光会一直留在这间小屋里。`,
                    'es-CL': `${litByName} encendió las luces; su brillo cálido quedará para siempre en casa.`,
                  },
                  locale
                )}
          </p>
          {tree.litAt !== null && (
            <div className="xmas-small-muted">{formatStampLine(tree.litAt, locale)}</div>
          )}
          <div className="xmas-row">
            <button type="button" className="xmas-btn gold" onClick={() => void handleReplay()}>
              {pickText({ 'zh-CN': '重播点亮光影', 'es-CL': 'Ver de nuevo' }, locale)}
            </button>
          </div>
          <div className="xmas-small-muted">
            {pickText(
              {
                'zh-CN': '重播光影只是再次欣赏，不会重复解锁或发放回忆。',
                'es-CL': 'Volver a verlo es solo para disfrutarlo; no duplica recuerdos.',
              },
              locale
            )}
          </div>
        </div>
      )}

      {/* Daily & unique star checklist */}
      <div className="xmas-card">
        <div className="xmas-row between">
          <h3 className="xmas-card-title">
            {pickText({ 'zh-CN': '星星来源清单', 'es-CL': 'Cómo sumar estrellas' }, locale)}
          </h3>
          <span className="xmas-pill gold">
            {tree.earnedStars}/{maxStars} ★
          </span>
        </div>

        {(ended || tree.earnedStars >= maxStars) && (
          <div className="xmas-banner pine">
            {tree.earnedStars >= maxStars
              ? pickText(
                  {
                    'zh-CN': '已经攒满 20 颗星星啦，不需要再刷日常！',
                    'es-CL': '¡Ya juntaron las 20 estrellas! No hace falta sumar más.',
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': '本季已收官，不再发放新星星；已攒下的星星仍可随时挂上树并点亮。',
                    'es-CL': 'La temporada terminó y ya no suma estrellas; las obtenidas siguen listas para colgar.',
                  },
                  locale
                )}
          </div>
        )}

        {!active && !ended && (
          <div className="xmas-small-muted">
            {pickText({ 'zh-CN': '开启圣诞季后即可开始收集。', 'es-CL': 'Comienza la temporada para empezar a juntar.' }, locale)}
          </div>
        )}

        <div className="xmas-checklist">
          {checklistRows.map((row) => (
            <div key={row.kind} className={`xmas-check-item ${row.done ? 'done' : ''}`}>
              <div className="xmas-check-left">
                <span className="xmas-check-mark">{row.done ? '✓' : '·'}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{row.label}</div>
                  <div className="xmas-small-muted">
                    {row.scope === 'unique'
                      ? pickText({ 'zh-CN': '本季限一次', 'es-CL': 'Una vez por temporada' }, locale)
                      : pickText({ 'zh-CN': '今日可领', 'es-CL': 'Diaria' }, locale)}
                    {row.scope === 'unique' && row.partnerDone !== undefined && (
                      <>
                        {' · '}
                        {partnerName}:{' '}
                        {row.partnerDone
                          ? pickText({ 'zh-CN': '已完成', 'es-CL': 'listo' }, locale)
                          : pickText({ 'zh-CN': '未完成', 'es-CL': 'pendiente' }, locale)}
                      </>
                    )}
                  </div>
                </div>
              </div>
              <span className={`xmas-pill ${row.done ? 'pine' : 'gold'}`}>
                {row.done
                  ? pickText({ 'zh-CN': '已领', 'es-CL': 'Listo' }, locale)
                  : `+${row.reward}★`}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

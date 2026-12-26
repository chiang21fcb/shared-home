import React, { useState } from 'react';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { PET_IDS } from '@/data/pets';
import { RECIPE_IDS, RECIPES } from '@/data/recipes';
import { MILESTONE_LIST } from '@/data/achievements';
import { PLACEABLE_GOOD_IDS, PLACEABLE_GOODS, ROOM_SLOTS } from '@/data/v22/goods';
import { FESTIVE_RECIPE_IDS, FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { MEMORY_IDS, MEMORIES } from '@/data/v22/album';
import { V22_CONFIG } from '@/data/v22/config';
import { computeTreeStage, startChristmasSeason } from '@/game/v22/christmasEngine';
import { PET_PACING_CONFIG } from '@/data/config';
import {
  computePetConditionProgress,
  countAdoptedPets,
  getCurrentPacingRule,
  hasBondGatePassed,
  syncPetMilestones,
  syncPetPacing,
} from '@/game/pets/petPacingEngine';
import { CATCH_RULES_VERSION } from '@/game/v22/catchGameEngine';
import {
  formatClockTime,
  getBasketLocalDate,
  getNowMs,
  getTimeOverride,
  resetTimeOverride,
  setTimeOverride,
} from '@/services/time/gameClock';
import { forceSpawnTestBasket } from '@/game/baskets/basketEngine';
import { cloneSnapshot } from '@/game/world/initialState';
import { syncWorldForTime } from '@/game/care/careEngine';
import { useGameStore } from '@/stores/useGameStore';
import type { PetId, PetPose, PlayerId, RecipeId, RoomSnapshot, RoomSlotId } from '@/types/game';

export interface DevTimezonePanelProps {
  catchDebugShowHitboxes?: boolean;
  catchForcedSeed?: number | null;
  onSetCatchDebug?: (patch: { showHitboxes?: boolean; forcedSeed?: number | null }) => void;
}

/**
 * DEV-ONLY Timezone & Gameplay Debugger (Section 20).
 * Lazy-loaded strictly under `import.meta.env.DEV` so zero debug code ships in production builds.
 */
export const DevTimezonePanel: React.FC<DevTimezonePanelProps> = ({
  catchDebugShowHitboxes = false,
  catchForcedSeed = null,
  onSetCatchDebug,
}) => {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<'time' | 'scene' | 'game' | 'care' | 'v21' | 'v22' | 'v221' | 'save'>('time');
  const [tutorialJumpStep, setTutorialJumpStep] = useState(0);
  const [seedInput, setSeedInput] = useState(catchForcedSeed !== null ? String(catchForcedSeed) : '20261225');
  const [customDate, setCustomDate] = useState('2026-12-20');
  const [customTime, setCustomTime] = useState('20:30');
  const [confirmReset, setConfirmReset] = useState(false);
  const [importText, setImportText] = useState('');
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeId>('d15');
  const [selectedPet, setSelectedPet] = useState<PetId>('g05');

  const store = useGameStore();
  const ov = getTimeOverride();
  const { worldTime, snapshot, seat, perspective, locale } = store;

  if (!import.meta.env.DEV) return null;

  const applyTimeChange = async () => {
    await store.tickClock();
  };

  const jumpMs = async (deltaMs: number) => {
    const cur = getNowMs();
    const target = cur + deltaMs;
    setTimeOverride({
      enabled: true,
      paused: true,
      simulatedMs: target,
      offsetMs: target - Date.now(),
    });
    await applyTimeChange();
  };

  const setIsoUtc = async (iso: string) => {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return;
    setTimeOverride({
      enabled: true,
      paused: true,
      simulatedMs: ms,
      offsetMs: ms - Date.now(),
    });
    await applyTimeChange();
  };

  const setUtcMs = async (ms: number) => {
    setTimeOverride({
      enabled: true,
      paused: true,
      simulatedMs: ms,
      offsetMs: ms - Date.now(),
    });
    await applyTimeChange();
  };

  /** Next Monday 06:00 Asia/Shanghai (the room's stamp week boundary), minus optional offset minutes. */
  const nextWeekBoundaryMs = (offsetMinutes: number = 0) => {
    const now = getNowMs();
    const businessDate = getBasketLocalDate('cn', now);
    const [y, m, d] = businessDate.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const daysAhead = (8 - weekday) % 7 || 7;
    const boundary = Date.UTC(y, m - 1, d + daysAhead, 6, 0, 0) - 8 * 60 * 60 * 1000;
    return boundary - offsetMinutes * 60 * 1000;
  };

  const isCloudMode = store.repository.mode === 'supabase';

  const mutateSnapshot = async (fn: (s: RoomSnapshot, now: number) => RoomSnapshot) => {
    if (!snapshot || isCloudMode) return;
    const now = getNowMs();
    const next = fn(cloneSnapshot(snapshot), now);
    next.stateVersion += 1;
    next.updatedAt = now;
    await store.replaceLocalSnapshot(next);
  };

  return (
    <div style={{ position: 'fixed', right: 12, bottom: 70, zIndex: 140 }}>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{
            background: '#2E231D',
            color: '#FFE4B5',
            border: '1.5px solid #D9A773',
            borderRadius: 999,
            padding: '7px 13px',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 4px 16px rgba(0,0,0,0.32)',
          }}
        >
          🛠 DEV 时差调试台
        </button>
      ) : (
        <div
          style={{
            width: 'min(410px, calc(100vw - 24px))',
            maxHeight: '76dvh',
            background: '#241C18',
            color: '#FAF3E3',
            border: '1.5px solid #D9A773',
            borderRadius: 16,
            boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            fontSize: 12,
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              background: '#322620',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottom: '1px solid #4F3C31',
            }}
          >
            <strong>🛠 DEV 时差与玩法调试面板</strong>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                background: '#4F3C31',
                color: '#FAF3E3',
                border: 'none',
                borderRadius: 8,
                padding: '3px 9px',
                cursor: 'pointer',
                fontSize: 11.5,
              }}
            >
              收起
            </button>
          </div>

          {/* Live Telemetry */}
          <div style={{ padding: '8px 12px', background: '#1C1613', fontSize: 11, lineHeight: 1.5, borderBottom: '1px solid #3F3027' }}>
            <div>
              <strong>身份:</strong> {seat ?? '未选'} | <strong>视角:</strong> {perspective} | <strong>语言:</strong> {locale} | <strong>时差:</strong> {worldTime.hourDifference}h
            </div>
            <div>
              <strong>UTC:</strong> {worldTime.utcIso.slice(0, 19).replace('T', ' ')} {ov.paused ? '(已暂停)' : ''}
            </div>
            <div>
              <strong>上海:</strong> {worldTime.cn.localDate} {formatClockTime(worldTime.cn.hour, worldTime.cn.minute)} ({worldTime.cn.season}) |{' '}
              <strong>圣地亚哥:</strong> {worldTime.cl.localDate} {formatClockTime(worldTime.cl.hour, worldTime.cl.minute)} ({worldTime.cl.season})
            </div>
            {isCloudMode && (
              <div style={{ marginTop: 4, color: '#F4A582' }}>
                ☁️ 当前为 Supabase 云端模式：调试面板仅可本地预览天色/时钟，无法绕过服务端权限或修改云端数据（加 <code>?mode=local</code> 可切回隔离本地沙盒）。
              </div>
            )}
          </div>

          {/* Section Tabs */}
          <div style={{ display: 'flex', gap: 4, padding: '6px 8px', background: '#2A211C', flexWrap: 'wrap' }}>
            {(
              [
                ['time', '身份/时间'],
                ['scene', '场景天色'],
                ['game', '玩法/图鉴'],
                ['care', '轻惩罚/救场'],
                ['v21', 'V2.1 测试'],
                ['v22', 'V2.2 测试'],
                ['v221', 'V2.2.1 慢养'],
                ['save', '存档'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSection(k)}
                style={{
                  flex: '1 1 auto',
                  background: section === k ? '#D9A773' : '#3B2E26',
                  color: section === k ? '#241C18' : '#FAF3E3',
                  border: 'none',
                  borderRadius: 8,
                  padding: '4px 6px',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Controls */}
          <div style={{ padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {section === 'time' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>玩家与双标签模拟</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void store.selectSeat('cn', false)}>切为中国(CN)</button>
                  <button type="button" className="dev-btn" onClick={() => void store.selectSeat('cl', false)}>切为智利(CL)</button>
                  <button type="button" className="dev-btn" onClick={() => window.open(`${window.location.pathname}?seat=${seat === 'cn' ? 'cl' : 'cn'}`, '_blank')}>
                    新开对方标签页
                  </button>
                  <button type="button" className="dev-btn" onClick={() => store.setLocale(locale === 'zh-CN' ? 'es-CL' : 'zh-CN')}>
                    切中/西语
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>时间快进与暂停</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(1 * 3600000)}>+1h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(4 * 3600000)}>+4h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(12 * 3600000)}>+12h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(24 * 3600000)}>+24h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(48 * 3600000)}>+48h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(72 * 3600000)}>+72h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(30 * 86400000)}>+30d</button>
                </div>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={async () => {
                      setTimeOverride({
                        enabled: true,
                        paused: !ov.paused,
                        simulatedMs: getNowMs(),
                      });
                      await applyTimeChange();
                    }}
                  >
                    {ov.paused ? '恢复流动' : '暂停时间'}
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={async () => {
                      resetTimeOverride();
                      store.setDevOverrides({ devForceBothOnline: false, devForcedPetIds: null, devForcedPetPose: null });
                      await applyTimeChange();
                    }}
                  >
                    恢复真实时间
                  </button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-01-15T12:00:00Z')}>
                    智利夏令时 (11h差)
                  </button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-07-15T12:00:00Z')}>
                    智利冬令时 (12h差)
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginTop: 4 }}>
                  <input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} style={{ flex: 1, padding: 3 }} />
                  <input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} style={{ width: 85, padding: 3 }} />
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc(`${customDate}T${customTime}:00Z`)}>设为UTC</button>
                </div>
              </>
            )}

            {section === 'scene' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>昼夜与时辰预设</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-20T23:00:00Z')}>中国清晨 (07:00)</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-20T04:00:00Z')}>中国正午 (12:00)</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-20T15:30:00Z')}>中国深夜 (23:30)</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-20T11:00:00Z')}>智利清晨 (08:00)</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-20T02:30:00Z')}>智利深夜 (23:30)</button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>反季与霞光彩蛋</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={async () => { setTimeOverride({ enabled: true, forceSeasonPair: 'cn_winter_cl_summer' }); await applyTimeChange(); }}>中冬 × 智夏</button>
                  <button type="button" className="dev-btn" onClick={async () => { setTimeOverride({ enabled: true, forceSeasonPair: 'cn_summer_cl_winter' }); await applyTimeChange(); }}>中夏 × 智冬</button>
                  <button type="button" className="dev-btn" onClick={async () => { setTimeOverride({ enabled: true, forceSeasonPair: 'spring_autumn' }); await applyTimeChange(); }}>春秋互换</button>
                  <button type="button" className="dev-btn" onClick={async () => { setTimeOverride({ enabled: true, forceSunsetGlow: true }); await applyTimeChange(); }}>强制霞光交汇</button>
                  <button type="button" className="dev-btn" onClick={async () => { setTimeOverride({ enabled: true, forceSunsetGlow: false, forceSeasonPair: 'natural' }); await applyTimeChange(); }}>恢复自然天色</button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={async () => {
                      const nextOn = !store.devForceBothOnline;
                      store.setDevOverrides({ devForceBothOnline: nextOn });
                      if (nextOn) {
                        // Visual-only simulation: never triggers the real at-the-same-time milestone or an event.
                        store.pushToast(locale === 'es-CL' ? 'Simulación visual: la casa se entibió.' : '视觉模拟：屋里变暖了一档。', 'celebrate');
                      }
                    }}
                  >
                    {store.devForceBothOnline ? '关闭同时在线' : '模拟两人同时在线'}
                  </button>
                </div>
              </>
            )}

            {section === 'game' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>篮子 / 食材 / 料理 / 接力锅</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void mutateSnapshot((s, now) => forceSpawnTestBasket(s, 'cn', now))}>生成中国篮</button>
                  <button type="button" className="dev-btn" onClick={() => void mutateSnapshot((s, now) => forceSpawnTestBasket(s, 'cl', now))}>生成智利篮</button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s) => {
                        for (const id of ALL_INGREDIENT_IDS) s.inventory[id] = (s.inventory[id] ?? 0) + 5;
                        return s;
                      })
                    }
                  >
                    全食材 +5
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        for (const r of RECIPE_IDS) {
                          if (!s.recipes[r]) s.recipes[r] = { recipeId: r, unlockedAt: now, unlockedBy: seat ?? 'cn', cookCount: 1 };
                        }
                        return s;
                      })
                    }
                  >
                    解锁全部 20 菜谱
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        // Test setup only: no footprint, event or ingredient deduction.
                        s.relayPot = {
                          id: `dev_relay_${now}`,
                          recipeId: 'd17',
                          startedBy: partner,
                          startedAt: now,
                          readyAt: now + 4 * 60 * 60 * 1000,
                          collectedAt: null,
                          collectedBy: null,
                          status: 'cooking',
                          orderId: null,
                        };
                        return s;
                      })
                    }
                  >
                    对方启动 D17 接力锅
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        if (s.relayPot) {
                          s.relayPot.readyAt = now - 60000;
                          s.relayPot.status = 'warming';
                        }
                        return s;
                      })
                    }
                  >
                    接力锅立即保温可揭盖
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <select value={selectedRecipe} onChange={(e) => setSelectedRecipe(e.target.value as RecipeId)} style={{ flex: 1, padding: 3 }}>
                    {RECIPE_IDS.map((r) => (
                      <option key={r} value={r}>{RECIPES[r].code} {RECIPES[r].name['zh-CN']}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        s.leftMeals[seat ?? 'cn'] = {
                          id: `dev_meal_${now}`,
                          recipeId: selectedRecipe,
                          createdBy: partner,
                          receiver: seat ?? 'cn',
                          message: '给你留了一口热乎的，醒来趁热吃呀！',
                          stampId: 'stamp_moon',
                          createdAt: now,
                          claimedAt: null,
                          replyStampId: null,
                        };
                        return s;
                      })
                    }
                  >
                    模拟对方留饭
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>宠物 / 信物 / 留言</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        for (const pid of PET_IDS) {
                          if (s.pets[pid].unlockedAt === null) {
                            s.pets[pid].unlockedAt = now;
                            s.pets[pid].unlockedBy = seat ?? 'cn';
                            s.pets[pid].stage = 1;
                            s.pets[pid].bond = Math.max(s.pets[pid].bond, 20);
                          }
                        }
                        return s;
                      })
                    }
                  >
                    解锁全部 12 宠物
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        for (const m of MILESTONE_LIST) {
                          if (!s.collectibles.some((c) => c.id === m.id)) {
                            s.collectibles.push({
                              id: m.id,
                              sourceType: 'milestone',
                              sourceId: m.id,
                              assetId: m.assetId,
                              obtainedAt: now,
                              shelfSlot: m.shelfSlot,
                              title: m.title,
                              story: m.story,
                            });
                          }
                        }
                        return s;
                      })
                    }
                  >
                    获得全部里程碑信物
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        // Test setup only: inject a fridge note without events/footprints/stamps.
                        s.notes.push({
                          id: `dev_note_${now}`,
                          type: 'fridge',
                          author: partner,
                          receiver: seat ?? 'cn',
                          content: '今天这边的晚霞超好看，顺手给你贴一朵小红花！',
                          stampId: 'stamp_flower',
                          petId: null,
                          mealId: null,
                          createdAt: now,
                          readAt: null,
                        });
                        if (s.notes.length > 80) s.notes = s.notes.slice(-80);
                        return s;
                      })
                    }
                  >
                    生成对方冰箱留言
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <select value={selectedPet} onChange={(e) => setSelectedPet(e.target.value as PetId)} style={{ flex: 1, padding: 3 }}>
                    {PET_IDS.map((pid) => (
                      <option key={pid} value={pid}>{pid.toUpperCase()}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        s.pets[selectedPet].unlockedAt = s.pets[selectedPet].unlockedAt ?? now;
                        s.pets[selectedPet].bond = 100;
                        s.pets[selectedPet].stage = 2;
                        return s;
                      })
                    }
                  >
                    满默契
                  </button>
                  {(['idle', 'sleep', 'happy'] as PetPose[]).map((pose) => (
                    <button
                      key={pose}
                      type="button"
                      className="dev-btn"
                      onClick={() => store.setDevOverrides({ devForcedPetPose: store.devForcedPetPose === pose ? null : pose })}
                    >
                      {pose}
                    </button>
                  ))}
                </div>
              </>
            )}

            {section === 'care' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>三阶段轻惩罚与队友救场模拟</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {[25, 50, 74].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      className="dev-btn"
                      onClick={() =>
                        void mutateSnapshot((s, now) => {
                          s.care.lastCareAt = now - hrs * 3600000;
                          s.care.currentEpisodeId = null;
                          s.care.episodeRescued = false;
                          return syncWorldForTime(s, now);
                        })
                      }
                    >
                      模拟 {hrs}h 无人照料
                    </button>
                  ))}
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        s.care.dustBunnies = [];
                        s.care.herbStatus = 'healthy';
                        s.care.pawNoteActive = false;
                        for (const p of Object.values(s.pets)) p.isAway = false;
                        s.care.rescueNote = {
                          active: true,
                          rescuedBy: partner,
                          rescuedAt: now,
                          episodeId: `dev_ep_${now}`,
                          replyStampId: null,
                        };
                        s.stats.totalRescuesCompleted += 1;
                        // Test setup only: no footprint, event, stamp or milestone is minted.
                        return s;
                      })
                    }
                  >
                    模拟对方完成救场
                  </button>
                </div>
              </>
            )}

            {section === 'v21' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>
                  V2.1 本地场景测试（只改状态，不发奖、不写足迹）
                </div>
                <div style={{ fontSize: 10.5, color: '#D8C5AF', lineHeight: 1.45 }}>
                  所有按钮都是直接测试存档注入；不会产生晨暮足迹、同心章、互助章或额外卡包。
                  双标签请分别在两个标签页打开 ?seat=cn 与 ?seat=cl。
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>48h 轨迹边界 / 周界 / 7 天转信箱</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(47 * 3600000)}>+47h（仍在 48h 内）</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(49 * 3600000)}>+49h（越出 48h）</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(7 * 86400000 + 3600000)}>+7 天 1 小时（留包转信箱）</button>
                  <button type="button" className="dev-btn" onClick={() => void setUtcMs(nextWeekBoundaryMs(1))}>下周界前 1 分钟</button>
                  <button type="button" className="dev-btn" onClick={() => void setUtcMs(nextWeekBoundaryMs(0))}>进入下周一边界</button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>4 小时接力锅</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        s.relayPot = {
                          id: `dev_relay_${now}`,
                          recipeId: 'd17',
                          startedBy: partner,
                          startedAt: now,
                          readyAt: now + 4 * 3600000,
                          collectedAt: null,
                          collectedBy: null,
                          status: 'cooking',
                          orderId: null,
                        };
                        return s;
                      })
                    }
                  >
                    对方启动 D17（4h 后揭盖）
                  </button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(4 * 3600000)}>再快进 4h：转入保温</button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>满卡池 / 迟到第二席 / 教程断点</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const owner = seat ?? 'cn';
                        for (const card of s.series.cards) {
                          if (!card.ownedAt) {
                            card.ownedAt = now;
                            card.ownedBy = owner;
                            card.sourcePackId = null;
                          }
                          card.reservedPackId = null;
                          card.reservedFor = null;
                          card.reservedKind = null;
                        }
                        for (const pack of s.packs) {
                          if (pack.status === 'unopened') {
                            pack.status = 'opened';
                            pack.openedAt = now;
                            pack.openedBy = pack.recipient;
                            pack.location = 'mailbox';
                          }
                        }
                        return s;
                      })
                    }
                  >
                    填满 16 张卡池
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const owner = seat ?? 'cn';
                        // 15 owned, one free unreserved card: used to exercise the very last draw.
                        const freeId = 'card_s1_post_antipode_moon';
                        for (const card of s.series.cards) {
                          const isFree = card.cardId === freeId;
                          if (isFree) {
                            card.ownedAt = null;
                            card.ownedBy = null;
                            card.sourcePackId = null;
                          } else if (!card.ownedAt) {
                            card.ownedAt = now;
                            card.ownedBy = owner;
                          }
                          card.reservedPackId = null;
                          card.reservedFor = null;
                          card.reservedKind = null;
                        }
                        for (const pack of s.packs) {
                          if (pack.status === 'unopened') {
                            pack.status = 'opened';
                            pack.openedAt = now;
                            pack.openedBy = pack.recipient;
                          }
                        }
                        return s;
                      })
                    }
                  >
                    只差最后一张
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s) => {
                        s.series.extraCredits += 1;
                        return s;
                      })
                    }
                  >
                    模拟满池额外兑换权益 +1
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const other: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        s.members[other].enteredCount = 0;
                        s.members[other].lastSeenAt = 0;
                        s.tutorials[other] = {
                          step: 0,
                          completedSteps: [],
                          skipped: false,
                          completed: false,
                          rewardClaimed: false,
                          kitRequested: false,
                          startedAt: now,
                          updatedAt: now,
                        };
                        return s;
                      })
                    }
                  >
                    重置另一席为新来的迟到席
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      const other: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                      window.open(`${window.location.pathname}?seat=${other}`, '_blank');
                    }}
                  >
                    新开另一席标签
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    value={tutorialJumpStep}
                    onChange={(e) => setTutorialJumpStep(Number(e.target.value))}
                    style={{ padding: 3 }}
                  >
                    {Array.from({ length: 8 }, (_, i) => (
                      <option key={i} value={i}>教程第 {i + 1} 步</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        if (!seat) return s;
                        s.tutorials[seat] = {
                          ...s.tutorials[seat],
                          step: tutorialJumpStep,
                          skipped: false,
                          completed: false,
                          updatedAt: now,
                        };
                        return s;
                      })
                    }
                  >
                    跳到教程断点
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      window.open(`${window.location.pathname}?dev=cloche-matrix`, '_blank')
                    }
                  >
                    打开 20 道菜餐罩矩阵
                  </button>
                </div>
              </>
            )}

            {section === 'v22' && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>
                  V2.2 隔离调试（只改测试状态，不写足迹、不发同心章）
                </div>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="dev-btn" onClick={() => void store.selectSeat('cn', false)}>切 CN 席</button>
                  <button type="button" className="dev-btn" onClick={() => void store.selectSeat('cl', false)}>切 CL 席</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-09-06T03:55:00Z')}>智利夏令时切换前</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-31T22:00:00Z')}>跨年夜 (UTC)</button>
                  <button type="button" className="dev-btn" onClick={() => void setIsoUtc('2026-12-24T14:30:00Z')}>平安夜</button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>圣诞季与圣诞树</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const res = startChristmasSeason(s, seat ?? 'cn', `dev_xmas_${now}`, now);
                        // Strip synthetic footprint/event so DEV setup stays spotless.
                        const next = res.snapshot;
                        next.events = s.events;
                        next.footprints = s.footprints;
                        return next;
                      })
                    }
                  >
                    开启圣诞季
                  </button>
                  {([
                    ['第 1 天', 0],
                    ['第 7 天', 6],
                    ['第 14 天', 13],
                    ['已结束(+14d)', 14],
                  ] as const).map(([label, days]) => (
                    <button
                      key={label}
                      type="button"
                      className="dev-btn"
                      onClick={() => {
                        if (!snapshot?.christmas.startedAt) return;
                        void setUtcMs(snapshot.christmas.startedAt + days * 86400000 + 60000);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {[0, 5, 10, 15, 20].map((stars) => (
                    <button
                      key={stars}
                      type="button"
                      className="dev-btn"
                      onClick={() =>
                        void mutateSnapshot((s) => {
                          s.christmas.tree.earnedStars = Math.max(s.christmas.tree.earnedStars, stars);
                          s.christmas.tree.hungStars = stars;
                          s.christmas.tree.litAt = null;
                          s.christmas.tree.litBy = null;
                          s.christmas.tree.litTogether = false;
                          s.christmas.tree.stage = computeTreeStage(stars, null);
                          return s;
                        })
                      }
                    >
                      树 {stars} 星
                    </button>
                  ))}
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        s.christmas.tree.earnedStars = 20;
                        s.christmas.tree.hungStars = 20;
                        s.christmas.tree.litAt = now;
                        s.christmas.tree.litBy = seat ?? 'cn';
                        s.christmas.tree.litTogether = true;
                        s.christmas.tree.stage = 5;
                        return s;
                      })
                    }
                  >
                    模拟同在线点亮
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>秘密礼盒 / 圣诞袜 / 相册</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const me: PlayerId = seat ?? 'cn';
                        const partner: PlayerId = me === 'cn' ? 'cl' : 'cn';
                        s.christmas.gifts.push({
                          id: `dev_sgift_${now}`,
                          seasonId: s.christmas.seasonId,
                          sender: partner,
                          recipient: me,
                          giftType: 'gift_starlight',
                          wrapId: 'wrap_ruby',
                          note: '跨半球圣诞快乐！这是一份 DEV 测试小秘密。',
                          sentAt: now,
                          openedAt: null,
                          openedBy: null,
                          placedAt: null,
                          replyStampId: null,
                          replyNote: '',
                          repliedAt: null,
                        });
                        return s;
                      })
                    }
                  >
                    模拟收到秘密礼盒
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const me: PlayerId = seat ?? 'cn';
                        const partner: PlayerId = me === 'cn' ? 'cl' : 'cn';
                        s.christmas.stockings.items.push({
                          id: `dev_sock_${now}`,
                          recipient: me,
                          sender: partner,
                          payloadKind: 'sample',
                          sampleKind: 'candy',
                          ingredientId: null,
                          festiveDishId: null,
                          festiveRecipeId: null,
                          petEggPetId: null,
                          message: '给你塞了一根拐杖糖样品！',
                          sentAt: now,
                          claimedAt: null,
                          claimedBy: null,
                        });
                        return s;
                      })
                    }
                  >
                    模拟未拆圣诞袜
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        for (const id of MEMORY_IDS) {
                          if (!s.christmas.album[id]) {
                            s.christmas.album[id] = {
                              id,
                              seasonId: s.christmas.seasonId,
                              unlockedAt: now,
                              triggerSeat: seat ?? 'cn',
                              story: MEMORIES[id].story,
                              visitorPetId: MEMORIES[id].visitorPetId,
                              stamps: {},
                            };
                          }
                        }
                        return s;
                      })
                    }
                  >
                    解锁全部 8 张纪念照
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>小家好物与摆放概览</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const owner = seat ?? 'cn';
                        for (const goodId of PLACEABLE_GOOD_IDS) {
                          const card = s.series.cards.find((c) => c.cardId === goodId);
                          if (card && !card.ownedAt) {
                            card.ownedAt = now;
                            card.ownedBy = owner;
                            card.reservedPackId = null;
                            card.reservedFor = null;
                            card.reservedKind = null;
                          }
                        }
                        return s;
                      })
                    }
                  >
                    解锁全部好物与装饰
                  </button>
                </div>
                {snapshot && (
                  <div style={{ fontSize: 10.5, color: '#D8C5AF', lineHeight: 1.45, background: '#1A1411', padding: 6, borderRadius: 8 }}>
                    {(Object.keys(snapshot.goods.slots) as RoomSlotId[]).map((slotId) => {
                      const slot = snapshot.goods.slots[slotId];
                      const goodName = slot.goodId ? PLACEABLE_GOODS[slot.goodId].name['zh-CN'] : '空位';
                      return (
                        <div key={slotId}>
                          {ROOM_SLOTS[slotId].name['zh-CN']}: <strong>{goodName}</strong> (v{slot.slotVersion})
                        </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>节日厨房与 X06 大餐</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        for (const rid of FESTIVE_RECIPE_IDS) {
                          if (!s.christmas.unlockedRecipes[rid]) {
                            s.christmas.unlockedRecipes[rid] = {
                              unlockedAt: now,
                              unlockedBy: seat ?? 'cn',
                              cookCount: 1,
                            };
                          }
                        }
                        return s;
                      })
                    }
                  >
                    解锁 X01-X06 ({FESTIVE_RECIPES.x01.code}…)
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s) => {
                        s.christmas.festiveMaterialStock += 10;
                        return s;
                      })
                    }
                  >
                    节日材料 +10
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        s.christmas.dinner = {
                          id: `dev_dinner_${now}`,
                          seasonId: s.christmas.seasonId,
                          main: { preparedBy: 'cn', preparedAt: now, usedFreeSupply: true },
                          dessertDrink: null,
                          readyAt: null,
                          enjoyedBy: { cn: null, cl: null },
                          completedAt: null,
                        };
                        return s;
                      })
                    }
                  >
                    X06: 仅备主菜
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        s.christmas.dinner = {
                          id: `dev_dinner_${now}`,
                          seasonId: s.christmas.seasonId,
                          main: { preparedBy: 'cn', preparedAt: now, usedFreeSupply: true },
                          dessertDrink: { preparedBy: 'cl', preparedAt: now, usedFreeSupply: true },
                          readyAt: now,
                          enjoyedBy: { cn: null, cl: null },
                          completedAt: null,
                        };
                        return s;
                      })
                    }
                  >
                    X06: 双席就绪
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        s.christmas.dinner = {
                          id: `dev_dinner_${now}`,
                          seasonId: s.christmas.seasonId,
                          main: { preparedBy: 'cn', preparedAt: now, usedFreeSupply: true },
                          dessertDrink: { preparedBy: 'cl', preparedAt: now, usedFreeSupply: true },
                          readyAt: now,
                          enjoyedBy: { cn: now, cl: now },
                          completedAt: now,
                        };
                        return s;
                      })
                    }
                  >
                    X06: 双方已完成
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>圣诞接礼物调试</div>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="number"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    style={{ width: 105, padding: 3 }}
                  />
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      const n = Number.parseInt(seedInput, 10);
                      onSetCatchDebug?.({ forcedSeed: Number.isFinite(n) ? n : 20261225 });
                    }}
                  >
                    固定种子
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => onSetCatchDebug?.({ forcedSeed: null })}
                  >
                    清除种子
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => onSetCatchDebug?.({ showHitboxes: !catchDebugShowHitboxes })}
                  >
                    判定框: {catchDebugShowHitboxes ? '开' : '关'}
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const me: PlayerId = seat ?? 'cn';
                        const partner: PlayerId = me === 'cn' ? 'cl' : 'cn';
                        const runId = `dev_chl_run_${now}`;
                        s.catchGame.challenges.push({
                          id: `dev_chl_${now}`,
                          sourceRunId: runId,
                          challengerSeat: partner,
                          targetSeat: me,
                          seed: 20261225,
                          rulesVersion: CATCH_RULES_VERSION,
                          originScore: 185,
                          originMaxCombo: 7,
                          createdAt: now,
                          response: null,
                        });
                        return s;
                      })
                    }
                  >
                    模拟对方挑战单
                  </button>
                </div>
                <div style={{ fontSize: 10.5, color: '#D8C5AF' }}>
                  规则版本 {CATCH_RULES_VERSION} · 当前固定种子 {catchForcedSeed ?? '随机'} · 判定框 {catchDebugShowHitboxes ? '开' : '关'} · 历史 {V22_CONFIG.catchGame ? (snapshot?.catchGame.history.length ?? 0) : 0} 局
                </div>
              </>
            )}

            {section === 'v221' && snapshot && (
              <>
                <div style={{ fontWeight: 700, color: '#F6C85F' }}>
                  V2.2.1 慢养调试（仅 DEV 可见精确 T 与门槛，不污染正常足迹/统计）
                </div>
                {(() => {
                  const adopted = countAdoptedPets(snapshot);
                  const rule = getCurrentPacingRule(adopted);
                  const lastAt = snapshot.petPacing.lastAdoptionAt;
                  const targetT = rule && lastAt !== null ? lastAt + rule.minIntervalMs : null;
                  const visitor = snapshot.petPacing.activeVisitor;
                  const cands = Object.values(snapshot.petPacing.candidates).filter(Boolean);
                  return (
                    <div style={{ fontSize: 10.5, color: '#D8C5AF', lineHeight: 1.5, background: '#1A1411', padding: 7, borderRadius: 8 }}>
                      <div>已入住: <strong>{adopted}/12</strong> | 当前梯队上限: <strong>{rule ? `Tier ${rule.maxTier} (${rule.minIntervalMs / 3600000}h)` : '已完成'}</strong> | 门槛: <strong>{rule ? (hasBondGatePassed(snapshot, rule) ? '已满足' : `需 ${rule.minBondPetsCount} 只 ≥${rule.minBondThreshold}`) : '无'}</strong></div>
                      <div>上次入住: {lastAt ? new Date(lastAt).toISOString().slice(0, 19).replace('T', ' ') : '未记录'}</div>
                      <div>精确 T: <strong>{targetT ? new Date(targetT).toISOString().slice(0, 19).replace('T', ' ') : '无'}</strong></div>
                      <div>活跃访客: <strong>{visitor ? `${visitor.petId.toUpperCase()} (${visitor.stage}) · attractedBy=${visitor.attractedBy} · CN=${visitor.interactions.cn.count} CL=${visitor.interactions.cl.count}` : '无'}</strong></div>
                      <div>候选队列 ({cands.length}): {cands.length ? cands.map((c) => `${c!.petId.toUpperCase()}(${c!.metBy})`).join(', ') : '空'}</div>
                    </div>
                  );
                })()}

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>时间快进（至踪迹 / 到访 / T）</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      const adopted = countAdoptedPets(snapshot);
                      const rule = getCurrentPacingRule(adopted);
                      const lastAt = snapshot.petPacing.lastAdoptionAt;
                      if (!rule || lastAt === null) return;
                      void setUtcMs(lastAt + rule.minIntervalMs - PET_PACING_CONFIG.traceLeadBeforeReadyMs + 1000);
                    }}
                  >
                    跳至 T-36h (踪迹窗口)
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      const adopted = countAdoptedPets(snapshot);
                      const rule = getCurrentPacingRule(adopted);
                      const lastAt = snapshot.petPacing.lastAdoptionAt;
                      if (!rule || lastAt === null) return;
                      void setUtcMs(lastAt + rule.minIntervalMs - 12 * 3600000 + 1000);
                    }}
                  >
                    跳至 T-12h (到访窗口)
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      const adopted = countAdoptedPets(snapshot);
                      const rule = getCurrentPacingRule(adopted);
                      const lastAt = snapshot.petPacing.lastAdoptionAt;
                      if (!rule || lastAt === null) return;
                      void setUtcMs(lastAt + rule.minIntervalMs + 1000);
                    }}
                  >
                    跳至精确 T
                  </button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(24 * 3600000)}>+24h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(96 * 3600000)}>+96h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(168 * 3600000)}>+168h</button>
                  <button type="button" className="dev-btn" onClick={() => void jumpMs(240 * 3600000)}>+240h</button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>访客状态模拟</div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const targetPet: PetId = s.pets[selectedPet].unlockedAt === null ? selectedPet : 'c03';
                        s.petPacing.activeVisitor = {
                          petId: targetPet,
                          stage: 'trace',
                          metAt: now,
                          attractedBy: seat ?? 'cn',
                          traceStartedAt: now,
                          visitingStartedAt: null,
                          interactions: {
                            cn: { count: 0, firstAt: null, lastAt: null, lastKind: null, kindsUsed: [] },
                            cl: { count: 0, firstAt: null, lastAt: null, lastKind: null, kindsUsed: [] },
                          },
                          readyAt: null,
                          traceHintKind: 'pawprints',
                        };
                        return s;
                      })
                    }
                  >
                    模拟留下踪迹 ({selectedPet.toUpperCase()})
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        if (!s.petPacing.activeVisitor) return s;
                        s.petPacing.activeVisitor.stage = 'visiting';
                        s.petPacing.activeVisitor.traceStartedAt = now - PET_PACING_CONFIG.traceToVisitDelayMs - 1000;
                        s.petPacing.activeVisitor.visitingStartedAt = now;
                        syncPetPacing(s, now);
                        return s;
                      })
                    }
                  >
                    模拟访客到门
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const v = s.petPacing.activeVisitor;
                        if (!v) return s;
                        const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
                        v.stage = v.stage === 'trace' ? 'visiting' : v.stage;
                        v.visitingStartedAt = v.visitingStartedAt ?? now;
                        v.interactions[partner] = {
                          count: Math.max(1, v.interactions[partner].count + 1),
                          firstAt: v.interactions[partner].firstAt ?? now,
                          lastAt: now,
                          lastKind: 'greet',
                          kindsUsed: Array.from(new Set([...v.interactions[partner].kindsUsed, 'greet'])),
                        };
                        syncPetPacing(s, now);
                        return s;
                      })
                    }
                  >
                    模拟对方互动
                  </button>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() =>
                      void mutateSnapshot((s, now) => {
                        const v = s.petPacing.activeVisitor;
                        if (!v) return s;
                        const me: PlayerId = seat ?? 'cn';
                        v.stage = 'ready_to_welcome';
                        v.visitingStartedAt = v.visitingStartedAt ?? now - PET_PACING_CONFIG.soloWelcomeDelayMs;
                        v.interactions[me] = {
                          count: Math.max(1, v.interactions[me].count),
                          firstAt: now - PET_PACING_CONFIG.soloWelcomeDelayMs - 1000,
                          lastAt: now - 1000,
                          lastKind: 'offer_water',
                          kindsUsed: Array.from(new Set([...v.interactions[me].kindsUsed, 'offer_water'])),
                        };
                        v.readyAt = now;
                        return s;
                      })
                    }
                  >
                    模拟 24h 单人兜底就绪
                  </button>
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>亲密度与成长纪念</div>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select value={selectedPet} onChange={(e) => setSelectedPet(e.target.value as PetId)} style={{ padding: 3 }}>
                    {PET_IDS.map((pid) => (
                      <option key={pid} value={pid}>{pid.toUpperCase()}</option>
                    ))}
                  </select>
                  {[0, 20, 40, 60, 80, 99, 100].map((bond) => (
                    <button
                      key={bond}
                      type="button"
                      className="dev-btn"
                      onClick={() =>
                        void mutateSnapshot((s, now) => {
                          s.pets[selectedPet].unlockedAt = s.pets[selectedPet].unlockedAt ?? now;
                          s.pets[selectedPet].bond = bond;
                          s.pets[selectedPet].stage = bond >= 100 ? 2 : 1;
                          syncPetMilestones(s, now);
                          return s;
                        })
                      }
                    >
                      {bond}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {[7, 30, 100, 365].map((days) => (
                    <button
                      key={days}
                      type="button"
                      className="dev-btn"
                      onClick={() =>
                        void mutateSnapshot((s, now) => {
                          s.pets[selectedPet].unlockedAt = now - days * 86400000 - 1000;
                          syncPetMilestones(s, now);
                          return s;
                        })
                      }
                    >
                      模拟到家 {days} 天
                    </button>
                  ))}
                </div>

                <div style={{ fontWeight: 700, color: '#F6C85F', marginTop: 4 }}>12 宠累计条件进度表</div>
                <div style={{ fontSize: 10.2, color: '#D8C5AF', lineHeight: 1.45, background: '#1A1411', padding: 6, borderRadius: 8 }}>
                  {PET_IDS.map((pid) => {
                    const p = computePetConditionProgress(snapshot, pid);
                    const owned = snapshot.pets[pid].unlockedAt !== null;
                    return (
                      <div key={pid}>
                        <strong>{pid.toUpperCase()}</strong> (T{p.tier}): {owned ? `已入住 bond=${snapshot.pets[pid].bond}` : `${p.current}/${p.target} ${p.met ? '✓达标' : '未满'}`}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {section === 'save' && (
              <>
                <div style={{ fontSize: 11.5, color: '#E8D8C3' }}>
                  版本 v{snapshot?.stateVersion ?? 0} · 事件 {snapshot?.events.length ?? 0} 条 · 信物 {snapshot?.collectibles.length ?? 0} 件
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dev-btn"
                    onClick={() => {
                      if (!snapshot) return;
                      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'shared-home-dev-save.json';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    导出测试存档 JSON
                  </button>
                  {!confirmReset ? (
                    <button type="button" className="dev-btn" style={{ background: '#7B3427' }} onClick={() => setConfirmReset(true)}>
                      重置为新手初始状态
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="dev-btn"
                      style={{ background: '#B93822' }}
                      onClick={async () => {
                        resetTimeOverride();
                        store.setDevOverrides({ devForceBothOnline: false, devForcedPetIds: null, devForcedPetPose: null });
                        await store.resetLocalRoom();
                        setConfirmReset(false);
                      }}
                    >
                      确认清空并重置！
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="粘贴测试存档 JSON 以导入..."
                  style={{ width: '100%', background: '#1A1411', color: '#FAF3E3', border: '1px solid #4F3C31', borderRadius: 8, padding: 6 }}
                />
                <button
                  type="button"
                  className="dev-btn"
                  onClick={async () => {
                    try {
                      const parsed = JSON.parse(importText) as RoomSnapshot;
                      if (parsed && parsed.roomId && parsed.inventory) {
                        await store.replaceLocalSnapshot(parsed);
                        setImportText('');
                      }
                    } catch {
                      // ignore malformed dev paste
                    }
                  }}
                >
                  导入 JSON 存档
                </button>
              </>
            )}
          </div>

          <style>{`
            .dev-btn {
              border: 1px solid #6E5240;
              background: #3D2E25;
              color: #FAF3E3;
              border-radius: 8px;
              padding: 4px 8px;
              font-size: 11px;
              cursor: pointer;
            }
            .dev-btn:hover { background: #523E31; }
          `}</style>
        </div>
      )}
    </div>
  );
};

export default DevTimezonePanel;

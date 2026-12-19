import React, { useState } from 'react';
import { ALL_INGREDIENT_IDS } from '@/data/ingredients';
import { PET_IDS } from '@/data/pets';
import { RECIPE_IDS, RECIPES } from '@/data/recipes';
import { MILESTONE_LIST } from '@/data/achievements';
import {
  formatClockTime,
  getNowMs,
  getTimeOverride,
  resetTimeOverride,
  setTimeOverride,
} from '@/services/time/gameClock';
import { forceSpawnTestBasket } from '@/game/baskets/basketEngine';
import { cloneSnapshot, appendRoomEvent } from '@/game/world/initialState';
import { grantMilestoneIfNew } from '@/game/pets/petEngine';
import { leaveMealForPartner, postRoomNote } from '@/game/notes/notesEngine';
import { startRelayCooking } from '@/game/cooking/cookingEngine';
import { syncWorldForTime } from '@/game/care/careEngine';
import { useGameStore } from '@/stores/useGameStore';
import type { PetId, PetPose, PlayerId, RecipeId, RoomSnapshot } from '@/types/game';

/**
 * DEV-ONLY Timezone & Gameplay Debugger (Section 20).
 * Lazy-loaded strictly under `import.meta.env.DEV` so zero debug code ships in production builds.
 */
export const DevTimezonePanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<'time' | 'scene' | 'game' | 'care' | 'save'>('time');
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
                      if (nextOn && seat) {
                        await store.repository.triggerBothOnline(seat, `dev_both_${Date.now()}`, getNowMs());
                        await store.tickClock();
                        store.pushToast(locale === 'es-CL' ? '¿Eh? La casa se entibió… ¡los dos entraron al mismo tiempo!' : '咦，屋里突然变暖了……原来 TA 此刻也推门进来了。', 'celebrate');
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
                        for (const id of RECIPES.d17.ingredients) s.inventory[id] = Math.max(1, s.inventory[id] ?? 0);
                        return startRelayCooking(s, partner, 'd17', `dev_rel_${now}`, now).snapshot;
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
                        s.leftMeals[seat ?? 'cn'] = null;
                        return leaveMealForPartner(s, partner, selectedRecipe, '给你留了一口热乎的，醒来趁热吃呀！', 'stamp_moon', `dev_meal_${now}`, now).snapshot;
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
                        for (const m of MILESTONE_LIST) grantMilestoneIfNew(s, m.id, seat ?? 'cn', `dev_ms_${now}`, now);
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
                        return postRoomNote(s, partner, 'fridge', '今天这边的晚霞超好看，顺手给你贴一朵小红花！', 'stamp_flower', null, `dev_note_${now}`, now).snapshot;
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
                        appendRoomEvent(s, partner, 'rescue_home', `dev_rescue_${now}`, now, {});
                        grantMilestoneIfNew(s, 'first_rescue', partner, `dev_rescue_${now}`, now);
                        return s;
                      })
                    }
                  >
                    模拟对方完成救场
                  </button>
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

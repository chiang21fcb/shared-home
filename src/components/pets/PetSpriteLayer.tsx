import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAssetUrl, getPetPoseMeta, getPetPoseUrl } from '@/data/assets';
import { PETS } from '@/data/pets';
import {
  LARGE_DOG_REF_VISUAL_HEIGHT,
  PET_ANCHORS,
  type PetActivityAnchor,
} from '@/data/sceneLayout';
import { getPetDisplayName, selectActiveRoomPets } from '@/game/pets/petEngine';
import { computeCareStage } from '@/game/care/careEngine';
import type { BubbleId, Locale, PetId, PetPose, PlayerId, RoomSnapshot } from '@/types/game';
import type { WorldTimeSnapshot } from '@/services/time/gameClock';

interface PetRuntimeState {
  petId: PetId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  anchorId: string;
  facingLeft: boolean;
  pose: PetPose;
  walking: boolean;
  happyUntil: number;
  nextDecisionAt: number;
  bubble: { id: BubbleId; key: number } | null;
}

interface PetSpriteLayerProps {
  snapshot: RoomSnapshot;
  worldTime: WorldTimeSnapshot;
  seat: PlayerId;
  locale: Locale;
  forcedPetIds: PetId[] | null;
  forcedPose: PetPose | null;
  onPatPet: (petId: PetId) => void;
  onOpenPetDetail: (petId: PetId) => void;
  /** Feed trigger: briefly switches target pet to happy + bubble_yum */
  lastFedEvent?: { petId: PetId; ts: number } | null;
}

function chooseAnchorForPet(
  petId: PetId,
  occupiedIds: Set<string>,
  preferEntry: boolean,
  preferSleep: boolean
): PetActivityAnchor {
  const def = PETS[petId];
  const isLarge = def.scaleGroup === 'large_dog';
  const isDog = def.species === 'dog';

  const valid = PET_ANCHORS.filter((a) => {
    if (isDog && !a.allowDogs) return false;
    if (isLarge && !a.allowLargeDogs) return false;
    return true;
  });

  const free = valid.filter((a) => !occupiedIds.has(a.id));
  const pool = free.length > 0 ? free : valid;

  if (preferEntry) {
    const entry = pool.find((a) => a.tag === 'entry_rug');
    if (entry) return entry;
  }
  if (preferSleep && def.canSleepOnSofa) {
    const sofa = pool.find((a) => a.sleepPreferred);
    if (sofa) return sofa;
  }

  const preferred = pool.filter((a) => def.preferredAnchors.includes(a.tag));
  const list = preferred.length > 0 ? preferred : pool;
  return list[Math.floor(Math.random() * list.length)] ?? PET_ANCHORS[0];
}

export const PetSpriteLayer: React.FC<PetSpriteLayerProps> = ({
  snapshot,
  worldTime,
  seat,
  locale,
  forcedPetIds,
  forcedPose,
  onPatPet,
  onOpenPetDetail,
  lastFedEvent,
}) => {
  const activePetIds = useMemo(
    () => selectActiveRoomPets(snapshot, worldTime.viewerId, worldTime.epochMs, forcedPetIds),
    [snapshot, worldTime.viewerId, worldTime.epochMs, forcedPetIds]
  );

  const careStage = useMemo(
    () => computeCareStage(snapshot, worldTime.epochMs),
    [snapshot, worldTime.epochMs]
  );

  const [runtimeMap, setRuntimeMap] = useState<Record<string, PetRuntimeState>>({});
  const runtimeRef = useRef<Record<string, PetRuntimeState>>({});
  runtimeRef.current = runtimeMap;

  // Initialize / sync active pet set without resetting existing pets' smooth positions
  useEffect(() => {
    setRuntimeMap((prev) => {
      const next: Record<string, PetRuntimeState> = {};
      const occupied = new Set<string>();
      for (const id of activePetIds) {
        if (prev[id]) {
          occupied.add(prev[id].anchorId);
        }
      }
      const now = Date.now();
      for (const id of activePetIds) {
        if (prev[id]) {
          next[id] = prev[id];
          continue;
        }
        const def = PETS[id];
        const wantsSleep =
          (id === 'c05' && worldTime.viewer.isDaylight) ||
          (def.species === 'cat' && !worldTime.viewer.isDaylight && Math.random() < 0.45);
        const anchor = chooseAnchorForPet(
          id,
          occupied,
          careStage !== 'cozy' && id === 'g01',
          wantsSleep
        );
        occupied.add(anchor.id);
        next[id] = {
          petId: id,
          x: anchor.x,
          y: anchor.y,
          targetX: anchor.x,
          targetY: anchor.y,
          anchorId: anchor.id,
          facingLeft: anchor.x > 720,
          pose: wantsSleep ? 'sleep' : 'idle',
          walking: false,
          happyUntil: 0,
          nextDecisionAt: now + 3500 + Math.random() * 5500,
          bubble: wantsSleep ? { id: 'bubble_zzz', key: now } : null,
        };
      }
      return next;
    });
  }, [activePetIds, careStage, worldTime.viewer.isDaylight]);

  // React to feed events with happy pose + bubble_yum!
  useEffect(() => {
    if (!lastFedEvent) return;
    setRuntimeMap((prev) => {
      const cur = prev[lastFedEvent.petId];
      if (!cur) return prev;
      return {
        ...prev,
        [lastFedEvent.petId]: {
          ...cur,
          pose: 'happy',
          walking: false,
          happyUntil: Date.now() + 2800,
          bubble: { id: 'bubble_yum', key: lastFedEvent.ts },
        },
      };
    });
  }, [lastFedEvent]);

  // Gentle autonomous behavior ticker (pauses when tab is hidden or prefers-reduced-motion!)
  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const curMap = runtimeRef.current;
      const keys = Object.keys(curMap);
      if (keys.length === 0) return;

      let changed = false;
      const next: Record<string, PetRuntimeState> = { ...curMap };
      const occupied = new Set(keys.map((k) => curMap[k].anchorId));

      for (const id of keys) {
        const p = { ...curMap[id] };
        const def = PETS[p.petId];

        // Return from temporary happy state back to idle
        if (p.happyUntil > 0 && now >= p.happyUntil) {
          p.happyUntil = 0;
          p.pose = 'idle';
          changed = true;
        }

        // Advance walking position smoothly (step every 100ms, CSS transition glides cleanly between hops!)
        if (p.walking) {
          const dx = p.targetX - p.x;
          const dy = p.targetY - p.y;
          const dist = Math.hypot(dx, dy);
          const step = def.walkSpeedPxPerSec * 0.12;
          if (dist <= step + 2) {
            p.x = p.targetX;
            p.y = p.targetY;
            p.walking = false;
            p.nextDecisionAt = now + 4500 + Math.random() * 6500;
            // Occasionally emit gentle bubble on arrival
            if (careStage !== 'cozy' && Math.random() < 0.45) {
              p.bubble = { id: 'bubble_miss', key: now };
            }
          } else {
            p.x += (dx / dist) * step;
            p.y += (dy / dist) * step;
          }
          changed = true;
          next[id] = p;
          continue;
        }

        // Idle / Sleep autonomous decision
        if (p.happyUntil === 0 && now >= p.nextDecisionAt) {
          const roll = Math.random();
          if (p.pose === 'sleep') {
            if (roll < 0.35) {
              // Wake up softly
              p.pose = 'idle';
              p.nextDecisionAt = now + 4000 + Math.random() * 4000;
            } else {
              // Keep sleeping, emit soft Zzz bubble
              p.bubble = { id: 'bubble_zzz', key: now };
              p.nextDecisionAt = now + 5000 + Math.random() * 5000;
            }
          } else if (roll < 0.24) {
            // Take a cozy nap
            p.pose = 'sleep';
            p.bubble = { id: 'bubble_zzz', key: now };
            p.nextDecisionAt = now + 6500 + Math.random() * 6500;
          } else if (roll < 0.72) {
            // Stroll to a new reachable anchor (avoiding furniture & crowding!)
            occupied.delete(p.anchorId);
            const dest = chooseAnchorForPet(
              p.petId,
              occupied,
              careStage !== 'cozy' && Math.random() < 0.55,
              false
            );
            occupied.add(dest.id);
            if (dest.id !== p.anchorId && Math.hypot(dest.x - p.x, dest.y - p.y) > 20) {
              p.anchorId = dest.id;
              p.targetX = dest.x;
              p.targetY = dest.y;
              p.facingLeft = dest.x < p.x;
              p.walking = true;
              p.pose = 'idle';
            } else {
              p.nextDecisionAt = now + 3500 + Math.random() * 4500;
            }
          } else {
            // Gentle idle emotion bubble
            if (careStage !== 'cozy') {
              p.bubble = { id: 'bubble_miss', key: now };
            } else if (snapshot.attractingDish && Math.random() < 0.5) {
              p.bubble = { id: 'bubble_yum', key: now };
            }
            p.nextDecisionAt = now + 4000 + Math.random() * 5000;
          }
          changed = true;
          next[id] = p;
        }
      }

      if (changed) {
        setRuntimeMap(next);
      }
    }, 120);

    return () => window.clearInterval(timer);
  }, [careStage, snapshot.attractingDish]);

  const unreadCollarPetIds = useMemo(() => {
    const setIds = new Set<PetId>();
    for (const n of snapshot.notes) {
      if (n.type === 'collar' && n.petId && n.receiver === seat && n.readAt === null) {
        setIds.add(n.petId);
      }
    }
    return setIds;
  }, [snapshot.notes, seat]);

  const handleTapPet = (petId: PetId) => {
    const now = Date.now();
    setRuntimeMap((prev) => {
      const cur = prev[petId];
      if (!cur) return prev;
      return {
        ...prev,
        [petId]: {
          ...cur,
          pose: 'happy',
          walking: false,
          happyUntil: now + 2200,
          bubble: { id: 'bubble_heart', key: now },
        },
      };
    });
    onPatPet(petId);
  };

  return (
    <div className="scene-layer" style={{ pointerEvents: 'none' }}>
      {activePetIds.map((petId, idx) => {
        const st = runtimeMap[petId];
        if (!st) return null;

        const def = PETS[petId];
        const pose: PetPose = forcedPose ?? st.pose;
        const poseMeta = getPetPoseMeta(petId, pose);
        const canvasPx = LARGE_DOG_REF_VISUAL_HEIGHT * (poseMeta.canvasHeightMultiplier ?? 1);
        const anchorOffsetX = canvasPx * poseMeta.anchorX;
        const anchorOffsetY = canvasPx * poseMeta.anchorY;
        const shadowW = LARGE_DOG_REF_VISUAL_HEIGHT * (poseMeta.effectiveVisualWidth ?? 0.6) * 0.76;

        const hasUnreadCollar = unreadCollarPetIds.has(petId);
        const displayName = getPetDisplayName(petId, snapshot, locale);

        const animClass = st.walking
          ? 'pet-walk-anim'
          : pose === 'happy'
            ? 'pet-happy-anim'
            : pose === 'sleep'
              ? 'pet-sleep-anim'
              : 'pet-idle-anim';

        return (
          <div
            key={petId}
            style={{
              position: 'absolute',
              left: st.x,
              top: st.y,
              zIndex: Math.round(st.y),
              transition: st.walking ? 'left 0.13s linear, top 0.13s linear' : 'none',
              pointerEvents: 'none',
            }}
          >
            {/* Dynamic soft elliptical ground shadow right under feet */}
            <div
              style={{
                position: 'absolute',
                left: -shadowW / 2,
                top: -8,
                width: shadowW,
                height: 16,
                borderRadius: '50%',
                background:
                  'radial-gradient(ellipse at center, rgba(64, 42, 26, 0.32) 0%, rgba(64, 42, 26, 0.08) 58%, rgba(64, 42, 26, 0) 76%)',
                transform: st.walking ? 'scale(0.84)' : 'scale(1)',
                transition: 'transform 0.2s ease',
              }}
            />

            {/* Pet interactive hitbox anchored precisely at foot baseline */}
            <button
              type="button"
              className="pet-tap-btn"
              data-pet-id={petId}
              aria-label={displayName}
              onClick={() => handleTapPet(petId)}
              onDoubleClick={() => onOpenPetDetail(petId)}
              style={{
                position: 'absolute',
                left: -anchorOffsetX,
                top: -anchorOffsetY,
                width: canvasPx,
                height: canvasPx,
                padding: 0,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                pointerEvents: 'auto',
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  transform: st.facingLeft ? 'scaleX(-1)' : 'scaleX(1)',
                  transition: 'transform 0.22s ease',
                }}
              >
                <img
                  src={getPetPoseUrl(petId, pose)}
                  alt={displayName}
                  draggable={false}
                  className={animClass}
                  style={
                    {
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      display: 'block',
                      '--breath-sec': `${def.breathCycleSec}s`,
                      '--breath-delay': `${-(idx * 0.75).toFixed(2)}s`,
                      '--waddle-deg': `${def.waddleTiltDeg}deg`,
                    } as React.CSSProperties
                  }
                />
              </div>

              {/* Floating emotion bubble (bubble_heart / zzz / miss / yum) */}
              {st.bubble && (
                <img
                  key={st.bubble.key}
                  src={getAssetUrl(st.bubble.id)}
                  alt=""
                  className="pet-bubble"
                  style={{
                    top: Math.max(0, poseMeta.visibleBoundingBox.y * (canvasPx / 512) - 24),
                  }}
                />
              )}

              {/* Collar note little envelope indicator when partner left a secret note! */}
              {hasUnreadCollar && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenPetDetail(petId);
                  }}
                  title={locale === 'es-CL' ? '¡Tiene un papelito en su collar!' : '项圈上有 TA 留的小纸条'}
                  style={{
                    position: 'absolute',
                    right: '14%',
                    top: '22%',
                    background: '#FFF2C8',
                    border: '1.3px solid #5C4332',
                    borderRadius: 999,
                    padding: '1px 5px',
                    fontSize: 10,
                    fontWeight: 700,
                    color: '#4A3528',
                    boxShadow: '0 2px 6px rgba(74,53,40,0.22)',
                    animation: 'gentlePulse 2s ease-in-out infinite',
                  }}
                >
                  ✉
                </span>
              )}
            </button>

            {/* Small warm pet nameplate pill (tap to open pet notebook / collar note / rename) */}
            <button
              type="button"
              onClick={() => onOpenPetDetail(petId)}
              style={{
                position: 'absolute',
                left: 0,
                top: 4,
                transform: 'translateX(-50%)',
                background: 'rgba(250, 243, 227, 0.86)',
                border: '1px solid rgba(92, 67, 50, 0.38)',
                borderRadius: 999,
                padding: '1px 7px',
                fontSize: 10,
                fontWeight: 600,
                color: '#4A3528',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                pointerEvents: 'auto',
                boxShadow: '0 1px 4px rgba(74,53,40,0.12)',
              }}
            >
              {displayName}
            </button>
          </div>
        );
      })}
    </div>
  );
};

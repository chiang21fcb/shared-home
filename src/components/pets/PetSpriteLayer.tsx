import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { PETS } from '@/data/pets';
import {
  PET_ANCHORS,
  PLUSH_ATTRACT_POINT,
  type PetActivityAnchor,
} from '@/data/sceneLayout';
import { PetRig } from '@/components/pets/PetRig';
import { computePetCanvasPx, getPetPoseAnchor } from '@/game/pets/petRig';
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

const VISITOR_KEEPOUT_CENTER = { x: 562, y: 584 };
const VISITOR_KEEPOUT_RADIUS = 135;

function isNearDoorwayVisitor(x: number, y: number): boolean {
  return Math.hypot(x - VISITOR_KEEPOUT_CENTER.x, y - VISITOR_KEEPOUT_CENTER.y) < VISITOR_KEEPOUT_RADIUS;
}

function chooseAnchorForPet(
  petId: PetId,
  occupiedIds: Set<string>,
  preferEntry: boolean,
  preferSleep: boolean,
  avoidDoorwayVisitor = false
): PetActivityAnchor {
  const def = PETS[petId];
  const isLarge = def.scaleGroup === 'large_dog';
  const isDog = def.species === 'dog';

  const baseValid = PET_ANCHORS.filter((a) => {
    if (isDog && !a.allowDogs) return false;
    if (isLarge && !a.allowLargeDogs) return false;
    return true;
  });

  const visitorClear = avoidDoorwayVisitor
    ? baseValid.filter((a) => !isNearDoorwayVisitor(a.x, a.y))
    : baseValid;
  const valid = visitorClear.length > 0 ? visitorClear : baseValid;

  const free = valid.filter((a) => !occupiedIds.has(a.id));
  const pool = free.length > 0 ? free : valid;

  if (preferEntry && !avoidDoorwayVisitor) {
    const entry = pool.find((a) => a.tag === 'entry_rug');
    if (entry) return entry;
  }
  if (preferSleep && def.canSleepOnSofa) {
    const sofa = pool.find((a) => a.sleepPreferred);
    if (sofa) return sofa;
  }

  const preferred = pool.filter((a) => def.preferredAnchors.includes(a.tag));
  const list = preferred.length > 0 ? preferred : pool;
  return list[Math.floor(Math.random() * list.length)] ?? valid[0] ?? PET_ANCHORS[0];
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
  const activePetIds = useMemo(() => {
    const visitorPetId = snapshot.petPacing?.activeVisitor?.petId ?? null;
    const raw = selectActiveRoomPets(
      snapshot,
      worldTime.viewerId,
      worldTime.epochMs,
      forcedPetIds
    );
    // V2.2.1 defensive guard: never mix active doorway visitor into adopted pet rotation.
    const adoptedOnly = raw.filter(
      (id) => snapshot.pets[id]?.unlockedAt !== null && id !== visitorPetId
    );
    // Never leave the house completely empty if at least one adopted pet exists.
    if (adoptedOnly.length === 0 && !forcedPetIds) {
      const firstAdopted = (Object.keys(snapshot.pets) as PetId[]).find(
        (id) => snapshot.pets[id]?.unlockedAt !== null
      );
      if (firstAdopted) return [firstAdopted];
    }
    return adoptedOnly;
  }, [snapshot, worldTime.viewerId, worldTime.epochMs, forcedPetIds]);

  const careStage = useMemo(
    () => computeCareStage(snapshot, worldTime.epochMs),
    [snapshot, worldTime.epochMs]
  );

  // Keep doorway clear for real mouse/touch taps whenever a visitor pet is standing by the door.
  const hasDoorwayVisitor = useMemo(() => {
    const v = snapshot.petPacing?.activeVisitor ?? null;
    if (!v) return false;
    if (snapshot.pets[v.petId]?.unlockedAt !== null) return false;
    return v.stage === 'visiting' || v.stage === 'ready_to_welcome';
  }, [snapshot.petPacing, snapshot.pets]);

  // V2.2: gentle attraction toward the golden plush when placed in the room.
  const isPlushPlaced = useMemo(
    () =>
      Object.values(snapshot.goods?.slots ?? {}).some(
        (slot) => slot.goodId === 'home_golden_plush'
      ),
    [snapshot.goods]
  );
  const plushAttractedPetId = useMemo(() => {
    if (!isPlushPlaced) return null;
    const plush = snapshot.goods?.goldenPlush;
    if (!plush?.attractedPetId || !plush.attractedUntil) return null;
    if (plush.attractedUntil <= worldTime.epochMs) return null;
    return plush.attractedPetId as PetId;
  }, [isPlushPlaced, snapshot.goods, worldTime.epochMs]);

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
      for (const petId of activePetIds) {
        if (prev[petId]) {
          next[petId] = prev[petId];
          continue;
        }
        const def = PETS[petId];
        const prog = snapshot.pets[petId];
        const isNewlyWelcomed =
          prog?.unlockedAt !== null && worldTime.epochMs - prog.unlockedAt < 72 * 3600_000;
        const bond = prog?.bond ?? 0;
        const wantsSleep =
          !isNewlyWelcomed &&
          ((petId === 'c05' && worldTime.viewer.isDaylight) ||
            (def.species === 'cat' && !worldTime.viewer.isDaylight && Math.random() < 0.45));
        const anchor = chooseAnchorForPet(
          petId,
          occupied,
          careStage !== 'cozy' && petId === 'g01',
          wantsSleep,
          hasDoorwayVisitor
        );
        occupied.add(anchor.id);
        next[petId] = {
          petId,
          x: anchor.x,
          y: anchor.y,
          targetX: anchor.x,
          targetY: anchor.y,
          anchorId: anchor.id,
          facingLeft: anchor.x > 720,
          pose: wantsSleep ? 'sleep' : isNewlyWelcomed ? 'happy' : 'idle',
          walking: false,
          happyUntil: isNewlyWelcomed ? now + 3200 : 0,
          nextDecisionAt: now + 3500 + Math.random() * 5500,
          bubble: wantsSleep
            ? { id: 'bubble_zzz', key: now }
            : isNewlyWelcomed || bond >= 80
              ? { id: 'bubble_heart', key: now }
              : null,
        };
      }
      return next;
    });
  }, [activePetIds, careStage, worldTime.viewer.isDaylight, hasDoorwayVisitor]);

  // Gently relocate any adopted pet standing inside the doorway visitor keep-out zone.
  useEffect(() => {
    if (!hasDoorwayVisitor) return;
    setRuntimeMap((prev) => {
      const keys = Object.keys(prev);
      const occupied = new Set(keys.map((k) => prev[k].anchorId));
      let changed = false;
      const next: Record<string, PetRuntimeState> = { ...prev };
      for (const id of keys) {
        const cur = prev[id];
        if (!isNearDoorwayVisitor(cur.x, cur.y) && !isNearDoorwayVisitor(cur.targetX, cur.targetY)) {
          continue;
        }
        occupied.delete(cur.anchorId);
        const safe = chooseAnchorForPet(cur.petId, occupied, false, cur.pose === 'sleep', true);
        occupied.add(safe.id);
        next[id] = {
          ...cur,
          x: safe.x,
          y: safe.y,
          targetX: safe.x,
          targetY: safe.y,
          anchorId: safe.id,
          facingLeft: safe.x > 720,
          walking: false,
        };
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [hasDoorwayVisitor]);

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

  // Gently guide the attracted pet beside the golden plush when hugged.
  useEffect(() => {
    if (!plushAttractedPetId) return;
    setRuntimeMap((prev) => {
      const cur = prev[plushAttractedPetId];
      if (!cur) return prev;
      const dist = Math.hypot(PLUSH_ATTRACT_POINT.x - cur.x, PLUSH_ATTRACT_POINT.y - cur.y);
      if (dist <= 18) return prev;
      return {
        ...prev,
        [plushAttractedPetId]: {
          ...cur,
          targetX: PLUSH_ATTRACT_POINT.x,
          targetY: PLUSH_ATTRACT_POINT.y,
          facingLeft: PLUSH_ATTRACT_POINT.x < cur.x,
          walking: true,
          pose: 'happy',
          happyUntil: Date.now() + 2600,
          bubble: { id: 'bubble_heart', key: Date.now() },
        },
      };
    });
  }, [plushAttractedPetId]);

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
        const bond = snapshot.pets[p.petId]?.bond ?? 0;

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
            // Stay near the golden plush while gently attracted
            if (plushAttractedPetId === p.petId) {
              const distToPlush = Math.hypot(
                PLUSH_ATTRACT_POINT.x - p.x,
                PLUSH_ATTRACT_POINT.y - p.y
              );
              if (distToPlush > 24) {
                p.targetX = PLUSH_ATTRACT_POINT.x;
                p.targetY = PLUSH_ATTRACT_POINT.y;
                p.facingLeft = PLUSH_ATTRACT_POINT.x < p.x;
                p.walking = true;
                p.pose = 'idle';
              } else {
                p.bubble = { id: 'bubble_heart', key: now };
                p.nextDecisionAt = now + 5000 + Math.random() * 4500;
              }
              changed = true;
              next[id] = p;
              continue;
            }
            // Stroll to a new reachable anchor (bond 40-59 subtly prefers cozy favorite spots!)
            occupied.delete(p.anchorId);
            const dest = chooseAnchorForPet(
              p.petId,
              occupied,
              careStage !== 'cozy' && Math.random() < 0.55,
              false,
              hasDoorwayVisitor
            );
            const staysNearFavorite =
              bond >= 40 &&
              bond < 60 &&
              def.preferredAnchors.includes(
                (PET_ANCHORS.find((a) => a.id === p.anchorId)?.tag ?? 'living_rug')
              ) &&
              Math.random() < 0.4;
            if (staysNearFavorite) {
              occupied.add(p.anchorId);
              p.nextDecisionAt = now + 4500 + Math.random() * 4500;
              changed = true;
              next[id] = p;
              continue;
            }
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
            // Gentle idle emotion bubble (bond 80+ greets warmly!)
            if (careStage !== 'cozy') {
              p.bubble = { id: 'bubble_miss', key: now };
            } else if (bond >= 80 && Math.random() < 0.55) {
              p.bubble = { id: 'bubble_heart', key: now };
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
  }, [careStage, snapshot.attractingDish, snapshot.pets, plushAttractedPetId, hasDoorwayVisitor]);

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
        const poseAnchor = getPetPoseAnchor(petId, pose);
        const canvasPx = computePetCanvasPx(petId, pose);
        const anchorOffsetX = canvasPx * poseAnchor.groundAnchor.norm.x;
        const anchorOffsetY = canvasPx * poseAnchor.groundAnchor.norm.y;
        const shadowW = canvasPx * (poseAnchor.visibleBoundingBox.width / 512) * 0.78;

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
            data-pet-root={petId}
            data-pet-x={st.x}
            data-pet-y={st.y}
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
                <div
                  className={animClass}
                  style={
                    {
                      width: '100%',
                      height: '100%',
                      '--breath-sec': `${def.breathCycleSec}s`,
                      '--breath-delay': `${-(idx * 0.75).toFixed(2)}s`,
                      '--waddle-deg': `${def.waddleTiltDeg}deg`,
                    } as React.CSSProperties
                  }
                >
                  <PetRig
                    petId={petId}
                    pose={pose}
                    alt={displayName}
                  />
                </div>
              </div>

              {/* Floating emotion bubble (bubble_heart / zzz / miss / yum) */}
              {st.bubble && (
                <img
                  key={st.bubble.key}
                  src={getAssetUrl(st.bubble.id)}
                  alt=""
                  className="pet-bubble"
                  style={{
                    top: Math.max(0, poseAnchor.visibleBoundingBox.y * (canvasPx / 512) - 24),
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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { SCENE_HEIGHT, SCENE_WIDTH } from '@/data/sceneLayout';
import { WindowSkyLayer } from '@/components/room/WindowSkyLayer';
import { DualWallClocks } from '@/components/room/DualWallClocks';
import { RoomAmbientLighting } from '@/components/room/RoomAmbientLighting';
import { ScenePropsLayer } from '@/components/room/ScenePropsLayer';
import { PetSpriteLayer } from '@/components/pets/PetSpriteLayer';
import type { Locale, PetId, PetPose, PlaceableGoodId, PlayerId, RoomSnapshot } from '@/types/game';
import type { WorldTimeSnapshot } from '@/services/time/gameClock';
import { STORAGE_KEYS } from '@/services/runtime/offlineEntry';

export interface CameraControlApi {
  resetToDefault: () => void;
  fitOverview: () => void;
  /** Smoothly focus a 1344x756 scene point; pointer/wheel input cancels the motion immediately. */
  focusPoint: (x: number, y: number, scale?: number) => void;
  /** Centre the camera on a live pet while leaving the click/pat hitbox interactive. */
  focusPet: (petId: PetId, scale?: number) => void;
}

interface Floor1SceneProps {
  snapshot: RoomSnapshot;
  worldTime: WorldTimeSnapshot;
  seat: PlayerId;
  locale: Locale;
  bothOnline: boolean;
  mailboxPopping: boolean;
  hasUnreadDiary: boolean;
  showGuidePlaques: boolean;
  entryPackCount: number;
  mailboxPackCount: number;
  forcedPetIds: PetId[] | null;
  forcedPetPose: PetPose | null;
  lastFedEvent: { petId: PetId; ts: number } | null;
  cameraApiRef: React.MutableRefObject<CameraControlApi | null>;
  onOpenClocks: () => void;
  onOpenHooks: () => void;
  onOpenBaskets: () => void;
  onOpenFridge: () => void;
  onOpenKitchen: () => void;
  onOpenRelay: () => void;
  onOpenCloche: (recipient: PlayerId) => void;
  onOpenTimeline?: () => void;
  hasPartnerReply?: boolean;
  onOpenGoods?: () => void;
  onInteractGood?: (goodId: PlaceableGoodId) => void;
  onOpenChristmas?: (tab?: 'tree' | 'gifts' | 'stockings' | 'kitchen' | 'album' | 'eggs') => void;
  onOpenCatchGame?: () => void;
  onOpenVisitor?: () => void;
  onOpenMailbox: () => void;
  onOpenPacks: () => void;
  onOpenCabinet: () => void;
  onOpenPawNote: () => void;
  onClickHerbs: () => void;
  onCleanDust: (dustId: string) => void;
  onPatPet: (petId: PetId) => void;
  onOpenPetDetail: (petId: PetId) => void;
  onClickFutureSpace: (spaceId: 'floor2' | 'backyard') => void;
}

interface CameraState {
  scale: number;
  tx: number;
  ty: number;
}

function clampCamera(cam: CameraState, vpW: number, vpH: number): CameraState {
  const minScale = Math.min(vpW / SCENE_WIDTH, vpH / SCENE_HEIGHT) * 0.96;
  const maxScale = Math.max(2.2, (vpH / SCENE_HEIGHT) * 2.1);
  const scale = Math.max(minScale, Math.min(maxScale, cam.scale));

  const scaledW = SCENE_WIDTH * scale;
  const scaledH = SCENE_HEIGHT * scale;

  let tx = cam.tx;
  let ty = cam.ty;

  if (scaledW <= vpW) {
    tx = (vpW - scaledW) / 2;
  } else {
    const minTx = vpW - scaledW;
    tx = Math.min(0, Math.max(minTx, tx));
  }

  if (scaledH <= vpH) {
    ty = (vpH - scaledH) / 2;
  } else {
    const minTy = vpH - scaledH;
    ty = Math.min(0, Math.max(minTy, ty));
  }

  return { scale, tx, ty };
}

/**
 * Computes the comfortable default camera:
 * - Desktop / landscape: fits the complete 1344x756 1F room cleanly in view.
 * - Mobile portrait: zooms to legible room height (~78% viewport height) focused on
 *   the dining table & entryway (scene x ≈ 715) so pets & objects are easy to tap!
 */
function computeDefaultCamera(vpW: number, vpH: number): CameraState {
  const isPortraitMobile = vpW < 768 && vpH > vpW;
  if (isPortraitMobile) {
    // Frame roughly ~65% of the room height so floor, pets, dining table & hooks are crisp & big
    const targetScale = Math.max((vpH * 0.76) / SCENE_HEIGHT, (vpW * 2.05) / SCENE_WIDTH);
    const focusX = 800;
    const focusY = 480;
    return clampCamera(
      {
        scale: targetScale,
        tx: vpW / 2 - focusX * targetScale,
        ty: vpH / 2 - focusY * targetScale,
      },
      vpW,
      vpH
    );
  }

  const fitScale = Math.min((vpW - 24) / SCENE_WIDTH, (vpH - 24) / SCENE_HEIGHT);
  return clampCamera(
    {
      scale: fitScale,
      tx: (vpW - SCENE_WIDTH * fitScale) / 2,
      ty: (vpH - SCENE_HEIGHT * fitScale) / 2,
    },
    vpW,
    vpH
  );
}

function computeOverviewCamera(vpW: number, vpH: number): CameraState {
  const fitScale = Math.min((vpW - 12) / SCENE_WIDTH, (vpH - 12) / SCENE_HEIGHT);
  return clampCamera(
    {
      scale: fitScale,
      tx: (vpW - SCENE_WIDTH * fitScale) / 2,
      ty: (vpH - SCENE_HEIGHT * fitScale) / 2,
    },
    vpW,
    vpH
  );
}

export const Floor1Scene: React.FC<Floor1SceneProps> = ({
  snapshot,
  worldTime,
  seat,
  locale,
  bothOnline,
  mailboxPopping,
  hasUnreadDiary,
  showGuidePlaques,
  entryPackCount,
  mailboxPackCount,
  forcedPetIds,
  forcedPetPose,
  lastFedEvent,
  cameraApiRef,
  onOpenClocks,
  onOpenHooks,
  onOpenBaskets,
  onOpenFridge,
  onOpenKitchen,
  onOpenRelay,
  onOpenCloche,
  onOpenTimeline,
  hasPartnerReply = false,
  onOpenGoods,
  onInteractGood,
  onOpenChristmas,
  onOpenCatchGame,
  onOpenVisitor,
  onOpenMailbox,
  onOpenPacks,
  onOpenCabinet,
  onOpenPawNote,
  onClickHerbs,
  onCleanDust,
  onPatPet,
  onOpenPetDetail,
  onClickFutureSpace,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [camera, setCamera] = useState<CameraState>({ scale: 1, tx: 0, ty: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragOriginRef = useRef<{
    x: number;
    y: number;
    tx: number;
    ty: number;
    moved: boolean;
  } | null>(null);
  const pinchOriginRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    scale: number;
    tx: number;
    ty: number;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const focusAnimRef = useRef<number | null>(null);
  const cameraRef = useRef<CameraState>(camera);
  cameraRef.current = camera;

  const cancelFocusAnimation = useCallback(() => {
    if (focusAnimRef.current !== null) {
      cancelAnimationFrame(focusAnimRef.current);
      focusAnimRef.current = null;
    }
  }, []);

  const resetToDefault = useCallback(() => {
    cancelFocusAnimation();
    const el = viewportRef.current;
    if (!el) return;
    const next = computeDefaultCamera(el.clientWidth, el.clientHeight);
    setCamera(next);
    sessionStorage.setItem(STORAGE_KEYS.camera, JSON.stringify(next));
  }, [cancelFocusAnimation]);

  const fitOverview = useCallback(() => {
    cancelFocusAnimation();
    const el = viewportRef.current;
    if (!el) return;
    const next = computeOverviewCamera(el.clientWidth, el.clientHeight);
    setCamera(next);
  }, [cancelFocusAnimation]);

  const focusPoint = useCallback(
    (worldX: number, worldY: number, scale?: number) => {
      cancelFocusAnimation();
      const el = viewportRef.current;
      if (!el) return;
      const targetScale = scale ?? Math.max(cameraRef.current.scale, 1.25);
      const target = clampCamera(
        {
          scale: targetScale,
          tx: el.clientWidth / 2 - worldX * targetScale,
          ty: el.clientHeight / 2 - worldY * targetScale,
        },
        el.clientWidth,
        el.clientHeight
      );
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        setCamera(target);
        sessionStorage.setItem(STORAGE_KEYS.camera, JSON.stringify(target));
        return;
      }
      const from = { ...cameraRef.current };
      const start = performance.now();
      const duration = 360;
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const next = {
          scale: from.scale + (target.scale - from.scale) * eased,
          tx: from.tx + (target.tx - from.tx) * eased,
          ty: from.ty + (target.ty - from.ty) * eased,
        };
        setCamera(next);
        if (progress < 1) {
          focusAnimRef.current = requestAnimationFrame(tick);
        } else {
          focusAnimRef.current = null;
          sessionStorage.setItem(STORAGE_KEYS.camera, JSON.stringify(target));
        }
      };
      focusAnimRef.current = requestAnimationFrame(tick);
    },
    [cancelFocusAnimation]
  );

  const focusPet = useCallback(
    (petId: PetId, scale?: number) => {
      let attempts = 0;
      const attempt = () => {
        const el = document.querySelector(`[data-pet-root="${petId}"]`) as HTMLElement | null;
        if (!el) {
          attempts += 1;
          if (attempts <= 15) window.setTimeout(attempt, 100);
          return;
        }
        const x = Number(el.dataset.petX);
        const y = Number(el.dataset.petY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        focusPoint(x, Math.max(150, y - 44), scale ?? 1.35);
      };
      attempt();
    },
    [focusPoint]
  );

  useEffect(() => {
    cameraApiRef.current = { resetToDefault, fitOverview, focusPoint, focusPet };
    return () => {
      cancelFocusAnimation();
      cameraApiRef.current = null;
    };
  }, [cameraApiRef, resetToDefault, fitOverview, focusPoint, focusPet, cancelFocusAnimation]);

  // Initialize camera & handle window resize cleanly without drift
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const savedRaw = sessionStorage.getItem(STORAGE_KEYS.camera);
    if (savedRaw) {
      try {
        const parsed = JSON.parse(savedRaw) as CameraState;
        if (typeof parsed.scale === 'number') {
          setCamera(clampCamera(parsed, el.clientWidth, el.clientHeight));
        } else {
          setCamera(computeDefaultCamera(el.clientWidth, el.clientHeight));
        }
      } catch {
        setCamera(computeDefaultCamera(el.clientWidth, el.clientHeight));
      }
    } else {
      setCamera(computeDefaultCamera(el.clientWidth, el.clientHeight));
    }

    let prevIsPortraitMobile = el.clientWidth < 768 && el.clientHeight > el.clientWidth;

    const onResize = () => {
      const nextIsPortraitMobile = el.clientWidth < 768 && el.clientHeight > el.clientWidth;
      const crossedMode = nextIsPortraitMobile !== prevIsPortraitMobile;
      prevIsPortraitMobile = nextIsPortraitMobile;
      setCamera((prev) => {
        const isDesktop = el.clientWidth >= 768;
        if (isDesktop || crossedMode) {
          return computeDefaultCamera(el.clientWidth, el.clientHeight);
        }
        return clampCamera(prev, el.clientWidth, el.clientHeight);
      });
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Mouse wheel smooth zoom centered on cursor
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = viewportRef.current;
    if (!el) return;
    cancelFocusAnimation();
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;

    setCamera((prev) => {
      const nextScale = prev.scale * factor;
      const worldX = (cx - prev.tx) / prev.scale;
      const worldY = (cy - prev.ty) / prev.scale;
      const unclamped: CameraState = {
        scale: nextScale,
        tx: cx - worldX * nextScale,
        ty: cy - worldY * nextScale,
      };
      const clamped = clampCamera(unclamped, el.clientWidth, el.clientHeight);
      sessionStorage.setItem(STORAGE_KEYS.camera, JSON.stringify(clamped));
      return clamped;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current;
    if (!el) return;
    cancelFocusAnimation();
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        tx: camera.tx,
        ty: camera.ty,
        moved: false,
      };
      pinchOriginRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = el.getBoundingClientRect();
      pinchOriginRef.current = {
        dist: Math.max(dist, 10),
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        scale: camera.scale,
        tx: camera.tx,
        ty: camera.ty,
      };
      dragOriginRef.current = null;
      suppressClickUntilRef.current = Date.now() + 260;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current;
    if (!el || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchOriginRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const po = pinchOriginRef.current;
      const ratio = dist / po.dist;
      const nextScale = po.scale * ratio;
      const worldX = (po.midX - po.tx) / po.scale;
      const worldY = (po.midY - po.ty) / po.scale;
      const clamped = clampCamera(
        {
          scale: nextScale,
          tx: po.midX - worldX * nextScale,
          ty: po.midY - worldY * nextScale,
        },
        el.clientWidth,
        el.clientHeight
      );
      setCamera(clamped);
      suppressClickUntilRef.current = Date.now() + 260;
      return;
    }

    const drag = dragOriginRef.current;
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 10) {
        drag.moved = true;
        setIsDragging(true);
        el.setPointerCapture?.(e.pointerId);
      }
      if (drag.moved) {
        const clamped = clampCamera(
          { scale: camera.scale, tx: drag.tx + dx, ty: drag.ty + dy },
          el.clientWidth,
          el.clientHeight
        );
        setCamera(clamped);
      }
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (dragOriginRef.current?.moved) {
      suppressClickUntilRef.current = Date.now() + 220;
      sessionStorage.setItem(STORAGE_KEYS.camera, JSON.stringify(camera));
    }
    if (pointersRef.current.size === 0) {
      dragOriginRef.current = null;
      pinchOriginRef.current = null;
      setIsDragging(false);
    }
  };

  // Prevent accidental taps right after panning/pinching
  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div
      ref={viewportRef}
      className={`scene-viewport ${isDragging ? 'is-dragging' : ''}`}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onClickCapture={handleClickCapture}
    >
      <div
        className="scene-world"
        style={{
          transform: `translate3d(${camera.tx}px, ${camera.ty}px, 0) scale(${camera.scale})`,
        }}
      >
        {/* Layer 1: Pixel-aligned Day & Night 1F Cutaway Backgrounds with smooth crossfade */}
        <img
          src={getAssetUrl('bg_1f_day')}
          alt="1F Day Room"
          className="scene-layer"
          draggable={false}
          style={{ pointerEvents: 'none' }}
        />
        <img
          src={getAssetUrl('bg_1f_night')}
          alt="1F Night Room"
          className="scene-layer"
          draggable={false}
          style={{
            pointerEvents: 'none',
            opacity: worldTime.roomNightBlend,
            transition: 'opacity 1.2s ease',
          }}
        />

        {/* Layer 2: Exact Window Glass Masks & Dual Hemisphere Skies */}
        <WindowSkyLayer
          bigWindowSky={worldTime.bigWindowSky}
          smallWindowSky={worldTime.smallWindowSky}
          sunsetConvergence={worldTime.sunsetConvergence}
          bothOnline={bothOnline}
          onClickBigWindow={onOpenClocks}
          onClickSmallWindow={onOpenClocks}
        />

        {/* Layer 3: Real-Time Dual City Wall Clocks (masking original fixed hands) */}
        <DualWallClocks
          cnTime={worldTime.cn}
          clTime={worldTime.cl}
          roomNightBlend={worldTime.roomNightBlend}
          onClickClocks={onOpenClocks}
        />

        {/* Layer 4 & 5: Interactive Furniture Props, Hooks, Mailbox, Cloche, Pot, Herbs, Notes, Trinkets */}
        <ScenePropsLayer
          snapshot={snapshot}
          worldTime={worldTime}
          seat={seat}
          locale={locale}
          mailboxPopping={mailboxPopping}
          hasUnreadDiary={hasUnreadDiary}
          showGuidePlaques={showGuidePlaques}
          entryPackCount={entryPackCount}
          mailboxPackCount={mailboxPackCount}
          onOpenPacks={onOpenPacks}
          onOpenBaskets={onOpenBaskets}
          onOpenFridge={onOpenFridge}
          onOpenKitchen={onOpenKitchen}
          onOpenRelay={onOpenRelay}
          onOpenCloche={onOpenCloche}
          onOpenTimeline={onOpenTimeline}
          hasPartnerReply={hasPartnerReply}
          onOpenGoods={onOpenGoods}
          onInteractGood={onInteractGood}
          onOpenChristmas={onOpenChristmas}
          onOpenCatchGame={onOpenCatchGame}
          onOpenVisitor={onOpenVisitor}
          onOpenMailbox={onOpenMailbox}
          onOpenHooks={onOpenHooks}
          onOpenCabinet={onOpenCabinet}
          onOpenPawNote={onOpenPawNote}
          onClickHerbs={onClickHerbs}
          onCleanDust={onCleanDust}
          onClickFutureSpace={onClickFutureSpace}
        />

        {/* Layer 6 & 7: Living, Breathing, Strolling 1F Pets with Dynamic Soft Shadows & Emotion Bubbles */}
        <PetSpriteLayer
          snapshot={snapshot}
          worldTime={worldTime}
          seat={seat}
          locale={locale}
          forcedPetIds={forcedPetIds}
          forcedPose={forcedPetPose}
          onPatPet={onPatPet}
          onOpenPetDetail={onOpenPetDetail}
          lastFedEvent={lastFedEvent}
        />

        {/* Layer 8: Indoor Warm Floor-Lamp Halo, Sunset Convergence Wash & Floating Motes */}
        <RoomAmbientLighting
          roomNightBlend={worldTime.roomNightBlend}
          sunsetConvergence={worldTime.sunsetConvergence}
          bothOnline={bothOnline}
        />
      </div>
    </div>
  );
};
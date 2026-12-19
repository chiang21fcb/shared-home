import React from 'react';
import { getAssetUrl } from '@/data/assets';
import {
  ARCH_WINDOW_LAYOUT,
  BACKDOOR_GLASS_LAYOUT,
  BIG_WINDOW_LAYOUT,
  SCENE_HEIGHT,
  SCENE_WIDTH,
} from '@/data/sceneLayout';
import type { SkyKey } from '@/types/game';

interface WindowSkyLayerProps {
  bigWindowSky: SkyKey;
  smallWindowSky: SkyKey;
  sunsetConvergence: number;
  bothOnline: boolean;
  onClickBigWindow: () => void;
  onClickSmallWindow: () => void;
}

export const WindowSkyLayer: React.FC<WindowSkyLayerProps> = React.memo(
  ({
    bigWindowSky,
    smallWindowSky,
    sunsetConvergence,
    bothOnline,
    onClickBigWindow,
    onClickSmallWindow,
  }) => {
    const bigUrl = getAssetUrl(bigWindowSky);
    const smallUrl = getAssetUrl(smallWindowSky);

    return (
      <svg
        className="scene-layer"
        viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`}
        width={SCENE_WIDTH}
        height={SCENE_HEIGHT}
        style={{ pointerEvents: 'none' }}
        aria-hidden="true"
      >
        <defs>
          {/* Exact mask for Big Window: 12 glass panes MINUS cushion & floor lamp occluders */}
          <mask id="big-window-glass-mask">
            <rect x="0" y="0" width={SCENE_WIDTH} height={SCENE_HEIGHT} fill="black" />
            {BIG_WINDOW_LAYOUT.panes.map((p, i) => (
              <rect
                key={i}
                x={p.x}
                y={p.y}
                width={p.width}
                height={p.height}
                rx={1.5}
                fill="white"
              />
            ))}
            {/* Occluders painted strictly in black so sky NEVER leaks over pillow or lamp! */}
            <path d={BIG_WINDOW_LAYOUT.occluders.pillowPath} fill="black" />
            <path d={BIG_WINDOW_LAYOUT.occluders.lampShadePath} fill="black" />
            <rect
              x={BIG_WINDOW_LAYOUT.occluders.lampPoleRect.x}
              y={BIG_WINDOW_LAYOUT.occluders.lampPoleRect.y}
              width={BIG_WINDOW_LAYOUT.occluders.lampPoleRect.width}
              height={BIG_WINDOW_LAYOUT.occluders.lampPoleRect.height}
              fill="black"
            />
          </mask>

          {/* Exact 6 arched perspective glass panes for the Kitchen Antipode Window */}
          <clipPath id="arch-window-glass-clip">
            {ARCH_WINDOW_LAYOUT.panePaths.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </clipPath>

          {/* Exact 6 perspective glass panes on the Backyard Door */}
          <clipPath id="backdoor-glass-clip">
            {BACKDOOR_GLASS_LAYOUT.panePaths.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </clipPath>

          <linearGradient id="glass-sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.02" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="sunset-window-tint" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B58EB8" stopOpacity={0.28 * sunsetConvergence} />
            <stop offset="60%" stopColor="#F4A582" stopOpacity={0.32 * sunsetConvergence} />
            <stop offset="100%" stopColor="#FFCF87" stopOpacity={0.24 * sunsetConvergence} />
          </linearGradient>
        </defs>

        {/* Big Living-Room Window Sky (current viewer's season & day/night) */}
        <g mask="url(#big-window-glass-mask)">
          <image
            href={bigUrl}
            x={BIG_WINDOW_LAYOUT.bounds.x - 16}
            y={BIG_WINDOW_LAYOUT.bounds.y - 10}
            width={BIG_WINDOW_LAYOUT.bounds.width + 32}
            height={BIG_WINDOW_LAYOUT.bounds.height + 24}
            preserveAspectRatio="xMidYMid slice"
          />
          {sunsetConvergence > 0.05 && (
            <rect
              x={BIG_WINDOW_LAYOUT.bounds.x}
              y={BIG_WINDOW_LAYOUT.bounds.y}
              width={BIG_WINDOW_LAYOUT.bounds.width}
              height={BIG_WINDOW_LAYOUT.bounds.height}
              fill="url(#sunset-window-tint)"
            />
          )}
          <rect
            x={BIG_WINDOW_LAYOUT.bounds.x}
            y={BIG_WINDOW_LAYOUT.bounds.y}
            width={BIG_WINDOW_LAYOUT.bounds.width}
            height={BIG_WINDOW_LAYOUT.bounds.height}
            fill="url(#glass-sheen)"
          />
          {/* Subtle glowing sparkles outside window when both players are online together! */}
          {bothOnline && (
            <g>
              {[
                { cx: 416, cy: 292, r: 2.3 },
                { cx: 468, cy: 336, r: 2.8 },
                { cx: 525, cy: 296, r: 2.2 },
                { cx: 482, cy: 392, r: 2.1 },
                { cx: 540, cy: 350, r: 2.6 },
              ].map((s, idx) => (
                <circle
                  key={idx}
                  cx={s.cx}
                  cy={s.cy}
                  r={s.r}
                  fill="#FFF7D6"
                  className="ambient-mote"
                  style={{ animationDelay: `${idx * 0.7}s` }}
                />
              ))}
            </g>
          )}
        </g>

        {/* Arched Kitchen Antipode Small Window Sky (partner's opposite season & day/night!) */}
        <g clipPath="url(#arch-window-glass-clip)">
          <image
            href={smallUrl}
            x={ARCH_WINDOW_LAYOUT.bounds.x - 28}
            y={ARCH_WINDOW_LAYOUT.bounds.y - 8}
            width={ARCH_WINDOW_LAYOUT.bounds.width + 64}
            height={ARCH_WINDOW_LAYOUT.bounds.height + 16}
            preserveAspectRatio="xMidYMid slice"
          />
          {sunsetConvergence > 0.05 && (
            <rect
              x={ARCH_WINDOW_LAYOUT.bounds.x}
              y={ARCH_WINDOW_LAYOUT.bounds.y}
              width={ARCH_WINDOW_LAYOUT.bounds.width}
              height={ARCH_WINDOW_LAYOUT.bounds.height}
              fill="url(#sunset-window-tint)"
            />
          )}
          <rect
            x={ARCH_WINDOW_LAYOUT.bounds.x}
            y={ARCH_WINDOW_LAYOUT.bounds.y}
            width={ARCH_WINDOW_LAYOUT.bounds.width}
            height={ARCH_WINDOW_LAYOUT.bounds.height}
            fill="url(#glass-sheen)"
          />
        </g>

        {/* Backdoor small glass panes subtly synced with local sky */}
        <g clipPath="url(#backdoor-glass-clip)">
          <image
            href={bigUrl}
            x={BACKDOOR_GLASS_LAYOUT.bounds.x - 36}
            y={BACKDOOR_GLASS_LAYOUT.bounds.y - 10}
            width={BACKDOOR_GLASS_LAYOUT.bounds.width + 80}
            height={BACKDOOR_GLASS_LAYOUT.bounds.height + 20}
            preserveAspectRatio="xMidYMid slice"
          />
        </g>

        {/* Clickable transparent window targets */}
        <rect
          x={392}
          y={270}
          width={166}
          height={152}
          fill="transparent"
          style={{ pointerEvents: 'auto', cursor: 'pointer' }}
          onClick={onClickBigWindow}
        />
        <rect
          x={1094}
          y={248}
          width={58}
          height={154}
          fill="transparent"
          style={{ pointerEvents: 'auto', cursor: 'pointer' }}
          onClick={onClickSmallWindow}
        />
      </svg>
    );
  }
);

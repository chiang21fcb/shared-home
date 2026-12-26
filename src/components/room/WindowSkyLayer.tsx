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
    // Option 1 sync: keep prop for compatibility while rendering all 3 windows with bigUrl.
    void smallWindowSky;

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
          {/* Exact V2 mask for 16-pane Big Window MINUS sofa cushion & sofa-back occluders */}
          <mask id="big-window-glass-mask">
            <rect x="0" y="0" width={SCENE_WIDTH} height={SCENE_HEIGHT} fill="black" />
            {BIG_WINDOW_LAYOUT.panes.map((p, i) => (
              <path key={i} d={p.svgPath} fill="white" />
            ))}
            <path d={BIG_WINDOW_LAYOUT.occluders.greenCushion.svgPath} fill="black" />
            <path d={BIG_WINDOW_LAYOUT.occluders.sofaBack.svgPath} fill="black" />
          </mask>

          {/* Exact 6 arched perspective glass panes for the Kitchen Antipode Window */}
          <clipPath id="arch-window-glass-clip">
            {ARCH_WINDOW_LAYOUT.panes.map((p, i) => (
              <path key={i} d={p.svgPath} />
            ))}
          </clipPath>

          {/* Exact 6 perspective glass panes on the Backyard Door */}
          <clipPath id="backdoor-glass-clip">
            {BACKDOOR_GLASS_LAYOUT.panes.map((p, i) => (
              <path key={i} d={p.svgPath} />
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
                { cx: 330, cy: 304, r: 2.3 },
                { cx: 380, cy: 336, r: 2.8 },
                { cx: 431, cy: 307, r: 2.2 },
                { cx: 399, cy: 373, r: 2.1 },
                { cx: 454, cy: 348, r: 2.6 },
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

        {/* Arched Kitchen Small Window Sky (synced with living-room big window & backdoor glass) */}
        <g clipPath="url(#arch-window-glass-clip)">
          <image
            href={bigUrl}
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
          x={BIG_WINDOW_LAYOUT.bounds.x}
          y={BIG_WINDOW_LAYOUT.bounds.y}
          width={BIG_WINDOW_LAYOUT.bounds.width}
          height={BIG_WINDOW_LAYOUT.bounds.height}
          fill="transparent"
          style={{ pointerEvents: 'auto', cursor: 'pointer' }}
          onClick={onClickBigWindow}
        />
        <rect
          x={ARCH_WINDOW_LAYOUT.bounds.x}
          y={ARCH_WINDOW_LAYOUT.bounds.y}
          width={ARCH_WINDOW_LAYOUT.bounds.width}
          height={ARCH_WINDOW_LAYOUT.bounds.height}
          fill="transparent"
          style={{ pointerEvents: 'auto', cursor: 'pointer' }}
          onClick={onClickSmallWindow}
        />
      </svg>
    );
  }
);

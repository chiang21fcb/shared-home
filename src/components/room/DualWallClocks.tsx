import React from 'react';
import { DUAL_CLOCKS_LAYOUT, SCENE_HEIGHT, SCENE_WIDTH } from '@/data/sceneLayout';
import type { LocalTimeSnapshot } from '@/services/time/gameClock';

interface DualWallClocksProps {
  cnTime: LocalTimeSnapshot;
  clTime: LocalTimeSnapshot;
  roomNightBlend: number;
  onClickClocks: () => void;
}

function interpolateHex(dayRgb: [number, number, number], nightRgb: [number, number, number], t: number): string {
  const r = Math.round(dayRgb[0] + (nightRgb[0] - dayRgb[0]) * t);
  const g = Math.round(dayRgb[1] + (nightRgb[1] - dayRgb[1]) * t);
  const b = Math.round(dayRgb[2] + (nightRgb[2] - dayRgb[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

const SingleClockFace: React.FC<{
  cx: number;
  cy: number;
  r: number;
  time: LocalTimeSnapshot;
  dialColor: string;
  dialRimShadow: string;
  clickRadius: number;
  onClick: () => void;
}> = ({ cx, cy, r, time, dialColor, dialRimShadow, clickRadius, onClick }) => {
  // Continuous hour & minute hand angles (0 deg = 12 o'clock)
  const minuteDeg = (time.minute + time.second / 60) * 6;
  const hourDeg = ((time.hour % 12) + time.minute / 60 + time.second / 3600) * 30;

  return (
    <g onClick={onClick} style={{ cursor: 'pointer', pointerEvents: 'auto' }}>
      {/* Cleanly mask original fixed painted hands strictly inside the wooden bezel */}
      <circle cx={cx} cy={cy} r={r} fill={dialColor} stroke={dialRimShadow} strokeWidth={1.1} />

      {/* 12 delicate warm-brown hand-drawn tick marks */}
      {Array.from({ length: 12 }).map((_, i) => {
        const angleRad = ((i * 30 - 90) * Math.PI) / 180;
        const isCardinal = i % 3 === 0;
        const inner = r - (isCardinal ? 5.2 : 3.2);
        const outer = r - 1.5;
        return (
          <line
            key={i}
            x1={cx + Math.cos(angleRad) * inner}
            y1={cy + Math.sin(angleRad) * inner}
            x2={cx + Math.cos(angleRad) * outer}
            y2={cy + Math.sin(angleRad) * outer}
            stroke="#5C4332"
            strokeWidth={isCardinal ? 1.7 : 1.05}
            strokeLinecap="round"
            opacity={isCardinal ? 0.88 : 0.62}
          />
        );
      })}

      {/* Hour hand */}
      <line
        x1={cx}
        y1={cy}
        x2={cx}
        y2={cy - r * 0.52}
        stroke="#4A3528"
        strokeWidth={2.4}
        strokeLinecap="round"
        transform={`rotate(${hourDeg} ${cx} ${cy})`}
      />

      {/* Minute hand */}
      <line
        x1={cx}
        y1={cy}
        x2={cx}
        y2={cy - r * 0.74}
        stroke="#5C4332"
        strokeWidth={1.65}
        strokeLinecap="round"
        transform={`rotate(${minuteDeg} ${cx} ${cy})`}
      />

      {/* Warm center pivot pin */}
      <circle cx={cx} cy={cy} r={2.3} fill="#4A3528" />
      <circle cx={cx} cy={cy} r={0.9} fill="#D9A773" />

      {/* Generous invisible hit circle for touch ergonomics */}
      <circle cx={cx} cy={cy} r={clickRadius} fill="transparent" />
    </g>
  );
};

export const DualWallClocks: React.FC<DualWallClocksProps> = React.memo(
  ({ cnTime, clTime, roomNightBlend, onClickClocks }) => {
    const dialColor = interpolateHex([249, 242, 223], [234, 217, 180], roomNightBlend);
    const dialRimShadow = interpolateHex([168, 134, 102], [116, 86, 62], roomNightBlend);

    return (
      <svg
        className="scene-layer"
        viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`}
        width={SCENE_WIDTH}
        height={SCENE_HEIGHT}
        style={{ pointerEvents: 'none' }}
        aria-label="Dual city clocks"
      >
        <SingleClockFace
          cx={DUAL_CLOCKS_LAYOUT.cn.cx}
          cy={DUAL_CLOCKS_LAYOUT.cn.cy}
          r={DUAL_CLOCKS_LAYOUT.cn.innerRadius}
          time={cnTime}
          dialColor={dialColor}
          dialRimShadow={dialRimShadow}
          clickRadius={DUAL_CLOCKS_LAYOUT.cn.clickRadius}
          onClick={onClickClocks}
        />
        <SingleClockFace
          cx={DUAL_CLOCKS_LAYOUT.cl.cx}
          cy={DUAL_CLOCKS_LAYOUT.cl.cy}
          r={DUAL_CLOCKS_LAYOUT.cl.innerRadius}
          time={clTime}
          dialColor={dialColor}
          dialRimShadow={dialRimShadow}
          clickRadius={DUAL_CLOCKS_LAYOUT.cl.clickRadius}
          onClick={onClickClocks}
        />
      </svg>
    );
  }
);

import React from 'react';
import { SCENE_HEIGHT, SCENE_WIDTH, SCENE_PROPS } from '@/data/sceneLayout';

interface RoomAmbientLightingProps {
  roomNightBlend: number;
  sunsetConvergence: number;
  bothOnline: boolean;
}

export const RoomAmbientLighting: React.FC<RoomAmbientLightingProps> = React.memo(
  ({ roomNightBlend, sunsetConvergence, bothOnline }) => {
    // Lamp glow intensifies subtly at night, AND brightens an extra cozy notch when BOTH players are online!
    const lampOpacity = Math.min(
      0.85,
      roomNightBlend * 0.38 + (bothOnline ? 0.34 : 0)
    );

    return (
      <div
        className="scene-layer"
        data-both-online={bothOnline ? 'true' : 'false'}
        style={{ pointerEvents: 'none' }}
        aria-hidden="true"
      >
        {/* Sunset convergence gentle peach-to-lavender wash */}
        {sunsetConvergence > 0.04 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(125deg, rgba(244, 165, 130, 0.24) 0%, rgba(181, 142, 184, 0.16) 55%, rgba(255, 207, 135, 0.2) 100%)',
              opacity: sunsetConvergence,
              mixBlendMode: 'soft-light',
              transition: 'opacity 1.5s ease',
            }}
          />
        )}

        {/* Warm floor lamp amber glow (extra warm notch during "Rare Both-Online" easter egg!) */}
        {lampOpacity > 0.02 && (
          <div
            style={{
              position: 'absolute',
              left: SCENE_PROPS.floorLamp.cx - 210,
              top: SCENE_PROPS.floorLamp.cy - 190,
              width: 420,
              height: 400,
              borderRadius: '50%',
              background: bothOnline
                ? 'radial-gradient(circle, rgba(255, 214, 130, 0.56) 0%, rgba(255, 196, 112, 0.24) 44%, rgba(255, 207, 135, 0) 74%)'
                : 'radial-gradient(circle, rgba(255, 207, 135, 0.42) 0%, rgba(255, 207, 135, 0.14) 46%, rgba(255, 207, 135, 0) 72%)',
              opacity: lampOpacity,
              mixBlendMode: 'screen',
              transition: 'opacity 1.2s ease, background 1.2s ease',
            }}
          />
        )}

        {/* Subtle golden floating light motes during sunset convergence or rare both-online */}
        {(sunsetConvergence > 0.25 || bothOnline) && (
          <svg
            viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`}
            width={SCENE_WIDTH}
            height={SCENE_HEIGHT}
            style={{ position: 'absolute', inset: 0 }}
          >
            {[
              { x: 430, y: 390, r: 2.5, d: 0 },
              { x: 515, y: 420, r: 3.1, d: 1.1 },
              { x: 575, y: 465, r: 2.6, d: 2.0 },
              { x: 640, y: 405, r: 2.1, d: 0.6 },
              { x: 780, y: 445, r: 2.4, d: 1.7 },
              { x: 1090, y: 365, r: 2.3, d: 2.5 },
            ].map((m, idx) => (
              <circle
                key={idx}
                cx={m.x}
                cy={m.y}
                r={m.r}
                fill={bothOnline ? '#FFE4A3' : '#FFD1B0'}
                className="ambient-mote"
                style={{ animationDelay: `${m.d}s` }}
              />
            ))}
          </svg>
        )}
      </div>
    );
  }
);

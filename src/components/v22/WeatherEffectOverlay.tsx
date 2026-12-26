import React, { useMemo } from 'react';
import { pickText } from '@/i18n';
import '@/styles/v22Goods.css';
import type { Locale } from '@/types/game';

export interface WeatherEffectOverlayProps {
  activeEffect: 'snow' | 'petals' | 'tree_light' | 'dual_star' | null;
  locale: Locale;
  reducedMotion?: boolean;
  onDismiss: () => void;
}

interface ParticleSpec {
  id: number;
  leftPct: number;
  topPct: number;
  size: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
}

function buildParticles(count: number, seedOffset: number): ParticleSpec[] {
  const list: ParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i * 37 + seedOffset * 13) % 100;
    const b = (i * 53 + seedOffset * 7) % 100;
    list.push({
      id: i,
      leftPct: 4 + (a / 100) * 92,
      topPct: 8 + (b / 100) * 76,
      size: 6 + (i % 4) * 3,
      durationSec: 4.8 + (i % 5) * 1.15,
      delaySec: -((i * 0.7) % 5),
      driftPx: i % 2 === 0 ? 28 + (i % 3) * 14 : -(24 + (i % 3) * 12),
    });
  }
  return list;
}

export const WeatherEffectOverlay: React.FC<WeatherEffectOverlayProps> = ({
  activeEffect,
  locale,
  reducedMotion,
  onDismiss,
}) => {
  const prefersReduced =
    reducedMotion ??
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));

  const particles = useMemo(() => {
    if (!activeEffect || prefersReduced) return [];
    if (activeEffect === 'snow') return buildParticles(28, 3);
    if (activeEffect === 'petals') return buildParticles(22, 11);
    return buildParticles(18, 21);
  }, [activeEffect, prefersReduced]);

  if (!activeEffect) return null;

  const copy = (() => {
    switch (activeEffect) {
      case 'snow':
        return {
          icon: '❄',
          title: pickText(
            {
              'zh-CN': '上海冬夜寄来了一场小雪',
              'es-CL': 'Llegó una suave nevada desde Shanghái',
            },
            locale
          ),
          sub: pickText(
            {
              'zh-CN': '飘进正在过夏天的圣地亚哥窗边',
              'es-CL': 'Cayendo suavemente sobre tu tarde de verano',
            },
            locale
          ),
        };
      case 'petals':
        return {
          icon: '✿',
          title: pickText(
            {
              'zh-CN': '圣地亚哥寄来一阵蓝花楹花瓣',
              'es-CL': 'Llegaron pétalos de jacarandá desde Santiago',
            },
            locale
          ),
          sub: pickText(
            {
              'zh-CN': '把南半球夏日的香气带进上海',
              'es-CL': 'Con un poquito del verano del sur para Shanghái',
            },
            locale
          ),
        };
      case 'tree_light':
        return {
          icon: '🎄',
          title: pickText(
            {
              'zh-CN': '共同的圣诞树被点亮啦',
              'es-CL': 'Se encendió nuestro árbol compartido',
            },
            locale
          ),
          sub: pickText(
            {
              'zh-CN': '上海与圣地亚哥一起挂满 20 颗小星星',
              'es-CL': '20 estrellitas brillando entre ambos hemisferios',
            },
            locale
          ),
        };
      case 'dual_star':
        return {
          icon: '✦',
          title: pickText(
            {
              'zh-CN': '双星同时亮起',
              'es-CL': 'Dos estrellas brillan a la vez',
            },
            locale
          ),
          sub: pickText(
            {
              'zh-CN': '上海与圣地亚哥此刻正同时在小屋里',
              'es-CL': 'Shanghái y Santiago coinciden en casa ahora mismo',
            },
            locale
          ),
        };
    }
  })();

  return (
    <div
      className="v22-wx-overlay"
      role="status"
      aria-live="polite"
      data-wx-effect={activeEffect}
      data-wx-reduced={prefersReduced ? 'true' : 'false'}
    >
      <div className={`v22-wx-backdrop-wash ${activeEffect}`} aria-hidden="true" />

      {/* Pure CSS/SVG particle layer — always pointer-events: none */}
      {!prefersReduced && (
        <div className="v22-wx-particle-layer" aria-hidden="true">
          {activeEffect === 'snow' &&
            particles.map((p) => (
              <span
                key={p.id}
                className="v22-wx-snow"
                style={
                  {
                    left: `${p.leftPct}%`,
                    width: p.size,
                    height: p.size,
                    animationDuration: `${p.durationSec}s`,
                    animationDelay: `${p.delaySec}s`,
                    '--drift': `${p.driftPx}px`,
                  } as React.CSSProperties
                }
              />
            ))}

          {activeEffect === 'petals' &&
            particles.map((p) => (
              <span
                key={p.id}
                className="v22-wx-petal"
                style={
                  {
                    left: `${p.leftPct}%`,
                    width: p.size + 4,
                    height: p.size,
                    animationDuration: `${p.durationSec + 1.2}s`,
                    animationDelay: `${p.delaySec}s`,
                    '--drift': `${p.driftPx}px`,
                  } as React.CSSProperties
                }
              />
            ))}

          {(activeEffect === 'tree_light' || activeEffect === 'dual_star') &&
            particles.map((p) => (
              <svg
                key={p.id}
                viewBox="0 0 24 24"
                className="v22-wx-spark"
                style={{
                  left: `${p.leftPct}%`,
                  top: `${p.topPct}%`,
                  width: p.size + 10,
                  height: p.size + 10,
                  animationDuration: `${2.2 + (p.id % 4) * 0.55}s`,
                  animationDelay: `${p.delaySec}s`,
                }}
              >
                <path
                  d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4Z"
                  fill={activeEffect === 'dual_star' && p.id % 2 === 0 ? '#FFE6A0' : '#FFD37D'}
                />
              </svg>
            ))}
        </div>
      )}

      {/* Gentle card with explicit dismiss/skip button */}
      <div className={`v22-wx-card ${prefersReduced ? 'is-static' : ''}`}>
        <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden="true">
          {copy.icon}
        </span>
        <div>
          <div className="v22-wx-label">{copy.title}</div>
          <div className="v22-wx-sub">{copy.sub}</div>
        </div>
        <button type="button" className="v22-wx-close" onClick={onDismiss}>
          {pickText({ 'zh-CN': '跳过', 'es-CL': 'Cerrar' }, locale)}
        </button>
      </div>
    </div>
  );
};

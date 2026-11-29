import { type ReactNode } from 'react';
import { MAP_BOUNDS as B } from '@/lib/config';

export const MAP_W = 1000;
export const MAP_H = 560;
export const project = (lat: number, lon: number) => [((lon - B.lon0) / (B.lon1 - B.lon0)) * MAP_W, ((B.lat1 - lat) / (B.lat1 - B.lat0)) * MAP_H] as const;

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
const ROADS = (() => {
  const r = rng(42);
  const out: { d: string; major: boolean }[] = [];
  for (let i = 0; i < 8; i++) {
    const y = 30 + i * 78 + r() * 24;
    out.push({ d: `M-20 ${y} C 260 ${y + (r() - 0.5) * 70}, 620 ${y + (r() - 0.5) * 70}, 1020 ${y + (r() - 0.5) * 40}`, major: i % 3 === 1 });
  }
  for (let i = 0; i < 10; i++) {
    const x = 20 + i * 104 + r() * 30;
    out.push({ d: `M${x} -20 C ${x + (r() - 0.5) * 80} 190, ${x + (r() - 0.5) * 80} 380, ${x + (r() - 0.5) * 40} 580`, major: i % 4 === 2 });
  }
  out.push({ d: 'M-20 520 C 300 400, 640 200, 1020 60', major: true });
  out.push({ d: 'M120 -20 C 260 200, 560 300, 1020 470', major: true });
  out.push({ d: 'M-20 250 C 200 150, 500 120, 1020 300', major: false });
  return out;
})();

export function RoadMap({ children, viewBox = `0 0 ${MAP_W} ${MAP_H}`, className, slice = true }: { children?: ReactNode; viewBox?: string; className?: string; slice?: boolean }) {
  return (
    <svg viewBox={viewBox} preserveAspectRatio={slice ? 'xMidYMid slice' : 'xMidYMid meet'} className={className} role="img" aria-label="Road map">
      <rect x="-200" y="-200" width="1500" height="1000" fill="var(--map-bg)" />
      <g fill="none" strokeLinecap="round">
        {ROADS.filter((r) => !r.major).map((r, i) => (
          <path key={i} d={r.d} stroke="var(--map-road2)" strokeWidth="2.2" />
        ))}
        {ROADS.filter((r) => r.major).map((r, i) => (
          <path key={i} d={r.d} stroke="var(--map-road)" strokeWidth="7" />
        ))}
        {ROADS.filter((r) => !r.major).map((r, i) => (
          <path key={'b' + i} d={r.d} stroke="var(--map-road)" strokeWidth="1.4" opacity=".7" />
        ))}
      </g>
      {children}
    </svg>
  );
}

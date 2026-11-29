import { useEffect, useRef, useState } from 'react';

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export interface Pt {
  ts: number;
  v: number;
}

/** compact time-series chart (line/area) with threshold, event ticks and markers on a shared x domain */
export function TimeSeries({
  data, w, h = 120, x0, x1, color = '#4ade80', area = true, threshold, ticks = [], markers = [], yMin, yMax, label, cursor,
}: {
  data: Pt[]; w: number; h?: number; x0: number; x1: number; color?: string; area?: boolean; threshold?: number; ticks?: number[];
  markers?: { ts: number; label: string; color?: string }[]; yMin?: number; yMax?: number; label?: string; cursor?: number | null;
}) {
  const pad = { l: 34, r: 8, t: 10, b: 18 };
  const pw = w - pad.l - pad.r;
  const ph = h - pad.t - pad.b;
  const pts = data.filter((p) => p.ts >= x0 && p.ts <= x1);
  const vals = pts.map((p) => p.v);
  const lo = yMin ?? Math.min(...(vals.length ? vals : [0]), threshold ?? Infinity);
  const hi = yMax ?? Math.max(...(vals.length ? vals : [1]), threshold ?? -Infinity);
  const rng = hi - lo || 1;
  const X = (t: number) => pad.l + ((t - x0) / (x1 - x0)) * pw;
  const Y = (v: number) => pad.t + ph - ((v - lo) / rng) * ph;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.ts).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const gid = `g${Math.abs(Math.round(x0 / 1000)) % 99999}${label ?? ''}`.replace(/\W/g, '');
  const yt = [lo, lo + rng / 2, hi];
  const xt = Array.from({ length: 5 }, (_, i) => x0 + ((x1 - x0) * i) / 4);
  return (
    <svg width={w} height={h} className="block overflow-visible" role="img" aria-label={label}>
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {yt.map((v, i) => (
        <g key={i}>
          <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke="var(--grid-line)" />
          <text x={pad.l - 6} y={Y(v) + 3} textAnchor="end" fontSize="9" className="num" fill="var(--muted)">{v.toFixed(rng < 5 ? 1 : 0)}</text>
        </g>
      ))}
      {xt.map((t, i) => (
        <text key={i} x={X(t)} y={h - 4} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'} fontSize="9" className="num" fill="var(--muted)">
          {new Date(t).toLocaleString('en-GB', x1 - x0 > 2 * 86400_000 ? { day: 'numeric', month: 'short' } : { hour: '2-digit', minute: '2-digit' })}
        </text>
      ))}
      {threshold !== undefined && <line x1={pad.l} x2={w - pad.r} y1={Y(threshold)} y2={Y(threshold)} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity=".8" />}
      {area && d && <path d={`${d} L${X(pts[pts.length - 1].ts)},${pad.t + ph} L${X(pts[0].ts)},${pad.t + ph} Z`} fill={`url(#${gid})`} />}
      {d && <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />}
      {ticks.filter((t) => t >= x0 && t <= x1).map((t, i) => (
        <line key={i} x1={X(t)} x2={X(t)} y1={pad.t + ph} y2={pad.t + ph - 9} stroke="#ef4444" strokeWidth="1.6" strokeLinecap="round" />
      ))}
      {markers.filter((m) => m.ts >= x0 && m.ts <= x1).map((m, i) => (
        <g key={i}>
          <line x1={X(m.ts)} x2={X(m.ts)} y1={pad.t} y2={pad.t + ph} stroke={m.color ?? 'var(--muted)'} strokeDasharray="2 3" />
          <circle cx={X(m.ts)} cy={pad.t + 4} r="3.5" fill={m.color ?? 'var(--muted)'} />
          <title>{m.label}</title>
        </g>
      ))}
      {cursor != null && cursor >= x0 && cursor <= x1 && <line x1={X(cursor)} x2={X(cursor)} y1={pad.t} y2={pad.t + ph} stroke="var(--text)" strokeOpacity=".5" />}
    </svg>
  );
}

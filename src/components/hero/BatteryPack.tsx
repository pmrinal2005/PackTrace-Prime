import { useId, useMemo } from 'react';
import { heatColor, RISK_COLOR } from '@/lib/format';
import type { ModuleReading, Risk } from '@/lib/types';

const COLS = 4;
const ROWS = 3;
const U = 62;
const KX = U * 0.866;
const KY = U * 0.5;
const CX = 322;
const CY = 118;
const MH = 32; // module height
const PLATE = 18;

const P = (x: number, y: number, z: number) => [CX + (x - y) * KX, CY + (x + y) * KY - z] as const;
const poly = (pts: (readonly [number, number])[]) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

export function moduleCenter(i: number) {
  const x = i % COLS;
  const y = Math.floor(i / COLS);
  return P(x + 0.5, y + 0.5, PLATE + MH);
}

export function BatteryPack({ modules, risk, currentA, dtdt, critical, compact = false, showCallouts = true }: { modules: ModuleReading[]; risk: Risk; currentA: number; dtdt: number; critical?: boolean; compact?: boolean; showCallouts?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const hottest = useMemo(() => modules.reduce((m, x, i) => (x.temp_c > modules[m].temp_c ? i : m), 0), [modules]);
  const order = useMemo(() => modules.map((_, i) => i).sort((a, b) => ((a % COLS) + Math.floor(a / COLS)) - ((b % COLS) + Math.floor(b / COLS))), [modules]);
  const gap = 0.07;
  const hc = moduleCenter(hottest);
  const onLeft = hc[0] < CX;
  const lx = onLeft ? 24 : 470;
  const hot = modules[hottest];

  // connector on the right-front edge
  const conn = P(COLS + 0.35, 1.5, PLATE * 0.7);
  return (
    <svg viewBox="0 0 640 400" className="h-auto w-full overflow-visible" role="img" aria-label={`Battery pack heat map, hottest module ${hot?.id} at ${hot?.temp_c} degrees`}>
      <defs>
        <linearGradient id={`${uid}lid`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".26" />
          <stop offset=".45" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#fff" stopOpacity=".14" />
        </linearGradient>
        <linearGradient id={`${uid}case`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3b3d42" />
          <stop offset="1" stopColor="#131417" />
        </linearGradient>
        <radialGradient id={`${uid}floor`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={RISK_COLOR[risk]} stopOpacity=".42" />
          <stop offset=".6" stopColor={RISK_COLOR[risk]} stopOpacity=".1" />
          <stop offset="1" stopColor={RISK_COLOR[risk]} stopOpacity="0" />
        </radialGradient>
        <filter id={`${uid}blur`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6" /></filter>
        <filter id={`${uid}soft`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16" /></filter>
      </defs>

      {/* floor glow + contact shadow */}
      <ellipse cx={CX} cy={CY + 3.5 * KY * 2 + 20} rx="270" ry="64" fill={`url(#${uid}floor)`} />
      <ellipse cx={CX} cy={CY + 7 * KY + 16} rx="230" ry="34" fill="#000" opacity=".28" filter={`url(#${uid}soft)`} />

      {/* casing */}
      {(() => {
        const o = 0.28;
        const a = P(-o, -o, PLATE), b = P(COLS + o, -o, PLATE), c = P(COLS + o, ROWS + o, PLATE), d = P(-o, ROWS + o, PLATE);
        const a0 = P(-o, ROWS + o, 0), b0 = P(COLS + o, ROWS + o, 0), c0 = P(COLS + o, -o, 0);
        return (
          <g>
            <polygon points={poly([d, c, b0, a0])} fill="#1b1c20" />
            <polygon points={poly([c, b, c0, b0])} fill="#0e0f11" />
            <polygon points={poly([a, b, c, d])} fill={`url(#${uid}case)`} stroke="#5a5d64" strokeWidth=".8" />
            <polyline points={poly([d, c, b])} fill="none" stroke="#8a8d95" strokeOpacity=".5" strokeWidth="1" />
          </g>
        );
      })()}

      {/* modules, painter's order */}
      {order.map((i) => {
        const m = modules[i];
        const x = i % COLS;
        const y = Math.floor(i / COLS);
        const x0 = x + gap, x1 = x + 1 - gap, y0 = y + gap, y1 = y + 1 - gap;
        const z0 = PLATE, z1 = PLATE + MH;
        const top = [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)];
        const left = [P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)];
        const right = [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)];
        const color = heatColor(m.temp_c);
        const isHot = m.temp_c >= 41;
        const c = P(x + 0.5, y + 0.5, z1);
        return (
          <g key={m.id} style={{ transition: 'all .6s' }}>
            <polygon points={poly(left)} fill={color} style={{ transition: 'fill .8s' }} />
            <polygon points={poly(left)} fill="#000" opacity=".42" />
            <polygon points={poly(right)} fill={color} style={{ transition: 'fill .8s' }} />
            <polygon points={poly(right)} fill="#000" opacity=".6" />
            {isHot && <polygon points={poly(top)} fill={color} opacity=".85" filter={`url(#${uid}blur)`} className={`hot-pulse ${critical ? 'fast' : ''}`} />}
            <polygon points={poly(top)} fill={color} style={{ transition: 'fill .8s' }} />
            <polygon points={poly(top)} fill="#000" opacity=".08" />
            {/* cell dimples */}
            {[[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]].map(([dx, dy], k) => {
              const q = P(x + 0.5 + dx, y + 0.5 + dy, z1);
              return <ellipse key={k} cx={q[0]} cy={q[1]} rx="8.5" ry="4.6" fill="#000" opacity=".16" />;
            })}
            {isHot && <polygon points={poly(top)} fill="#fff" className={`hot-pulse ${critical ? 'fast' : ''}`} opacity=".55" style={{ mixBlendMode: 'overlay' }} />}
            {!compact && (
              <text x={c[0]} y={c[1] + 3} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#000" fillOpacity=".55" fontFamily="Geist Mono, monospace">
                {m.temp_c.toFixed(0)}°
              </text>
            )}
          </g>
        );
      })}

      {/* translucent glossy lid */}
      {(() => {
        const o = 0.05;
        const z = PLATE + MH + 1;
        const pts = [P(-o, -o, z), P(COLS + o, -o, z), P(COLS + o, ROWS + o, z), P(-o, ROWS + o, z)];
        return <polygon points={poly(pts)} fill={`url(#${uid}lid)`} stroke="#fff" strokeOpacity=".28" strokeWidth=".8" />;
      })()}

      {/* connector + cable */}
      <g>
        <polygon points={poly([P(COLS + 0.28, 1.15, 0), P(COLS + 0.62, 1.15, 0), P(COLS + 0.62, 1.15, 26), P(COLS + 0.28, 1.15, 26)])} fill="#202226" />
        <polygon points={poly([P(COLS + 0.62, 1.15, 0), P(COLS + 0.62, 1.85, 0), P(COLS + 0.62, 1.85, 26), P(COLS + 0.62, 1.15, 26)])} fill="#0f1012" />
        <polygon points={poly([P(COLS + 0.28, 1.15, 26), P(COLS + 0.62, 1.15, 26), P(COLS + 0.62, 1.85, 26), P(COLS + 0.28, 1.85, 26)])} fill="#34363b" />
        <circle cx={P(COLS + 0.62, 1.5, 14)[0]} cy={P(COLS + 0.62, 1.5, 14)[1]} r="4" fill={currentA >= 0 ? '#4ade80' : '#fb923c'} className="hot-pulse" />
      </g>

      {showCallouts && !compact && (
        <g fontFamily="Geist Mono, monospace">
          {/* hottest module callout */}
          <polyline points={`${hc[0]},${hc[1]} ${onLeft ? lx + 146 : lx},${70}`} fill="none" stroke={heatColor(hot.temp_c)} strokeWidth="1.2" strokeDasharray="3 3" />
          <circle cx={hc[0]} cy={hc[1]} r="4" fill="none" stroke={heatColor(hot.temp_c)} strokeWidth="1.6" className="hot-pulse" />
          <rect x={lx} y="26" width="146" height="44" rx="14" fill="rgba(10,10,12,.78)" stroke={heatColor(hot.temp_c)} strokeOpacity=".6" />
          <text x={lx + 12} y="45" fontSize="15" fontWeight="700" fill="#fff">{hot.temp_c.toFixed(1)}°C</text>
          <text x={lx + 12} y="60" fontSize="10" fill={dtdt > 0 ? '#fdba74' : '#86efac'}>{dtdt >= 0 ? '+' : ''}{dtdt.toFixed(2)}°C/min · {hot.id}</text>
          {/* connector callout */}
          <polyline points={`${conn[0] + 6},${conn[1]} ${conn[0] + 40},${conn[1] + 30} 524,${conn[1] + 30}`} fill="none" stroke="#9ca3af" strokeWidth="1.2" strokeDasharray="3 3" />
          <rect x="520" y={conn[1] + 16} width="100" height="30" rx="12" fill="rgba(10,10,12,.78)" stroke="rgba(255,255,255,.2)" />
          <text x="534" y={conn[1] + 36} fontSize="13" fontWeight="700" fill="#fff">{currentA} A</text>
        </g>
      )}
    </svg>
  );
}

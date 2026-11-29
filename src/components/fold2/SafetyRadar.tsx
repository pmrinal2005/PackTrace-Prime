import { useMemo, useState } from 'react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { STATIONS } from '@/lib/config';
import { heatColor } from '@/lib/format';
import { Card, CardHead, Fresh } from '../ui';

const COLS = 4;
const CW = 150;
const CH = 92;

export function SafetyRadar() {
  const batteries = useStore((s) => s.batteries);
  const alerts = useStore((s) => s.alerts);
  const enabled = useStore((s) => s.stretchRadar);
  const [stId, setStId] = useState('ST-01');
  const st = STATIONS.find((s) => s.id === stId)!;
  const docked = useMemo(() => Object.values(batteries).filter((b) => b.docked_station_id === stId).sort((a, b) => a.battery_id.localeCompare(b.battery_id)), [batteries, stId]);
  if (!enabled) return null;
  const bays = Array.from({ length: st.bays }, (_, i) => ({ i, b: docked[i] }));
  const rows = Math.ceil(st.bays / COLS);
  const ctr = (i: number) => [(i % COLS) * (CW + 14) + CW / 2, Math.floor(i / COLS) * (CH + 14) + CH / 2] as const;
  const recent = alerts.some((a) => a.type === 'CONTAGION_RISK' && a.station_id === stId && Date.now() - Date.parse(a.ts) < 120_000);
  // contagion arcs: hot bay → adjacent bay with correlated secondary rise
  const arcs: { a: number; z: number }[] = [];
  bays.forEach(({ i, b }) => {
    if (!b || b.thermal_derivative_c_per_min < 0.8) return;
    [i + 1, i - 1, i + COLS, i - COLS].forEach((j) => {
      if (j < 0 || j >= st.bays || (Math.abs(j - i) === 1 && Math.floor(j / COLS) !== Math.floor(i / COLS))) return;
      const nb = bays[j]?.b;
      if (nb && nb.thermal_derivative_c_per_min >= 0.3) arcs.push({ a: i, z: j });
    });
  });
  const W = COLS * (CW + 14) - 14;
  const H = rows * (CH + 14) - 14;
  return (
    <Card id="radar" i={0} className="p-5" lift={false}>
      <CardHead title="Station Safety Radar" sub={`${st.name} · ${docked.length}/${st.bays} bays occupied${recent ? ' · contagion alert active' : ''}`} right={<Fresh topic="passport" />} />
      <div className="mt-3 flex flex-wrap gap-1.5">
        {STATIONS.map((s) => (
          <button key={s.id} onClick={() => setStId(s.id)} aria-pressed={s.id === stId} className={cn('num rounded-full px-3 py-1.5 text-[11.5px] font-medium', s.id === stId ? 'bg-inv text-invfg' : 'tile text-muted')}>{s.id}</button>
        ))}
      </div>
      <div className="scroll-thin mt-4 overflow-x-auto">
        <svg viewBox={`-6 -6 ${W + 12} ${H + 12}`} className="mx-auto h-auto w-full min-w-[520px] max-w-[760px]" role="img" aria-label="Bay adjacency map">
          {bays.map(({ i, b }) => {
            const [cx, cy] = ctr(i);
            const x = cx - CW / 2;
            const y = cy - CH / 2;
            const dt = b?.thermal_derivative_c_per_min ?? 0;
            return (
              <g key={i}>
                <rect x={x} y={y} width={CW} height={CH} rx="18" fill={b ? heatColor(27 + dt * 14, 0.28) : 'var(--tile)'} stroke={b ? heatColor(27 + dt * 14) : 'var(--hair)'} strokeWidth="1.4" strokeDasharray={b ? undefined : '4 4'} style={{ transition: 'all .8s' }} />
                <text x={x + 14} y={y + 22} fontSize="10" className="num" fill="var(--muted)">BAY {i + 1}</text>
                {b ? (
                  <>
                    <text x={x + 14} y={y + 48} fontSize="15" fontWeight="700" className="num" fill="var(--text)">{b.battery_id}</text>
                    <text x={x + 14} y={y + 68} fontSize="11" className="num" fill="var(--text)">{b.pack_temp_c.toFixed(1)}°C · {dt >= 0 ? '+' : ''}{dt.toFixed(2)}/min</text>
                    <text x={x + 14} y={y + 82} fontSize="9.5" className="num" fill="var(--muted)">{b.fast_charge_flag ? 'fast-charging' : b.charge_current_a > 0 ? 'charging' : 'idle'} · {Math.round(b.soc)}%</text>
                  </>
                ) : <text x={x + 14} y={y + 56} fontSize="12" fill="var(--muted)">empty</text>}
              </g>
            );
          })}
          {arcs.map(({ a, z }, k) => {
            const [x0, y0] = ctr(a);
            const [x1, y1] = ctr(z);
            const mx = (x0 + x1) / 2;
            const my = (y0 + y1) / 2 - 34;
            return (
              <g key={k}>
                <path d={`M${x0} ${y0} Q ${mx} ${my} ${x1} ${y1}`} fill="none" stroke="#ef4444" strokeWidth="2.5" className="dash-flow" style={{ filter: 'drop-shadow(0 0 5px #ef4444)' }} />
                <circle r="4" fill="#fff" stroke="#ef4444"><animateMotion dur="1.3s" repeatCount="indefinite" path={`M${x0} ${y0} Q ${mx} ${my} ${x1} ${y1}`} /></circle>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="mt-2 text-[11px] text-muted">{arcs.length ? `${arcs.length} contagion arc${arcs.length > 1 ? 's' : ''}: adjacent bay rising above 0.3 °C/min while the source exceeds 0.8 °C/min.` : 'No correlated secondary rise between adjacent bays.'}</p>
    </Card>
  );
}

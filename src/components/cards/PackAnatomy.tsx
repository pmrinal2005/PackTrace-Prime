import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Flame } from 'lucide-react';
import { useSelected } from '@/lib/selectors';
import { heatColor } from '@/lib/format';
import { Card, CardHead, Fresh, Num, Skel } from '../ui';

const CELLS_PER_MODULE = 16;
const COLS = 4;

export function PackAnatomy() {
  const b = useSelected();
  const [hover, setHover] = useState<number | null>(null);
  if (!b) return <Card i={3} className="p-5"><Skel className="mb-3 h-5 w-28" /><Skel className="h-28 w-full" /><Skel className="mt-3 h-16 w-full" /></Card>;
  const m = b.modules;
  const hottest = m.reduce((a, x, i) => (x.temp_c > m[a].temp_c ? i : a), 0);
  const ranked = m.map((x, i) => ({ ...x, i, dev: x.temp_c - b.pack_temp_c })).sort((x, y) => y.temp_c - x.temp_c).slice(0, 3);
  const vs = m.map((x) => x.voltage_spread_mv);
  const vmin = Math.min(...vs);
  const vmax = Math.max(...vs);
  const rowsN = Math.ceil(m.length / COLS);
  const W = 230;
  const cw = (W - 6 * (COLS - 1)) / COLS;
  const ch = 30;
  const H = rowsN * ch + (rowsN - 1) * 6;
  return (
    <Card i={3} className="flex flex-col p-5">
      <CardHead title="Pack Anatomy" sub={`${m.length} modules · ${m.length * CELLS_PER_MODULE} cells`} right={<Fresh topic="passport" label={false} />} />
      <div className="relative mt-4">
        <svg viewBox={`-6 -6 ${W + 12} ${H + 12}`} className="w-full" role="img" aria-label="Top-down module heat map">
          <rect x="-6" y="-6" width={W + 12} height={H + 12} rx="14" className="fill-[#0a0a0a]/[.06] dark:fill-white/[.05]" />
          {m.map((x, i) => {
            const cx = (i % COLS) * (cw + 6);
            const cy = Math.floor(i / COLS) * (ch + 6);
            return (
              <g key={x.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${x.id} ${x.temp_c} degrees`}>
                <rect x={cx} y={cy} width={cw} height={ch} rx="8" fill={heatColor(x.temp_c)} style={{ transition: 'fill .8s' }} />
                <rect x={cx} y={cy} width={cw} height={ch} rx="8" fill="url(#g)" opacity=".0" />
                <text x={cx + cw / 2} y={cy + ch / 2 + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#000" fillOpacity=".62" fontFamily="Geist Mono, monospace">
                  {x.temp_c.toFixed(0)}°
                </text>
                {i === hottest && <rect x={cx - 2.5} y={cy - 2.5} width={cw + 5} height={ch + 5} rx="10" fill="none" stroke="#ef4444" strokeWidth="1.8" className="hot-pulse" />}
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-[85%] whitespace-nowrap rounded-xl bg-[#0a0a0a] px-3 py-1.5 text-[11px] text-white shadow-xl dark:bg-white dark:text-black">
            <b>{m[hover].id}</b> · <span className="num">{m[hover].temp_c.toFixed(1)}°C</span> · <span className="num">±{m[hover].voltage_spread_mv} mV</span>
          </div>
        )}
      </div>

      <div className="mt-3">
        <div className="relative h-1.5 rounded-full bg-black/[.07] dark:bg-white/10">
          <motion.span className="absolute top-0 h-full rounded-full bg-gradient-to-r from-[#4ade80] to-[#fb923c]" animate={{ left: `${Math.min(90, vmin * 2.2)}%`, right: `${Math.max(2, 100 - vmax * 2.2)}%` }} />
        </div>
        <div className="num mt-1.5 flex justify-between text-[10px] text-muted">
          <span>min {vmin} mV</span>
          <span>spread <Num value={b.cell_voltage_spread_mv} better="down" /> mV</span>
          <span>max {vmax} mV</span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {ranked.map((r) => (
          <motion.div layout key={r.id} transition={{ type: 'spring', stiffness: 380, damping: 32 }} className="tile group p-2.5">
            <Flame size={15} strokeWidth={1.5} className="mb-1.5 transition group-hover:-translate-y-0.5" style={{ color: heatColor(r.temp_c) }} />
            <p className="text-[10px] leading-none text-muted">{r.id}</p>
            <p className="num mt-1 text-[13px] font-semibold leading-none"><Num value={r.temp_c} d={1} better="down" />°</p>
            <p className="num mt-1.5 flex items-center gap-0.5 text-[10px]" style={{ color: r.dev >= 0 ? '#fb923c' : '#4ade80' }}>
              {r.dev >= 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
              {Math.abs(r.dev).toFixed(1)}
            </p>
          </motion.div>
        ))}
      </div>
    </Card>
  );
}

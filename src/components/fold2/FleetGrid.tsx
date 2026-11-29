import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CarFront, Pin, Plug } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { lensTest, useScoped } from '@/lib/selectors';
import { RISK_COLOR, RISK_RANK, heatColor, socColor } from '@/lib/format';
import { Avatar, Card, CardHead, Fresh, VerdictChip } from '../ui';
import type { BatteryPassport } from '@/lib/types';

function Ring({ v, color }: { v: number; color: string }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, (v - 70) / 30));
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" aria-label={`SoH ${v}%`}>
      <circle cx="23" cy="23" r={r} fill="none" stroke="var(--hair)" strokeWidth="4" />
      <motion.circle cx="23" cy="23" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} animate={{ strokeDashoffset: c * (1 - f) }} transition={{ duration: 0.8 }} transform="rotate(-90 23 23)" />
      <text x="23" y="26.5" textAnchor="middle" fontSize="10" fontWeight="700" className="num" fill="var(--text)">{Math.round(v)}</text>
    </svg>
  );
}

function FleetCard({ b }: { b: BatteryPassport }) {
  const sel = useStore((s) => s.selectedBatteryId === b.battery_id);
  const pinned = useStore((s) => s.pinned.includes(b.battery_id));
  return (
    <motion.button layout transition={{ type: 'spring', stiffness: 300, damping: 30 }} onClick={() => { useStore.getState().select(b.battery_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-pressed={sel}
      className={cn('tile group relative p-3.5 text-left transition hover:-translate-y-0.5', sel && 'ring-2 ring-current')}>
      <span className="absolute right-3 top-3 h-2 w-2 rounded-full" style={{ background: RISK_COLOR[b.risk], boxShadow: `0 0 8px ${RISK_COLOR[b.risk]}` }} title={b.risk} />
      <div className="flex items-center gap-3">
        <Ring v={b.soh} color={b.soh < 85 ? '#fb923c' : '#4ade80'} />
        <div className="min-w-0">
          <p className="num flex items-center gap-1 text-[13.5px] font-semibold">{b.battery_id}{pinned && <Pin size={11} className="fill-current" />}</p>
          <p className="num text-[10.5px] text-muted">{b.chemistry} · {b.capacity_kwh} kWh</p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10"><motion.div className="h-full rounded-full" animate={{ width: `${b.soc}%`, background: socColor(b.soc) }} /></div>
        <span className="num w-9 text-right text-[10.5px] text-muted">{Math.round(b.soc)}%</span>
      </div>
      <div className="mt-2.5 flex items-center justify-between">
        <span className="num text-[12px] font-semibold" style={{ color: heatColor(b.pack_temp_c) }}>{b.pack_temp_c.toFixed(1)}°C</span>
        <span className="num text-[10.5px] text-muted">{b.soh_slope_per_week > 0 ? '+' : '−'}{Math.abs(b.soh_slope_per_week).toFixed(2)} %/wk</span>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <VerdictChip status={b.verdict.status} compact />
        <div className="flex -space-x-1.5">
          {b.current_vehicle_id ? (
            <>
              <span className="grid h-6 w-6 place-items-center rounded-full bg-tile ring-2 ring-[var(--card)]"><CarFront size={12} /></span>
              {b.current_driver_id && <span className="ring-2 ring-[var(--card)] rounded-full"><Avatar name={b.current_driver_id.replace('D-', 'D ')} size={24} /></span>}
            </>
          ) : <span className="grid h-6 w-6 place-items-center rounded-full bg-tile ring-2 ring-[var(--card)]"><Plug size={12} /></span>}
        </div>
      </div>
      <p className="num mt-1.5 truncate text-[10px] text-muted">{b.current_vehicle_id ?? b.docked_station_id}{b.current_driver_id ? ` · ${b.current_driver_id}` : ''}</p>
    </motion.button>
  );
}

export function FleetGrid() {
  const { list } = useScoped();
  const lens = useStore((s) => s.lens);
  const [sort, setSort] = useState<'risk' | 'slope' | 'recent'>('risk');
  const items = useMemo(() => {
    const l = list.filter((b) => lensTest(lens, b));
    return l.sort((a, b) =>
      sort === 'risk' ? RISK_RANK[b.risk] - RISK_RANK[a.risk] || b.thermal_derivative_c_per_min - a.thermal_derivative_c_per_min
        : sort === 'slope' ? a.soh_slope_per_week - b.soh_slope_per_week
          : Date.parse(b.custody_since) - Date.parse(a.custody_since));
  }, [list, lens, sort]);
  return (
    <Card id="fleet-grid" i={0} className="p-5" lift={false}>
      <CardHead title="Fleet Passport Grid" sub={`${items.length} batteries · lens ${lens}`} right={
        <div className="flex items-center gap-2">
          <Fresh topic="passport" />
          <div className="pill-seg flex rounded-full p-0.5 text-[11.5px]" role="group" aria-label="Sort">
            {([['risk', 'Risk'], ['slope', 'SoH slope'], ['recent', 'Recency']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setSort(k)} aria-pressed={sort === k} className={cn('rounded-full px-3 py-1.5 font-medium', sort === k ? 'bg-inv text-invfg' : 'text-muted')}>{l}</button>
            ))}
          </div>
        </div>} />
      <div className="mt-4 grid grid-cols-1 gap-3 xs:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
        {items.map((b) => <FleetCard key={b.battery_id} b={b} />)}
      </div>
    </Card>
  );
}

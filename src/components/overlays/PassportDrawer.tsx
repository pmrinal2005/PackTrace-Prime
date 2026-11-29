import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useNotesFor, useSelected } from '@/lib/selectors';
import { fmtClock, fmtDay, fmtStamp, relTime, t, VERDICT } from '@/lib/format';
import { Skel, VerdictChip } from '../ui';
import { TimeSeries, useWidth } from '../charts';

const TABS = ['Identity', 'Health', 'Custody', 'Evidence', 'Notes'] as const;

export function PassportDrawer() {
  const open = useStore((s) => s.drawer);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Identity');
  const close = () => useStore.setState({ drawer: false });
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-[105] bg-black/35 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
          <motion.aside initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 260, damping: 32 }} role="dialog" aria-label="Battery passport"
            className="fixed bottom-0 right-0 top-0 z-[106] flex w-[640px] max-w-full flex-col bg-[var(--bg)] shadow-2xl ring-1 ring-hair md:bottom-3 md:right-3 md:top-3 md:rounded-[28px]" style={{ backdropFilter: 'blur(30px)' }}>
            <Header onClose={close} />
            <div className="flex gap-1 px-5" role="tablist">
              {TABS.map((x) => (
                <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={cn('relative rounded-full px-3.5 py-2 text-[12.5px] font-medium', tab === x ? 'text-invfg' : 'text-muted')}>
                  {tab === x && <motion.span layoutId="drawer-tab" className="absolute inset-0 rounded-full bg-inv" />}
                  <span className="relative">{x}</span>
                </button>
              ))}
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto p-5">
              {tab === 'Identity' && <Identity />}
              {tab === 'Health' && <Health />}
              {tab === 'Custody' && <Ledger />}
              {tab === 'Evidence' && <Scatter />}
              {tab === 'Notes' && <Notes />}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function Header({ onClose }: { onClose: () => void }) {
  const b = useSelected();
  return (
    <div className="flex items-start justify-between p-5 pb-3">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted">Battery Passport</p>
        {b ? <h2 className="display text-[30px] font-semibold leading-tight tracking-tight">{b.battery_id}</h2> : <Skel className="mt-1 h-8 w-32" />}
        {b && <div className="mt-1.5"><VerdictChip status={b.verdict.status} confidence={b.verdict.confidence} /></div>}
      </div>
      <button onClick={onClose} aria-label="Close passport" className="grid h-10 w-10 place-items-center rounded-full tile"><X size={16} /></button>
    </div>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="tile p-3.5"><p className="text-[11px] text-muted">{k}</p><p className="num mt-1 text-[14px] font-semibold">{v}</p></div>;
}

function Identity() {
  const b = useSelected();
  if (!b) return <Skel className="h-40 w-full" />;
  return (
    <div className="grid grid-cols-2 gap-3">
      <KV k="Battery ID" v={b.battery_id} />
      <KV k="Chemistry" v={b.chemistry} />
      <KV k="Capacity" v={`${b.capacity_kwh} kWh`} />
      <KV k="First seen" v={fmtDay(t(b.first_seen))} />
      <KV k="Cycle count" v={b.cycle_count} />
      <KV k="Thermal minutes" v={`${b.carried_counters.thermal_minutes} °C·min`} />
      <KV k="Custody since" v={fmtStamp(t(b.custody_since))} />
      <KV k={b.docked_station_id ? 'Docked at' : 'On vehicle'} v={b.docked_station_id ?? `${b.current_vehicle_id} · ${b.current_driver_id}`} />
      <KV k="Fast-charges 24h" v={b.fast_charge_count_24h} />
      <KV k="Last event" v={relTime(b.ts)} />
    </div>
  );
}

function Health() {
  const b = useSelected();
  const soh = useStore((s) => (b ? s.soh[b.battery_id] : undefined));
  const hist = useStore((s) => (b ? s.history[b.battery_id] : undefined));
  const segments = useStore((s) => s.segments);
  const [ref, w] = useWidth<HTMLDivElement>();
  const now = Date.now();
  const data = useMemo(() => [...(soh ?? []).map((p) => ({ ts: p.ts, v: p.soh })), ...(b ? [{ ts: now, v: b.soh }] : [])], [soh, b]); // eslint-disable-line react-hooks/exhaustive-deps
  const markers = useMemo(() => segments.filter((g) => b && g.battery_id === b.battery_id).map((g) => ({ ts: t(g.start), label: `Swap into ${g.vehicle_id}${g.station_in ? ` @ ${g.station_in}` : ''}`, color: VERDICT[g.verdict].color })), [segments, b]);
  if (!b || !soh) return <Skel className="h-60 w-full" />;
  const x0 = now - 14 * 86400_000;
  return (
    <div ref={ref} className="space-y-5">
      <div>
        <p className="mb-1 text-[12px] font-semibold">SoH over time <span className="font-normal text-muted">(markers = swaps)</span></p>
        <TimeSeries data={data} w={w} h={170} x0={x0} x1={now} color="#4ade80" markers={markers} label="State of health" />
      </div>
      <div>
        <p className="mb-1 text-[12px] font-semibold">Pack temperature, 7 days</p>
        <TimeSeries data={(hist ?? []).map((p) => ({ ts: p.ts, v: p.temp }))} w={w} h={130} x0={now - 7 * 86400_000} x1={now} color="#fb923c" label="Temperature" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <KV k="Voltage spread" v={`${b.cell_voltage_spread_mv} mV`} />
        <KV k="Charge current" v={`${b.charge_current_a} A`} />
        <KV k="SoH slope" v={`${b.soh_slope_per_week} %/wk`} />
      </div>
    </div>
  );
}

function Ledger() {
  const b = useSelected();
  const segments = useStore((s) => s.segments);
  const rows = useMemo(() => segments.filter((g) => b && g.battery_id === b.battery_id).sort((x, y) => t(y.start) - t(x.start)).slice(0, 60), [segments, b]);
  if (!b) return <Skel className="h-60 w-full" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-separate border-spacing-y-1.5 text-[11.5px]">
        <thead className="text-left text-[10.5px] text-muted"><tr><th>Vehicle</th><th>Driver</th><th>Station</th><th>Window</th><th>ΔSoH</th><th>Avg °C</th><th>Harsh</th><th>Verdict</th></tr></thead>
        <tbody>
          {rows.map((g) => (
            <motion.tr layout key={g.start} className="num [&>td]:bg-[var(--tile)] [&>td]:px-2 [&>td]:py-2 [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl">
              <td>{g.vehicle_id}</td><td>{g.driver_id}</td><td>{g.station_in ?? '—'}</td>
              <td>{fmtDay(t(g.start))} {fmtClock(t(g.start))}–{g.end ? fmtClock(t(g.end)) : 'now'}</td>
              <td>{g.soh_delta.toFixed(3)}</td><td>{g.avg_temp}</td><td>{g.harsh_events}</td>
              <td><VerdictChip status={g.verdict} compact /></td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Scatter() {
  const b = useSelected();
  const segments = useStore((s) => s.segments);
  const hist = useStore((s) => (b ? s.history[b.battery_id] : undefined));
  const pts = useMemo(() => {
    if (!b) return [];
    return segments.filter((g) => g.battery_id === b.battery_id).flatMap((g) => {
      const s = t(g.start);
      const e = g.end ? t(g.end) : Date.now();
      const inW = (hist ?? []).filter((p) => p.ts >= s && p.ts <= e);
      if (!inW.length) return [];
      return [{ g, x: g.harsh_events / Math.max(0.5, (e - s) / 3600_000), y: inW.reduce((a, p) => a + p.dtdt, 0) / inW.length }];
    });
  }, [segments, hist, b]);
  if (!b) return <Skel className="h-60 w-full" />;
  const mx = Math.max(1, ...pts.map((p) => p.x)) * 1.1;
  const my = Math.max(1, ...pts.map((p) => p.y)) * 1.1;
  const W = 560, H = 300, L = 40, B = 30;
  return (
    <div>
      <p className="mb-2 text-[12px] font-semibold">Harsh-event rate vs thermal derivative <span className="font-normal text-muted">per custody window</span></p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Correlation scatter">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - 8} y1={H - B - f * (H - B - 10)} y2={H - B - f * (H - B - 10)} stroke="var(--grid-line)" />
            <text x={L - 6} y={H - B - f * (H - B - 10) + 3} textAnchor="end" fontSize="9.5" className="num" fill="var(--muted)">{(f * my).toFixed(1)}</text>
            <text x={L + f * (W - L - 12)} y={H - 10} textAnchor="middle" fontSize="9.5" className="num" fill="var(--muted)">{(f * mx).toFixed(1)}</text>
          </g>
        ))}
        <text x={W / 2} y={H} textAnchor="middle" fontSize="10" fill="var(--muted)">harsh events / h</text>
        <text transform={`translate(10 ${H / 2}) rotate(-90)`} textAnchor="middle" fontSize="10" fill="var(--muted)">dT/dt °C/min</text>
        {pts.map((p, i) => (
          <motion.circle key={p.g.start} initial={{ r: 0 }} animate={{ r: 7 }} transition={{ delay: i * 0.02 }} cx={L + (p.x / mx) * (W - L - 12)} cy={H - B - (p.y / my) * (H - B - 10)} fill={VERDICT[p.g.verdict].color} fillOpacity=".75" stroke="var(--text)" strokeOpacity=".3">
            <title>{`${p.g.vehicle_id} · ${p.g.driver_id} · ${VERDICT[p.g.verdict].label}`}</title>
          </motion.circle>
        ))}
      </svg>
    </div>
  );
}

function Notes() {
  const b = useSelected();
  const notes = useNotesFor(b?.battery_id);
  if (!b) return <Skel className="h-60 w-full" />;
  return (
    <ul className="space-y-3">
      {notes.map((n) => (
        <li key={n.note_id} className="tile p-4">
          <div className="flex items-center justify-between"><VerdictChip status={n.status} confidence={n.confidence} compact /><span className="num text-[11px] text-muted">{relTime(n.ts)}</span></div>
          <p className="mt-2 text-[12.5px] leading-relaxed">{n.narrative}</p>
          <p className="num mt-2 text-[10.5px] text-muted">{n.window.vehicle_id} · {n.window.driver_id} · corr {n.correlation_score.toFixed(2)}</p>
        </li>
      ))}
    </ul>
  );
}

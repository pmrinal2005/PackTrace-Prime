import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BatteryCharging, Bolt, CarFront, Clapperboard, Plug, Repeat2, Search, Shield, Shuffle, Unplug, UserRound, UserX, X, Zap } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { sim, streamControl } from '@/lib/stream';
import { DRIVERS, SCOPES, STATIONS, VEHICLES } from '@/lib/config';
import { RISK_COLOR } from '@/lib/format';
import { ThemeToggle } from '../shell/ThemeToggle';

/* ---------------- toasts ---------------- */
const SEV = { info: '#7C93B5', ok: '#4ADE80', warn: '#FB923C', critical: '#EF4444' } as const;
export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-3 top-16 z-[100] flex w-[330px] max-w-[calc(100vw-24px)] flex-col gap-2 md:top-3">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, x: 80, scale: 0.95 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 80 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }} role="status"
            className="pointer-events-auto relative overflow-hidden rounded-2xl bg-[var(--bg)] py-3 pl-5 pr-3 shadow-2xl ring-1 ring-hair" style={{ backdropFilter: 'blur(20px)' }}>
            <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: SEV[t.severity] }} />
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold">{t.title}</p>
                {t.body && <p className="mt-0.5 line-clamp-2 text-[11.5px] text-muted">{t.body}</p>}
                {t.action && (
                  <button onClick={() => { t.action!.run(); useStore.getState().dismissToast(t.id); }} className="mt-2 rounded-full bg-inv px-3 py-1 text-[11px] font-semibold text-invfg">{t.action.label}</button>
                )}
              </div>
              <button onClick={() => useStore.getState().dismissToast(t.id)} aria-label="Dismiss" className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-black/5 dark:hover:bg-white/10"><X size={13} /></button>
            </div>
            <motion.span className="absolute bottom-0 left-0 h-[2px]" style={{ background: SEV[t.severity] }} initial={{ width: '100%' }} animate={{ width: '0%' }} transition={{ duration: 6, ease: 'linear' }} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- edge light + aria-live ---------------- */
export function EdgeLight() {
  const at = useStore((s) => s.edgeFlashAt);
  const announce = useStore((s) => s.announce);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!at) return;
    setShow(true);
    const t = setTimeout(() => setShow(false), 2100);
    return () => clearTimeout(t);
  }, [at]);
  return (
    <>
      {show && <div key={at} className="edge-light" aria-hidden />}
      <div className="sr-only" aria-live="assertive" role="status">{announce}</div>
    </>
  );
}

/* ---------------- re-key moment ---------------- */
export function ReKeyMoment() {
  const rk = useStore((s) => s.rekey);
  useEffect(() => {
    if (!rk) return;
    const t = setTimeout(() => useStore.setState({ rekey: null }), 6200);
    return () => clearTimeout(t);
  }, [rk?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[72px] z-[85] flex justify-center px-3 md:pl-[100px]">
      <AnimatePresence>
        {rk && (
          <motion.div key={rk.id} initial={{ opacity: 0, y: -24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -16 }} onClick={() => useStore.setState({ rekey: null })}
            className="pointer-events-auto w-[560px] max-w-full cursor-pointer overflow-hidden rounded-3xl bg-[var(--bg)] p-4 shadow-2xl ring-1 ring-hair" style={{ backdropFilter: 'blur(24px)' }} role="status">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 text-[13px] font-semibold"><Repeat2 size={15} /> Atomic re-key <span className="num text-[11px] font-normal text-muted">@ {rk.station_id}</span></p>
              {rk.reordered && <span className="flex items-center gap-1 rounded-full bg-[#f59e0b]/20 px-2.5 py-1 text-[10.5px] font-semibold text-[#b45309] dark:text-[#fbbf24]"><Shuffle size={11} /> reordered</span>}
            </div>
            <div className="relative mt-3 aspect-[520/140] w-full">
              <svg viewBox="0 0 520 140" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
                <defs><linearGradient id="rib" x1="0" x2="1"><stop offset="0" stopColor="#4ade80" stopOpacity=".2" /><stop offset="1" stopColor="#4ade80" /></linearGradient></defs>
                <rect x="0" y="18" width="520" height="32" rx="12" fill="var(--tile)" />
                <rect x="0" y="94" width="520" height="32" rx="12" fill="var(--tile)" />
                <text x="12" y="38" fontSize="11" fontWeight="700" className="num" fill="var(--text)">{rk.from_vehicle ?? 'dock'}</text>
                <text x="12" y="114" fontSize="11" fontWeight="700" className="num" fill="var(--text)">{rk.to_vehicle}</text>
                <motion.path d="M118 34 C 118 -20, 310 -10, 310 108" fill="none" stroke="url(#rib)" strokeWidth="5" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 6px #4ade80)' }} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, delay: 0.25, ease: 'easeInOut' }} />
                <motion.rect x="310" y="98" height="24" rx="8" fill="#4ade80" fillOpacity=".35" initial={{ width: 0 }} animate={{ width: 196 }} transition={{ delay: 1.9, duration: 0.9, ease: 'easeOut' }} />
              </svg>
              <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }} className="num absolute left-[24%] top-[-4%] rounded-full bg-[#4ade80]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#15803d] dark:text-[#4ade80]">key: {rk.to_vehicle} → {rk.battery_id}</motion.span>
              <motion.span
                className="num absolute z-10 -ml-8 -mt-3 rounded-full bg-inv px-2.5 py-0.5 text-[10.5px] font-semibold text-invfg shadow-lg"
                initial={{ left: '22.7%', top: '24%' }}
                animate={{ left: ['22.7%', '22.7%', '38%', '59.5%', '59.5%'], top: ['24%', '4%', '-6%', '30%', '77%'], scale: [1, 1.1, 1.1, 1.04, 1] }}
                transition={{ duration: 1.7, delay: 0.2, times: [0, 0.18, 0.5, 0.82, 1], ease: 'easeInOut' }}
              >
                {rk.battery_id}
              </motion.span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-muted">Counters travel with the battery key and never reset.</p>
              <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.9 }} className="num rounded-full bg-[#0a0a0a] px-2.5 py-1 text-[10px] font-semibold text-white dark:bg-white dark:text-black">
                {rk.carried.cycles} cycles · {rk.carried.thermal_minutes} °C·min
              </motion.span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- command palette ---------------- */
export function CommandPalette() {
  const open = useStore((s) => s.palette);
  const batteries = useStore((s) => s.batteries);
  const vehicles = useStore((s) => s.vehicles);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const close = () => useStore.setState({ palette: false });
  useEffect(() => { if (open) { setQ(''); setI(0); } }, [open]);

  const items = useMemo(() => {
    const out: { key: string; icon: React.ReactNode; label: string; sub: string; dot: string; run: () => void }[] = [];
    const sel = (id: string) => { useStore.getState().select(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    Object.values(batteries).forEach((b) => out.push({ key: b.battery_id, icon: <BatteryCharging size={15} />, label: b.battery_id, sub: `Battery · ${b.verdict.status.replace(/_/g, ' ').toLowerCase()} · SoH ${b.soh.toFixed(1)}%`, dot: RISK_COLOR[b.risk], run: () => sel(b.battery_id) }));
    VEHICLES.forEach((v) => { const p = vehicles[v]; out.push({ key: v, icon: <CarFront size={15} />, label: v, sub: `Vehicle · ${p ? `${p.battery_id} · ${p.speed} km/h` : 'offline'}`, dot: p ? '#4ade80' : '#9ca3af', run: () => p && sel(p.battery_id) }); });
    DRIVERS.forEach((d) => { const b = Object.values(batteries).find((x) => x.current_driver_id === d.id); out.push({ key: d.id, icon: <UserRound size={15} />, label: d.name, sub: `Driver ${d.id}${b ? ` · on ${b.battery_id}` : ' · off shift'}`, dot: b ? RISK_COLOR[b.risk] : '#9ca3af', run: () => b && sel(b.battery_id) }); });
    STATIONS.forEach((s) => { const n = Object.values(batteries).filter((x) => x.docked_station_id === s.id); out.push({ key: s.id, icon: <Plug size={15} />, label: s.name, sub: `Station ${s.id} · ${n.length}/${s.bays} bays`, dot: '#4ade80', run: () => { if (n[0]) useStore.getState().select(n[0].battery_id); document.getElementById('live-map')?.scrollIntoView({ behavior: 'smooth' }); } }); });
    const s = q.trim().toLowerCase();
    return (s ? out.filter((x) => `${x.label} ${x.sub}`.toLowerCase().includes(s)) : out).slice(0, 9);
  }, [batteries, vehicles, q]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[110] flex items-start justify-center bg-black/40 px-3 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div initial={{ y: -16, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: -10, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="w-[560px] max-w-full overflow-hidden rounded-3xl bg-[var(--bg)] shadow-2xl ring-1 ring-hair" role="dialog" aria-label="Command palette">
            <div className="flex items-center gap-3 border-b border-hair px-5 py-4">
              <Search size={17} className="text-muted" />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search batteries, vehicles, drivers, stations" aria-label="Search"
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
                  if (e.key === 'Enter') { items[i]?.run(); close(); }
                  if (e.key === 'Escape') close();
                }}
                className="flex-1 bg-transparent text-[14px] outline-none" />
              <kbd className="num rounded bg-black/[.06] px-1.5 py-0.5 text-[10px] dark:bg-white/10">esc</kbd>
            </div>
            <ul className="scroll-thin max-h-[52vh] overflow-y-auto p-2">
              {items.map((it, k) => (
                <li key={it.key}>
                  <button onMouseEnter={() => setI(k)} onClick={() => { it.run(); close(); }} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left', k === i && 'bg-black/[.06] dark:bg-white/10')}>
                    <span className="grid h-8 w-8 place-items-center rounded-lg tile">{it.icon}</span>
                    <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{it.label}</span><span className="block truncate text-[11px] text-muted">{it.sub}</span></span>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: it.dot, boxShadow: `0 0 8px ${it.dot}` }} />
                  </button>
                </li>
              ))}
              {!items.length && <li className="px-4 py-8 text-center text-[12.5px] text-muted">No live entity matches “{q}”.</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- settings ---------------- */
export function SettingsPanel() {
  const open = useStore((s) => s.settings);
  const pinnedRaw = useStore((s) => s.sidebarPinned);
  const pinned = pinnedRaw === true;
  const radar = useStore((s) => s.stretchRadar);
  const scopeId = useStore((s) => s.scopeId);
  const close = () => useStore.setState({ settings: false });
  const Row = ({ label, sub, children }: { label: string; sub: string; children: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-4 py-3.5"><div><p className="text-[13.5px] font-medium">{label}</p><p className="text-[11.5px] text-muted">{sub}</p></div>{children}</div>
  );
  const Sw = ({ on, set }: { on: boolean; set: () => void }) => (
    <button role="switch" aria-checked={on} onClick={set} className={cn('relative h-7 w-12 rounded-full transition', on ? 'bg-[#4ade80]' : 'bg-black/15 dark:bg-white/20')}><span className="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" style={{ left: on ? 24 : 4 }} /></button>
  );
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 px-3 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div initial={{ scale: 0.95, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="w-[440px] max-w-full rounded-3xl bg-[var(--bg)] p-6 shadow-2xl ring-1 ring-hair" role="dialog" aria-label="Settings">
            <div className="flex items-center justify-between"><h2 className="text-[17px] font-semibold">Settings</h2><button onClick={close} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full tile"><X size={14} /></button></div>
            <div className="mt-2 divide-y divide-hair">
              <Row label="Theme" sub="Light follows the Mercedes layout, dark the VinFast one"><ThemeToggle /></Row>
              <Row label="Pin side panel open" sub="Sidebar expands on hover by default; toggle to keep pinned"><Sw on={pinned} set={() => useStore.setState({ sidebarPinned: !pinned })} /></Row>
              <Row label="Station Safety Radar" sub="Feature flag: stretchRadar"><Sw on={radar} set={() => useStore.setState({ stretchRadar: !radar })} /></Row>
              <Row label="Network scope" sub="Filters fleet, grid and matrix">
                <select value={scopeId} onChange={(e) => useStore.setState({ scopeId: e.target.value })} className="rounded-xl bg-tile px-3 py-2 text-[12.5px] ring-1 ring-hair" aria-label="Scope">
                  {SCOPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </Row>
            </div>
            <p className="mt-3 text-[11px] text-muted">Shortcuts: J/K batteries · / agent · ⌘K search · G then A alerts · D demo director</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- demo director ---------------- */
const SCENARIOS = [
  { id: 'aggressive', label: 'Aggressive Driver', sub: 'Harsh events spike, verdict → driver', icon: UserX },
  { id: 'exonerated', label: 'Exonerated', sub: 'Calm driving, slope negative', icon: Shield },
  { id: 'swap', label: 'Swap + Re-key', sub: 'Counters preserved', icon: Repeat2 },
  { id: 'ooo', label: 'Out-of-order Swap', sub: 'Late event reslots timeline', icon: Shuffle },
  { id: 'fastcharge', label: 'Fast-Charge Cluster', sub: 'Amber bolt state', icon: Bolt },
  { id: 'contagion', label: 'Contagion', sub: 'Radar arcs at ST-01', icon: Zap },
] as const;

const LIVE = process.env.NEXT_PUBLIC_MOCK === '0';

export function DemoDirector() {
  const open = useStore((s) => s.director);
  const sel = useStore((s) => s.selectedBatteryId);
  const close = () => useStore.setState({ director: false });
  const run = async (id: string) => {
    if (!sel && id !== 'choreography') return;
    const label = id === 'choreography' ? '90-second choreography' : SCENARIOS.find((s) => s.id === id)?.label;
    if (sim) {
      sim.scenario(id, sel!);
      useStore.getState().toast({ severity: 'info', title: `Scenario · ${label}`, body: `Applied to ${sel}` });
    } else if (LIVE) {
      // live: queue the scenario; packtraceproducer injects the real anomaly into raw Kafka topics within ~1 s
      try {
        const r = await fetch('/api/demo/scenario', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenario: id, batteryId: sel }) });
        if (!r.ok) throw new Error(String(r.status));
        useStore.getState().toast({ severity: 'info', title: `Scenario · ${label}`, body: `Injected into Condense Kafka · target ${sel}` });
      } catch {
        useStore.getState().toast({ severity: 'warn', title: 'Scenario not injected', body: 'Live pipeline unreachable or command rejected.' });
        return;
      }
    } else return;
    if (id === 'contagion' || id === 'choreography') setTimeout(() => document.getElementById('radar')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), id === 'contagion' ? 400 : 85_000);
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.aside initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="fixed bottom-20 left-3 z-[95] max-h-[calc(100vh-110px)] w-[300px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-3xl bg-[var(--bg)] p-4 shadow-2xl ring-1 ring-hair md:bottom-4 md:left-[110px]" aria-label="Demo director">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 text-[13px] font-semibold"><Clapperboard size={15} /> Demo Director</p>
            <button onClick={close} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-full tile"><X size={13} /></button>
          </div>
          <p className="num mt-1 text-[11px] text-muted">{sim ? `Target ${sel ?? '…'}` : LIVE ? `Live Condense · Target ${sel ?? '…'}` : 'Simulator starting…'}</p>
          <div className="mt-3 grid gap-1.5">
            {SCENARIOS.map((s) => (
              <button key={s.id} disabled={(!sim && !LIVE) || (s.id === 'contagion' && !useStore.getState().stretchRadar)} onClick={() => void run(s.id)} className="tile flex items-center gap-3 px-3 py-2 text-left transition hover:-translate-y-px disabled:opacity-40">
                <s.icon size={15} strokeWidth={1.6} />
                <span className="leading-tight"><span className="block text-[12.5px] font-semibold">{s.label}</span><span className="block text-[10.5px] text-muted">{s.sub}</span></span>
              </button>
            ))}
            {LIVE && !sim && (
              <button onClick={() => void run('choreography')} className="tile flex items-center gap-3 px-3 py-2 text-left transition hover:-translate-y-px"><Clapperboard size={15} strokeWidth={1.6} /><span className="leading-tight"><span className="block text-[12.5px] font-semibold">Run 90s Choreography</span><span className="block text-[10.5px] text-muted">Swap → late swap → guilty → exonerated → contagion</span></span></button>
            )}
            <button onClick={() => streamControl.disconnect(12000)} className="tile flex items-center gap-3 px-3 py-2 text-left"><Unplug size={15} strokeWidth={1.6} /><span className="leading-tight"><span className="block text-[12.5px] font-semibold">Drop connection (12s)</span><span className="block text-[10.5px] text-muted">Shows Reconnecting, then Stale</span></span></button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

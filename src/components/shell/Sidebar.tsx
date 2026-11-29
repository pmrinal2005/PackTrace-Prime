import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, ArrowRight, BatteryCharging, Bell, ChevronRight, LayoutGrid, MapPin, Repeat2, Scale, Settings, Settings2, Command, Clapperboard } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useCounts } from '@/lib/selectors';
import { USER } from '@/lib/config';
import { Avatar, Num, Sparkline } from '../ui';
import { ThemeToggle } from './ThemeToggle';
import { useNow } from '@/lib/selectors';

export const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, target: 'top' },
  { id: 'batteries', label: 'Batteries', icon: BatteryCharging, target: 'fleet-grid' },
  { id: 'custody', label: 'Custody', icon: Repeat2, target: 'custody-timeline' },
  { id: 'alerts', label: 'Alerts', icon: Bell, target: 'alert-feed' },
  { id: 'verdicts', label: 'Verdicts', icon: Scale, target: 'correlation' },
  { id: 'stations', label: 'Stations', icon: MapPin, target: 'live-map' },
  { id: 'pipeline', label: 'Pipeline', icon: Activity, target: 'pipeline' },
  { id: 'settings', label: 'Settings', icon: Settings, target: 'settings' },
] as const;

export function goTo(target: string) {
  if (target === 'settings') return useStore.setState({ settings: true });
  if (target === 'top') return window.scrollTo({ top: 0, behavior: 'smooth' });
  const el = document.getElementById(target);
  if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 16, behavior: 'smooth' });
}

function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <rect x="3" y="11" width="38" height="26" rx="8" className="fill-[#0a0a0a] dark:fill-white" />
      <rect x="41" y="19" width="4" height="10" rx="2" className="fill-[#0a0a0a] dark:fill-white" />
      <circle cx="22" cy="24" r="8" className="stroke-white dark:stroke-black" strokeWidth="1.8" strokeDasharray="2.4 2.4" />
      <path d="M19.5 24.3l2.2 2.2 4.1-4.6" className="stroke-[#4ade80]" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function badgeFor(id: string, c: ReturnType<typeof useCounts>): { v?: number; dot?: 'ok' | 'warn'; pulse?: boolean } {
  switch (id) {
    case 'batteries': return { v: c.atRisk };
    case 'custody': return { v: c.swaps60 };
    case 'alerts': return { v: c.unacked, pulse: true };
    case 'verdicts': return { v: c.disputes };
    case 'stations': return { v: c.stations };
    case 'pipeline': return { dot: c.pipelineOk ? 'ok' : 'warn' };
    default: return {};
  }
}

function PipelineMini() {
  const eps = useStore((s) => s.epsHistory);
  const p = useStore((s) => s.pipeline);
  return (
    <div className="tile relative overflow-hidden p-3">
      <div className="relative mb-2 h-[58px] overflow-hidden rounded-xl bg-black/90">
        <div className="absolute inset-0" style={{ background: 'radial-gradient(60px 40px at 50% 60%, rgba(74,222,128,.55), transparent 70%)' }} />
        <svg viewBox="0 0 120 58" className="relative h-full w-full" aria-hidden>
          <rect x="26" y="16" width="62" height="28" rx="7" fill="#17181a" stroke="#4ade80" strokeOpacity=".7" />
          <rect x="88" y="25" width="5" height="10" rx="2" fill="#4ade80" fillOpacity=".8" />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={31 + i * 11} y="21" width="8" height="18" rx="2" fill="#4ade80" fillOpacity={0.3 + i * 0.14} />
          ))}
        </svg>
      </div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Pipeline Pulse</p>
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="flex items-baseline gap-1">
            {p ? <Num value={p.events_per_sec} className="text-[20px] font-semibold" better="none" /> : <span className="skel inline-block h-5 w-12" />}
            <span className="text-[10px] text-muted">ev/s</span>
          </div>
          <p className="num text-[10.5px] text-muted">p95 {p ? `${p.p95_latency_ms} ms` : '…'}</p>
        </div>
        <Sparkline data={eps} w={62} h={28} />
      </div>
      <button onClick={() => goTo('pipeline')} className="mt-2.5 flex w-full items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-[12px] font-medium ring-1 ring-hair transition hover:bg-black/5 dark:hover:bg-white/10">
        Explore Now <ArrowRight size={14} />
      </button>
    </div>
  );
}

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export function Sidebar() {
  const theme = useStore((s) => s.theme);
  const pinned = useStore((s) => s.sidebarPinned);
  const [hover, setHover] = useState(false);
  const [active, setActive] = useState('overview');
  const [menu, setMenu] = useState(false);
  const c = useCounts();
  const now = useNow(60_000);
  const xl = useMedia('(min-width: 1280px)');
  const expandedBase = xl && (theme === 'dark' || pinned);
  const expanded = expandedBase || hover;

  useEffect(() => {
    const on = () => {
      let cur = 'overview';
      for (const n of NAV) {
        if (n.target === 'top' || n.target === 'settings') continue;
        const el = document.getElementById(n.target);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.45) cur = n.id;
      }
      setActive(cur);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  const shift = useMemo(() => {
    const d = new Date(now);
    const slot = d.getHours() < 12 ? 'A' : d.getHours() < 18 ? 'B' : 'C';
    return `SH-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${slot}`;
  }, [now]);

  return (
    <>
      <aside
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => {
          setHover(false);
          setMenu(false);
        }}
        className={cn(
          'fixed bottom-3 left-3 top-3 z-40 hidden flex-col rounded-[28px] card py-4 transition-[width] duration-300 md:flex',
          expanded ? 'w-[232px] px-3' : 'w-[88px] px-2.5',
          hover && !expandedBase && 'shadow-2xl',
        )}
        style={{ backdropFilter: expanded ? undefined : undefined }}
      >
        <div className={cn('mb-3 flex items-center gap-2.5', expanded ? 'px-2' : 'justify-center')}>
          <LogoMark size={expanded ? 36 : 44} />
          {expanded && <span className="display text-[17px] font-semibold tracking-tight">PackTrace</span>}
        </div>

        <nav className={cn('flex flex-1 flex-col overflow-y-auto scroll-thin', expanded ? 'gap-0.5' : 'items-center gap-1')} aria-label="Primary">
          {NAV.map((n) => {
            const on = active === n.id;
            const b = badgeFor(n.id, c);
            const Icon = n.icon;
            return (
              <button
                key={n.id}
                onClick={() => {
                  setActive(n.id);
                  goTo(n.target);
                }}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'group relative transition',
                  expanded
                    ? cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px]', on ? 'bg-black/[.06] font-semibold ring-1 ring-hair dark:bg-white/10' : 'text-muted hover:bg-black/[.04] hover:text-ink dark:hover:bg-white/5')
                    : cn('flex h-[62px] w-[64px] flex-col items-center justify-center gap-1 rounded-[18px] text-[10.5px]', on ? 'bg-inv text-invfg shadow-lg' : 'text-muted hover:bg-black/[.04] dark:hover:bg-white/5'),
                )}
              >
                <span className="relative">
                  <Icon size={expanded ? 18 : 20} strokeWidth={1.5} className="transition group-hover:scale-110" />
                  {!expanded && b.v !== undefined && b.v > 0 && (
                    <span className="num absolute -right-2.5 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-[#ef4444] px-1 text-[9px] font-semibold text-white">{b.v}</span>
                  )}
                  {!expanded && b.dot && <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full" style={{ background: b.dot === 'ok' ? '#4ade80' : '#facc15' }} />}
                </span>
                {expanded ? <span className="flex-1 text-left">{n.label}</span> : <span>{n.label}</span>}
                {expanded && b.v !== undefined && (
                  <span key={b.pulse ? b.v : 0} className={cn('num grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-semibold', b.pulse && b.v > 0 ? 'bg-[#ef4444] text-white pop-once' : 'bg-black/[.07] dark:bg-white/10')}>{b.v}</span>
                )}
                {expanded && b.dot && <span className="h-2 w-2 rounded-full" style={{ background: b.dot === 'ok' ? '#4ade80' : '#facc15', boxShadow: `0 0 8px ${b.dot === 'ok' ? '#4ade80' : '#facc15'}` }} />}
              </button>
            );
          })}
          {expanded && (
            <div className="mt-3">
              <PipelineMini />
            </div>
          )}
        </nav>

        <div className={cn('mt-3 flex flex-col gap-3', !expanded && 'items-center')}>
          <ThemeToggle />
          {expanded ? (
            <div className="relative">
              <button onClick={() => setMenu((m) => !m)} className="tile flex w-full items-center gap-2.5 p-2 text-left">
                <Avatar name={USER.name} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold">{USER.name}</span>
                  <span className="block truncate text-[10.5px] text-muted">{USER.role}</span>
                  <span className="num block truncate text-[10px] text-muted">{shift}</span>
                </span>
                <ChevronRight size={15} className={cn('text-muted transition', menu && '-rotate-90')} />
              </button>
              <AnimatePresence>
                {menu && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="card absolute bottom-full left-0 right-0 mb-2 p-1.5 text-[12.5px] shadow-xl">
                    {[
                      { l: 'Settings', i: Settings2, f: () => useStore.setState({ settings: true }) },
                      { l: 'Command palette', i: Command, f: () => useStore.setState({ palette: true }) },
                      { l: 'Demo Director', i: Clapperboard, f: () => useStore.setState({ director: true }) },
                    ].map((m) => (
                      <button key={m.l} onClick={() => { m.f(); setMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-black/5 dark:hover:bg-white/10">
                        <m.i size={14} strokeWidth={1.5} /> {m.l}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <Avatar name={USER.name} size={36} />
          )}
        </div>
      </aside>

      {/* mobile bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-50 flex justify-around border-t border-hair bg-[var(--bg)]/95 px-2 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur md:hidden" aria-label="Primary mobile">
        {NAV.filter((n) => ['overview', 'batteries', 'alerts', 'verdicts', 'pipeline'].includes(n.id)).map((n) => {
          const b = badgeFor(n.id, c);
          return (
            <button key={n.id} onClick={() => { setActive(n.id); goTo(n.target); }} className={cn('relative flex w-16 flex-col items-center gap-0.5 rounded-xl py-1 text-[10px]', active === n.id ? 'text-ink' : 'text-muted')}>
              <span className={cn('grid h-7 w-10 place-items-center rounded-full', active === n.id && 'bg-inv text-invfg')}>
                <n.icon size={17} strokeWidth={1.5} />
              </span>
              {n.label}
              {b.v !== undefined && b.v > 0 && <span className="num absolute right-2 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#ef4444] px-1 text-[9px] font-semibold text-white">{b.v}</span>}
            </button>
          );
        })}
      </nav>
    </>
  );
}

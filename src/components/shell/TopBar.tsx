import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Check, ChevronDown, MapPin, Search, WifiOff } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useCounts, useNow } from '@/lib/selectors';
import { SCOPES, USER } from '@/lib/config';
import { relTime } from '@/lib/format';
import type { Lens } from '@/lib/types';
import { Avatar } from '../ui';
import { MobileSidebarButton } from './Sidebar';

const LENSES: { id: Lens; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'risk', label: 'At Risk' },
  { id: 'disputed', label: 'Disputed' },
  { id: 'transit', label: 'In Transit' },
  { id: 'docked', label: 'Docked' },
];

export function FleetLens() {
  const lens = useStore((s) => s.lens);
  const c = useCounts();
  return (
    <div role="tablist" aria-label="Fleet lens" className="pill-seg scroll-thin flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1">
      {LENSES.map((l) => {
        const on = lens === l.id;
        return (
          <button key={l.id} role="tab" aria-selected={on} onClick={() => useStore.setState({ lens: l.id })} className={cn('relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors', on ? 'text-invfg' : 'text-muted hover:text-ink')}>
            {on && <motion.span layoutId="lens-pill" className="absolute inset-0 rounded-full bg-inv shadow-md" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="relative">{l.label}</span>
            <span className={cn('num relative grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold', on ? 'bg-white/20 dark:bg-black/10' : 'bg-black/[.06] dark:bg-white/10')}>{c.lens[l.id]}</span>
          </button>
        );
      })}
    </div>
  );
}

function Pop({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.16 }} className={cn('card absolute right-0 top-full z-50 mt-2 overflow-hidden p-1.5 shadow-2xl', className)} style={{ background: 'var(--card)', backdropFilter: 'blur(30px)' }}>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function ScopePill() {
  const [open, setOpen] = useState(false);
  const scopeId = useStore((s) => s.scopeId);
  const scope = SCOPES.find((s) => s.id === scopeId) ?? SCOPES[0];
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="card flex items-center gap-2.5 !rounded-full py-2 pl-3 pr-3.5 text-left" aria-haspopup="listbox" aria-expanded={open}>
        <MapPin size={16} strokeWidth={1.5} />
        <span className="leading-tight">
          <span className="block max-w-[96px] truncate sm:max-w-[170px] text-[12.5px] font-medium">{scope.label}</span>
          <span className="flex items-center gap-1 text-[10px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
            <span className="num">{scope.stations.length}</span> stations online
          </span>
        </span>
        <ChevronDown size={14} className={cn('text-muted transition', open && 'rotate-180')} />
      </button>
      <Pop open={open} onClose={() => setOpen(false)} className="w-[250px]">
        {SCOPES.map((s) => (
          <button key={s.id} onClick={() => { useStore.setState({ scopeId: s.id }); setOpen(false); }} className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] hover:bg-black/5 dark:hover:bg-white/10">
            <span>
              {s.label}
              <span className="block text-[10.5px] text-muted">{s.stations.length} stations online</span>
            </span>
            {s.id === scopeId && <Check size={15} />}
          </button>
        ))}
      </Pop>
    </div>
  );
}

export function BellPopover() {
  const [open, setOpen] = useState(false);
  const alerts = useStore((s) => s.alerts);
  const bellAt = useStore((s) => s.bellAt);
  const c = useCounts();
  const now = useNow(1000);
  const top = alerts.slice(0, 5);
  const sev = { info: '#7C93B5', warn: '#FB923C', critical: '#EF4444' };
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`${c.unacked} unread alerts`} className="card relative grid h-11 w-11 place-items-center !rounded-full">
        <span key={bellAt} className={cn('grid place-items-center', bellAt && Date.now() - bellAt < 1500 && 'shake-once')}>
          <Bell size={18} strokeWidth={1.5} />
        </span>
        {c.unacked > 0 && (
          <span key={c.unacked} className="num pop-once absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#ef4444] px-1 text-[10px] font-semibold text-white">{c.unacked}</span>
        )}
      </button>
      <Pop open={open} onClose={() => setOpen(false)} className="w-[330px] max-w-[88vw]">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-[13px] font-semibold">Thermal alerts</span>
          <span className="num text-[11px] text-muted">{c.unacked} unread</span>
        </div>
        {top.map((a) => (
          <button key={a.alert_id} onClick={() => { useStore.getState().select(a.battery_id); setOpen(false); }} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10', a.acked && 'opacity-55')}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: sev[a.severity], boxShadow: `0 0 8px ${sev[a.severity]}` }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium">{a.battery_id} · {a.type.replace(/_/g, ' ').toLowerCase()}</span>
              <span className="num block text-[10.5px] text-muted">dT/dt {a.thermal_derivative} · {relTime(a.ts, now)}</span>
            </span>
            {a.acked && <Check size={14} className="text-muted" />}
          </button>
        ))}
        {!top.length && <div className="skel m-2 h-10" />}
      </Pop>
    </div>
  );
}

function ConnectionChip() {
  const conn = useStore((s) => s.connection);
  const last = useStore((s) => s.lastEventAt);
  const source = useStore((s) => s.dataSource);
  const now = useNow(1000);
  const stale = conn === 'live' && now - last > 10_000;
  const simulated = source === 'fallback-sim' || source === 'fallback-error'; // live mode, but Supabase has no usable data yet
  const state = conn === 'reconnecting' ? 'Reconnecting' : stale ? 'Stale' : simulated ? 'Simulated' : 'Live';
  const color = state === 'Live' ? '#4ADE80' : state === 'Simulated' ? '#60A5FA' : state === 'Stale' ? '#FACC15' : '#FB923C';
  return (
    <span role="status" className="card inline-flex items-center gap-2 !rounded-full px-3 py-2 text-[11.5px] font-medium">
      {state === 'Live' || state === 'Simulated' ? <span className="h-2 w-2 rounded-full" style={{ background: color, color, animation: 'pulse-ring 1.6s ease-out infinite' }} /> : <WifiOff size={13} style={{ color }} />}
      {state}
      <span className="num text-muted">{Math.max(0, Math.round((now - last) / 1000))}s</span>
    </span>
  );
}

export function TopBar() {
  return (
    <header className="relative z-30 grid grid-cols-1 items-center gap-3 xl:grid-cols-[1fr_auto_1fr]">
      <div className="hidden items-center gap-2 xl:flex">
        <ConnectionChip />
        <button onClick={() => useStore.setState({ palette: true })} className="card hidden items-center gap-2 !rounded-full px-3.5 py-2 text-[12px] text-muted 2xl:flex" aria-label="Open command palette">
          <Search size={14} strokeWidth={1.5} /> Search <kbd className="num rounded bg-black/[.06] px-1.5 py-0.5 text-[10px] dark:bg-white/10">⌘K</kbd>
        </button>
      </div>
      <div className="flex justify-center"><FleetLens /></div>
      <div className="flex flex-wrap items-center justify-between gap-2 xl:justify-end">
        <div className="flex items-center gap-2 xl:hidden">
          <MobileSidebarButton />
          <ConnectionChip />
        </div>
        <div className="flex items-center gap-2">
          <ScopePill />
          <BellPopover />
          <div className="relative">
            <span className="absolute -inset-[3px] rounded-full ring-2 ring-[#4ade80]/80" />
            <Avatar name={USER.name} size={42} />
          </div>
        </div>
      </div>
    </header>
  );
}


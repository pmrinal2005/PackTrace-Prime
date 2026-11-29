import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Repeat2, Shuffle } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { fmtClock } from '@/lib/format';
import { Card, CardHead, Fresh, Skel } from '../ui';

const tag = (v?: string) => (v ? v.slice(-3) : '—');

export function LastSwapCard() {
  const sw = useStore((s) => s.swaps.at(-1));
  const [open, setOpen] = useState(false);
  if (!sw) return <Card i={5} className="p-5"><Skel className="h-14 w-full" /></Card>;
  return (
    <Card i={5} className="p-4">
      <CardHead title="Last Swap Handoff" sub={`${sw.battery_inserted} carried over`} right={<Fresh topic="swap" />} />
      <div className="tile mt-2.5 flex items-center gap-3 p-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-black/[.05] dark:bg-white/10"><Repeat2 size={16} strokeWidth={1.5} /></span>
        <motion.div key={sw.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="min-w-0 flex-1">
          <p className="num truncate text-[13.5px] font-semibold">{sw.old_vehicle ?? 'dock'} → {sw.vehicle_id}</p>
          <p className="num truncate text-[11px] text-muted">{sw.station_id} · {fmtClock(Date.parse(sw.swap_ts))}</p>
        </motion.div>
        <div className="relative h-8 w-[52px] shrink-0" aria-hidden>
          <AnimatePresence mode="popLayout">
            <motion.span key={sw.id + 'a'} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 0.55, scale: 1 }} className="num absolute left-0 top-0 grid h-8 w-8 place-items-center rounded-full bg-[#7c93b5] text-[10px] font-semibold text-white ring-2 ring-[var(--card)]">{tag(sw.old_vehicle)}</motion.span>
            <motion.span key={sw.id + 'b'} initial={{ opacity: 0, scale: 0.6, x: -16 }} animate={{ opacity: 1, scale: 1, x: 0 }} transition={{ type: 'spring', delay: 0.15 }} className="num absolute left-5 top-0 grid h-8 w-8 place-items-center rounded-full bg-[#10b981] text-[10px] font-semibold text-white ring-2 ring-[var(--card)]">{tag(sw.vehicle_id)}</motion.span>
          </AnimatePresence>
        </div>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Toggle swap details" className="grid h-8 w-8 place-items-center rounded-full bg-black/[.05] dark:bg-white/10">
          <ChevronDown size={15} className={cn('transition', open && 'rotate-180')} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="grid grid-cols-3 gap-2 pt-3">
              <div className="tile p-2.5"><p className="num text-[13px] font-semibold">{sw.carried_counters?.cycles ?? '—'}</p><p className="text-[10px] text-muted">cycles carried</p></div>
              <div className="tile p-2.5"><p className="num text-[13px] font-semibold">{sw.carried_counters?.thermal_minutes ?? '—'}</p><p className="text-[10px] text-muted">°C·min carried</p></div>
              <div className="tile p-2.5"><p className="num text-[13px] font-semibold">{sw.latency_ms ?? '—'} ms</p><p className="text-[10px] text-muted">swap latency</p></div>
            </div>
            {sw.reordered && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#f59e0b]/20 px-2.5 py-1 text-[11px] font-semibold text-[#b45309] dark:text-[#fbbf24]">
                <Shuffle size={12} /> reordered · arrived {Math.round(sw.late_by_ms / 1000)}s late
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {sw.reordered && !open && (
        <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#f59e0b]/20 px-2.5 py-1 text-[11px] font-semibold text-[#b45309] dark:text-[#fbbf24]">
          <Shuffle size={12} /> reordered
        </p>
      )}
    </Card>
  );
}

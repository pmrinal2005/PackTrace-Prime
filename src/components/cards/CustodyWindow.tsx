import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Pencil } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useNow, useSelected, useWindowVerdict } from '@/lib/selectors';
import { fmtRange, VERDICT, t } from '@/lib/format';
import { Card, CardHead, Skel } from '../ui';

const DAY = 86400_000;
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function CustodyWindow() {
  const b = useSelected();
  const wv = useWindowVerdict();
  const segments = useStore((s) => s.segments);
  const harsh = useStore((s) => s.harsh);
  const win = useStore((s) => s.window);
  const now = useNow(30_000);
  const anchor = useRef<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  const today = startOfDay(now);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => today - (6 - i) * DAY), [today]);
  const mine = useMemo(() => segments.filter((s) => b && s.battery_id === b.battery_id), [segments, b]);
  const density = useMemo(() => days.map((d) => harsh.filter((h) => b && h.battery_id === b.battery_id && h.ts >= d && h.ts < d + DAY).length), [days, harsh, b]);
  const maxDensity = Math.max(1, ...density);

  if (!b || !wv) return <Card id="custody-window" i={4} className="p-5"><Skel className="mb-3 h-5 w-32" /><Skel className="h-12 w-full" /><Skel className="mt-3 h-20 w-full" /></Card>;

  const range = win ?? { start: wv.start, end: wv.end };
  const selected = (d: number) => d + DAY > range.start && d <= range.end && (win ? true : d === startOfDay(range.start) || d === startOfDay(range.end));
  const activeDay = active ?? days[6];

  const setWin = (start: number, end: number) => useStore.setState({ window: { start, end: Math.min(end, Date.now()) }, recomputedAt: Date.now() });
  const clickDay = (i: number) => {
    setActive(i);
    if (anchor.current === null) {
      anchor.current = i;
      setWin(days[i], days[i] + DAY);
    } else {
      const a = Math.min(anchor.current, i);
      const z = Math.max(anchor.current, i);
      anchor.current = null;
      setWin(days[a], days[z] + DAY);
    }
  };

  const slots = Array.from({ length: 8 }, (_, k) => {
    const s = activeDay + k * 3 * 3600_000;
    const e = s + 3 * 3600_000;
    let best: (typeof mine)[number] | undefined;
    let bo = 0;
    mine.forEach((g) => {
      const o = Math.min(e, g.end ? t(g.end) : now) - Math.max(s, t(g.start));
      if (o > bo) {
        bo = o;
        best = g;
      }
    });
    return { s, e, seg: best, future: s > now };
  });

  return (
    <Card id="custody-window" i={4} className="p-5">
      <CardHead
        title="Custody Window"
        sub={fmtRange(range.start, range.end)}
        right={<button onClick={() => { anchor.current = null; setActive(null); useStore.setState({ window: null, recomputedAt: Date.now() }); }} aria-label="Reset to current custody window" className="grid h-10 w-10 place-items-center rounded-xl tile transition hover:scale-105"><Pencil size={15} strokeWidth={1.5} /></button>}
      />
      <div className="mt-4 grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          const sel = selected(d);
          const dt = new Date(d);
          const dens = density[i] / maxDensity;
          return (
            <button key={d} onClick={() => clickDay(i)} aria-pressed={sel} className="flex flex-col items-center gap-1.5">
              <span className="text-[9.5px] font-medium tracking-wide text-muted">{dt.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase()}</span>
              <motion.span layout className={cn('num grid h-9 w-9 place-items-center rounded-full text-[13px] transition', sel ? 'bg-inv font-semibold text-invfg' : 'hover:bg-black/5 dark:hover:bg-white/10', d === today && !sel && 'ring-1 ring-current')}>
                {dt.getDate()}
              </motion.span>
              <span title={`${density[i]} harsh events`} className="block rounded-full transition-all" style={{ width: 4 + dens * 8, height: 4 + dens * 8, background: dens > 0.66 ? '#ef4444' : dens > 0.33 ? '#fb923c' : density[i] ? '#facc15' : 'var(--hair)' }} />
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {slots.map((sl) => {
          const on = !!win && win.start === sl.s && win.end === Math.min(sl.e, Date.now());
          const col = sl.seg ? VERDICT[sl.seg.verdict].color : undefined;
          return (
            <button
              key={sl.s}
              disabled={sl.future}
              onClick={() => setWin(sl.s, sl.e)}
              className={cn('num flex flex-col items-center rounded-xl px-1 py-1.5 text-[11px] leading-tight transition disabled:opacity-30', on ? 'ring-2 ring-current' : 'ring-1 ring-transparent hover:ring-hair')}
              style={{ background: col ? `${col}${on ? '40' : '22'}` : 'var(--tile)' }}
              aria-pressed={on}
            >
              <span className="font-medium">{new Date(sl.s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="text-[9.5px] text-muted">{sl.seg ? `·${sl.seg.vehicle_id.slice(-3)}` : 'dock'}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

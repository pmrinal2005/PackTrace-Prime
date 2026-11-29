import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, MapPin, RotateCcw } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useNow, useSelected, useWindowVerdict } from '@/lib/selectors';
import { fmtStamp, VERDICT } from '@/lib/format';
import { MagBtn, Num, Skel, VerdictChip } from '../ui';
import { goTo } from '../shell/Sidebar';

export function VerdictCard() {
  const b = useSelected();
  const wv = useWindowVerdict();
  const recomputedAt = useStore((s) => s.recomputedAt);
  const now = useNow(1000);
  if (!b || !wv)
    return (
      <div className="accent-card p-5">
        <Skel className="mb-3 h-5 w-40 !bg-white/10" />
        <Skel className="h-16 w-full !bg-white/10" />
        <Skel className="mt-3 h-12 w-full !bg-white/10" />
      </div>
    );
  const m = VERDICT[wv.status];
  const recomputed = wv.custom || now - recomputedAt < 4000;
  return (
    <motion.section initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.5 }} className="accent-card p-4" style={{ perspective: 1000 }} aria-label="Verdict">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={`${b.battery_id}-${wv.status}`} initial={{ rotateX: -70, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} exit={{ rotateX: 70, opacity: 0 }} transition={{ duration: 0.32 }} style={{ transformOrigin: '50% 50%' }}>
          <motion.span key={wv.status} className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -skew-x-12" style={{ background: `linear-gradient(90deg, transparent, ${m.color}66, transparent)` }} initial={{ x: '-120%' }} animate={{ x: '320%' }} transition={{ duration: 1.1, ease: 'easeInOut' }} />
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-[15.5px] font-semibold tracking-tight">Verdict · {b.battery_id}</h3>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--accent-muted)' }}>Custody window</p>
            </div>
            {recomputed && (
              <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold" style={{ background: 'var(--accent-inner)' }}>
                <RotateCcw size={11} className="animate-spin [animation-duration:2s]" /> recomputed
              </motion.span>
            )}
          </div>

          <div className="mt-2.5 rounded-2xl p-3" style={{ background: 'var(--accent-inner)' }}>
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: 'var(--accent-inner)' }}><MapPin size={15} strokeWidth={1.5} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{wv.vehicle ? <>{wv.vehicle} · Driver {wv.driver}</> : <Skel className="h-4 w-32" />}</p>
                <p className="num mt-0.5 text-[11px]" style={{ color: 'var(--accent-muted)' }}>{fmtStamp(wv.start)} – {fmtStamp(wv.end)}</p>
              </div>
              <button onClick={() => (wv.custom ? useStore.setState({ window: null }) : goTo('custody-window'))} className="text-[11.5px] font-medium underline-offset-2 hover:underline" style={{ color: 'var(--accent-muted)' }}>
                {wv.custom ? 'Reset' : 'Change'}
              </button>
            </div>
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11.5px]" style={{ color: 'var(--accent-muted)' }}>Correlation score</p>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="text-[38px] font-semibold leading-none"><Num value={wv.score} d={2} /></span>
                <span className="num text-[11.5px]" style={{ color: 'var(--accent-muted)' }}>/ 1.00</span>
              </div>
              <div className="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full" style={{ background: 'var(--accent-inner)' }}>
                <motion.div className="h-full rounded-full" animate={{ width: `${wv.score * 100}%`, background: m.color }} transition={{ type: 'spring', stiffness: 90, damping: 18 }} />
              </div>
            </div>
            <VerdictChip status={wv.status} confidence={wv.confidence} compact className="mb-0.5" />
          </div>
        </motion.div>
      </AnimatePresence>

      <MagBtn onClick={() => useStore.setState({ evidence: true })} className="relative mt-3.5 flex w-full items-center justify-between rounded-full py-1.5 pl-5 pr-1.5 text-[13.5px] font-semibold" style={{ background: 'var(--accent-cta-bg)', color: 'var(--accent-cta-fg)' }}>
        Open Evidence
        <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: 'var(--accent-cta-fg)', color: 'var(--accent-cta-bg)' }}><ArrowRight size={15} /></span>
      </MagBtn>
    </motion.section>
  );
}

/** mobile sticky bottom sheet (<768px) */
export function MobileVerdictBar() {
  const b = useSelected();
  const wv = useWindowVerdict();
  if (!b || !wv) return null;
  return (
    <div className="fixed inset-x-2 bottom-[66px] z-40 flex items-center gap-3 rounded-2xl px-4 py-2.5 shadow-2xl md:hidden" style={{ background: 'var(--accent-bg)', color: 'var(--accent-fg)' }}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] font-semibold">{b.battery_id} · {VERDICT[wv.status].short}</p>
        <p className="num text-[11px]" style={{ color: 'var(--accent-muted)' }}>corr {wv.score.toFixed(2)} / 1.00</p>
      </div>
      <button onClick={() => useStore.setState({ evidence: true })} className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-semibold" style={{ background: 'var(--accent-cta-bg)', color: 'var(--accent-cta-fg)' }}>
        Open Evidence <ArrowRight size={13} />
      </button>
    </div>
  );
}

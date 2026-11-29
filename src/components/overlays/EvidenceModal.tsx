import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Download, Sparkles, X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useSelected, useWindowVerdict } from '@/lib/selectors';
import { fmtRange, VERDICT } from '@/lib/format';
import { THRESHOLDS } from '@/lib/config';
import { ruleText } from '@/lib/verdict';
import { buildEvidencePack, exportEvidence } from '@/lib/evidence';
import { Skel, VerdictChip } from '../ui';
import { TimeSeries, useWidth } from '../charts';

export function EvidenceModal() {
  const open = useStore((s) => s.evidence);
  const close = () => useStore.setState({ evidence: false });
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[108] flex items-center justify-center bg-black/45 p-2 backdrop-blur-sm md:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Evidence" className="flex max-h-full w-[1120px] max-w-full flex-col overflow-hidden rounded-[28px] bg-[var(--bg)] shadow-2xl ring-1 ring-hair">
            <Body onClose={close} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const b = useSelected();
  const wv = useWindowVerdict();
  const hist = useStore((s) => (b ? s.history[b.battery_id] : undefined));
  const harsh = useStore((s) => s.harsh);
  const [ref, W] = useWidth<HTMLDivElement>();
  const [cursor, setCursor] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const pad = wv ? Math.max(20 * 60_000, (wv.end - wv.start) * 0.08) : 0;
  const x0 = wv ? wv.start - pad : 0;
  const x1 = wv ? wv.end + pad : 1;
  const temp = useMemo(() => (hist ?? []).map((p) => ({ ts: p.ts, v: p.temp })), [hist]);
  const dt = useMemo(() => (hist ?? []).map((p) => ({ ts: p.ts, v: p.dtdt })), [hist]);
  const ticks = useMemo(() => (b && wv ? harsh.filter((h) => h.battery_id === b.battery_id && h.ts >= x0 && h.ts <= x1).map((h) => h.ts) : []), [harsh, b, wv, x0, x1]);
  if (!b || !wv) return <div className="p-8"><Skel className="h-60 w-full" /></div>;

  const near = (arr: { ts: number; v: number }[]) => {
    if (cursor == null) return null;
    let best = arr[0];
    arr.forEach((p) => { if (best && Math.abs(p.ts - cursor) < Math.abs(best.ts - cursor)) best = p; });
    return best;
  };
  const nt = near(temp);
  const nd = near(dt);
  const note = wv.note;
  const narrative = !wv.custom && note ? note.narrative : `${b.battery_id} in this window: ${VERDICT[wv.status].label.toLowerCase()} with correlation ${wv.score.toFixed(2)} (${wv.harsh} harsh events). ${wv.evidence.filter((e) => e.passed).map(ruleText).join('. ') || 'No rule fired'}.`;

  const copy = async () => {
    const txt = JSON.stringify(buildEvidencePack(b.battery_id, wv), null, 2);
    try { await navigator.clipboard.writeText(txt); } catch { /* clipboard blocked */ }
    setCopied(true);
    useStore.getState().toast({ severity: 'ok', title: 'Dispute pack copied', body: `${b.battery_id} · ${wv.evidence.length} rules` });
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <div className="flex items-start justify-between gap-3 border-b border-hair p-5">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">Evidence</p>
          <h2 className="display text-[24px] font-semibold tracking-tight">{b.battery_id} <span className="num text-[13px] font-normal text-muted">{wv.vehicle} · {wv.driver}</span></h2>
          <p className="num text-[11.5px] text-muted">{fmtRange(wv.start, wv.end)}{wv.custom ? ' · custom window' : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <VerdictChip status={wv.status} confidence={wv.confidence} className="hidden sm:inline-flex" />
          <button onClick={onClose} aria-label="Close evidence" className="grid h-10 w-10 place-items-center rounded-full tile"><X size={16} /></button>
        </div>
      </div>
      <div className="scroll-thin grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[1.35fr_1fr]">
        <div ref={ref} onMouseLeave={() => setCursor(null)} onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const f = (e.clientX - r.left - 34) / (r.width - 42); setCursor(x0 + Math.min(1, Math.max(0, f)) * (x1 - x0)); }}>
          <p className="mb-1 flex items-center justify-between text-[12px] font-semibold">Pack temperature °C <span className="num font-normal text-muted">{nt ? `${nt.v.toFixed(1)}°C` : ''}</span></p>
          <TimeSeries data={temp} w={W} h={150} x0={x0} x1={x1} color="#fb923c" cursor={cursor} label="Temperature" />
          <p className="mb-1 mt-4 flex items-center justify-between text-[12px] font-semibold">Thermal derivative °C/min <span className="num font-normal text-muted">{nd ? `${nd.v.toFixed(2)}` : ''}</span></p>
          <TimeSeries data={dt} w={W} h={150} x0={x0} x1={x1} color="#ef4444" threshold={THRESHOLDS.dtdt} ticks={ticks} yMin={0} cursor={cursor} label="dT/dt" />
          <p className="mt-2 flex items-center gap-3 text-[11px] text-muted"><span className="flex items-center gap-1"><span className="h-2 w-[3px] rounded bg-[#ef4444]" /> {ticks.length} harsh events</span><span>Hover to sync both charts</span></p>
        </div>
        <div className="space-y-4">
          <div>
            <h3 className="text-[13px] font-semibold">Rule evaluation</h3>
            <ul className="mt-2 space-y-1.5">
              {wv.evidence.map((e) => (
                <li key={e.rule} className={cn('tile flex items-center gap-2.5 px-3 py-2 text-[12px]', !e.passed && 'opacity-55')}>
                  <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full', e.passed ? 'bg-[#4ade80] text-black' : 'bg-black/10 dark:bg-white/10')}>{e.passed ? <Check size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}</span>
                  <span className="num">{ruleText(e)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="tile p-4">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-muted"><Sparkles size={12} /> Agent narrative</p>
            <p className="text-[12.5px] leading-relaxed">{narrative}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={copy} className="btn-inv flex flex-1 items-center justify-center gap-2 rounded-full py-3 text-[13px] font-semibold">{copied ? <Check size={15} /> : <Copy size={15} />} Copy dispute pack</button>
            <button onClick={() => exportEvidence(b.battery_id, wv)} className="flex items-center justify-center gap-2 rounded-full tile px-5 py-3 text-[13px] font-semibold"><Download size={15} /> Export</button>
          </div>
        </div>
      </div>
    </>
  );
}

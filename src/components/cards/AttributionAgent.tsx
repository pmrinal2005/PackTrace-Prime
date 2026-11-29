import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, FileText, Maximize2, Scale, Send, Sparkles, Users, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useNotesFor, useSelected, useWindowVerdict, useNow } from '@/lib/selectors';
import { VERDICT, driverName } from '@/lib/format';
import { disputeText, exportEvidence } from '@/lib/evidence';
import { ruleText } from '@/lib/verdict';
import { Card, CardHead, Fresh } from '../ui';
import { goTo } from '../shell/Sidebar';

interface Msg {
  id: number;
  title: string;
  text: string;
  chips: { label: string; metric: string }[];
}

export function AttributionAgent() {
  const b = useSelected();
  const wv = useWindowVerdict();
  const notes = useStore((s) => s.notes);
  const segments = useStore((s) => s.segments);
  const newNoteAt = useStore((s) => s.newNoteAt);
  const mine = useNotesFor(b?.battery_id);
  const now = useNow(1000);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [shown, setShown] = useState(0);
  const [q, setQ] = useState('');
  const seq = useRef(0);
  const lastNote = useRef(notes[0]?.note_id);

  const stats = useMemo(() => {
    const byDrv = new Map<string, { n: number; harsh: number; hrs: number; temp: number }>();
    segments
      .filter((s) => b && s.battery_id === b.battery_id)
      .forEach((s) => {
        const hrs = Math.max(0.1, ((s.end ? Date.parse(s.end) : Date.now()) - Date.parse(s.start)) / 3600_000);
        const x = byDrv.get(s.driver_id) ?? { n: 0, harsh: 0, hrs: 0, temp: 0 };
        x.n++;
        x.harsh += s.harsh_events;
        x.hrs += hrs;
        x.temp += s.avg_temp;
        byDrv.set(s.driver_id, x);
      });
    return [...byDrv.entries()].map(([id, x]) => ({ id, ...x, rate: x.harsh / x.hrs, avgTemp: x.temp / x.n })).sort((a, c) => c.rate - a.rate);
  }, [segments, b]);

  const todayNotes = useMemo(() => notes.filter((n) => Date.now() - Date.parse(n.ts) < 24 * 3600_000).length, [notes, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const disputes = Object.values(useStore((s) => s.batteries)).filter((x) => x.verdict.status === 'DRIVER_ATTRIBUTED').length;
  const evidenceItems = (wv?.evidence.length ?? 0) + (wv?.harsh ?? 0) + mine.length;

  useEffect(() => {
    if (!msg) return;
    if (shown >= msg.text.length) return;
    const i = setInterval(() => setShown((s) => Math.min(msg.text.length, s + 3)), 16);
    return () => clearInterval(i);
  }, [msg, shown]);

  const say = (title: string, text: string) => {
    seq.current++;
    setShown(0);
    setMsg({ id: seq.current, title, text, chips: (wv?.evidence ?? []).map((e) => ({ label: `${e.metric} ${e.value}`, metric: e.rule })) });
  };

  const explain = () => {
    if (!b || !wv) return;
    const note = wv.note;
    say('Explain Verdict', `${b.battery_id} is ${VERDICT[wv.status].label.toLowerCase()} at ${Math.round(wv.confidence * 100)}% confidence (corr ${wv.score.toFixed(2)}). ${wv.evidence.filter((e) => e.passed).map(ruleText).join('. ') || 'No rule has fired'}. ${note && !wv.custom ? note.narrative : ''}`);
  };
  const dispute = () => b && wv && say('Draft Dispute Note', disputeText(b.battery_id, wv));
  const compare = () => {
    if (!b) return;
    say('Compare Drivers', stats.length ? stats.map((d, i) => `${i + 1}. ${driverName(d.id)} (${d.id}): ${d.rate.toFixed(2)} harsh/h across ${d.n} windows, avg ${d.avgTemp.toFixed(1)}°C`).join('\n') : 'No custody windows recorded for this battery yet.');
  };
  const doExport = () => {
    if (!b || !wv) return;
    exportEvidence(b.battery_id, wv);
    say('Export Evidence', `Dispute pack for ${b.battery_id} downloaded with ${wv.evidence.length} rule outcomes and ${wv.harsh} harsh events.`);
  };
  const ask = (text: string) => {
    const t = text.toLowerCase();
    if (/driver|compare/.test(t)) compare();
    else if (/dispute|draft|note/.test(t)) dispute();
    else if (/export|pack|download/.test(t)) doExport();
    else if (/swap/.test(t)) {
      const sw = useStore.getState().swaps.at(-1);
      say('Last swap', sw ? `${sw.battery_inserted} moved ${sw.old_vehicle ?? 'dock'} → ${sw.vehicle_id} at ${sw.station_id}. Counters carried: ${sw.carried_counters?.cycles} cycles, ${sw.carried_counters?.thermal_minutes} °C·min.${sw.reordered ? ' Event arrived out of order and was re-slotted.' : ''}` : 'No swaps seen yet.');
    } else {
      explain(); // instant deterministic answer first
      if (process.env.NEXT_PUBLIC_MOCK === '0' && b && wv) {
        // live mode: optionally upgrade with an LLM answer grounded in the same evidence (server returns {fallback:true} if no key)
        fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: text, batteryId: b.battery_id, verdictContext: { status: wv.status, confidence: wv.confidence, correlation: wv.score, evidence: wv.evidence } }) })
          .then((r) => r.json() as Promise<{ fallback?: boolean; answer?: string }>)
          .then((j) => { if (!j.fallback && j.answer) say('Attribution Agent', j.answer); })
          .catch(() => {});
      }
    }
  };

  // auto-post new notes arrived AFTER initial hydration
  useEffect(() => {
    const n = notes[0];
    if (!n) return;
    if (!lastNote.current) {
      lastNote.current = n.note_id;
      return;
    }
    if (n.note_id !== lastNote.current) {
      lastNote.current = n.note_id;
      seq.current++;
      setShown(0);
      setMsg({ id: seq.current, title: `New note · ${n.battery_id}`, text: n.narrative, chips: n.evidence.map((e) => ({ label: `${e.metric} ${e.value}`, metric: e.rule })) });
    }
  }, [notes]);

  const tiles = [
    { icon: Scale, title: 'Explain Verdict', sub: b && wv ? `${b.battery_id} · corr ${wv.score.toFixed(2)}` : null, run: explain },
    { icon: FileText, title: 'Draft Dispute Note', sub: `${disputes} open`, run: dispute },
    { icon: Users, title: 'Compare Drivers', sub: b ? `${stats.length} on this battery` : null, run: compare },
    { icon: Download, title: 'Export Evidence', sub: b ? `${evidenceItems} items` : null, run: doExport },
  ];
  const fresh = now - newNoteAt < 8000;

  return (
    <Card i={2} className="p-4">
      <CardHead
        title={<span className="flex items-center gap-1.5"><Sparkles size={15} strokeWidth={1.7} /> Attribution Agent</span>}
        sub={`${todayNotes} notes drafted today`}
        right={
          <div className="flex items-center gap-2">
            {fresh && <span className="num flex items-center gap-1 rounded-full bg-[#4ade80]/20 px-2 py-0.5 text-[10px] font-semibold text-[#16a34a] dark:text-[#4ade80]"><span className="h-1.5 w-1.5 animate-ping rounded-full bg-[#4ade80]" />new</span>}
            <button onClick={() => (msg ? setMsg(null) : explain())} aria-label={msg ? 'Close agent panel' : 'Expand agent panel'} className="grid h-8 w-8 place-items-center rounded-xl tile transition hover:scale-105">
              {msg ? <X size={14} /> : <Maximize2 size={13} />}
            </button>
          </div>
        }
      />
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <button key={t.title} onClick={t.run} className="tile group flex flex-col items-start gap-1.5 p-2.5 text-left transition hover:-translate-y-0.5 hover:ring-1 hover:ring-hair">
            <t.icon size={15} strokeWidth={1.5} className="transition group-hover:translate-x-0.5" />
            <span className="leading-tight min-w-0 w-full">
              <span className="block truncate text-[12px] font-semibold">{t.title}</span>
              {t.sub ? <span className="num block truncate text-[10px] text-muted">{t.sub}</span> : <span className="skel mt-1 block h-2.5 w-20" />}
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {msg && (
          <motion.div key={msg.id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="tile mt-2.5 p-3" aria-live="polite">
              <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-muted"><Sparkles size={12} /> {msg.title}</p>
              <p className="scroll-thin max-h-[135px] overflow-y-auto whitespace-pre-line text-[12px] leading-relaxed">
                {msg.text.slice(0, shown)}
                {shown < msg.text.length && <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-current align-middle" />}
              </p>
              {shown >= msg.text.length && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {msg.chips.map((c) => (
                    <button key={c.metric} onClick={() => goTo('custody-timeline')} className="num rounded-full bg-black/[.06] px-2 py-0.5 text-[10px] text-muted transition hover:text-ink dark:bg-white/10">{c.label}</button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <form
        className="mt-2.5 flex items-center gap-2 rounded-full tile py-1 pl-3.5 pr-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) ask(q);
          setQ('');
        }}
      >
        <input id="agent-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask the agent…" aria-label="Ask the attribution agent (press / to focus)" className="min-w-0 flex-1 bg-transparent text-[12px] outline-none" />
        <button type="submit" aria-label="Send" className="grid h-7 w-7 shrink-0 place-items-center rounded-full btn-inv"><Send size={12} /></button>
      </form>
      <div className="mt-1.5 flex justify-end"><Fresh topic="note" /></div>
    </Card>
  );
}

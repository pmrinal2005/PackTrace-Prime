import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, Check, ChevronLeft, ChevronRight, MapPin, Sparkles, Star, StarHalf, X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { nearestStation, useNotesFor, useNow, useSelected, useWindowVerdict } from '@/lib/selectors';
import { STATIONS } from '@/lib/config';
import { relTime, stars, VERDICT } from '@/lib/format';
import { ruleText } from '@/lib/verdict';
import { Card, Skel } from '../ui';
import { BatteryPack } from '../hero/BatteryPack';
import { goTo } from '../shell/Sidebar';

function Stars({ value }: { value: number }) {
  return (
    <span className="flex gap-0.5" aria-label={`${value} of 5`}>
      {Array.from({ length: 5 }, (_, i) =>
        value >= i + 1 ? <Star key={i} size={13} className="fill-[#facc15] text-[#facc15]" /> : value >= i + 0.5 ? <StarHalf key={i} size={13} className="fill-[#facc15] text-[#facc15]" /> : <Star key={i} size={13} className="text-muted/50" />,
      )}
    </span>
  );
}

export function BottomStrip() {
  const b = useSelected();
  const wv = useWindowVerdict();
  const veh = useStore((s) => (b?.current_vehicle_id ? s.vehicles[b.current_vehicle_id] : undefined));
  const batteries = useStore((s) => s.batteries);
  const notes = useNotesFor(b?.battery_id);
  const now = useNow(1000);
  const [idx, setIdx] = useState(0);
  const latest = useRef(notes[0]?.note_id);
  useEffect(() => {
    if (notes[0]?.note_id !== latest.current) {
      latest.current = notes[0]?.note_id;
      setIdx(0); // auto-advance to newest
    }
  }, [notes]);
  useEffect(() => setIdx(0), [b?.battery_id]);

  const st = b?.docked_station_id ? STATIONS.find((s) => s.id === b.docked_station_id) : veh ? nearestStation(veh.lat, veh.lon) : undefined;
  const occupied = st ? Object.values(batteries).filter((x) => x.docked_station_id === st.id).length : 0;
  const note = notes[Math.min(idx, Math.max(0, notes.length - 1))];

  return (
    <Card i={7} className="grid grid-cols-1 gap-0 p-0 md:grid-cols-2 xl:grid-cols-[1fr_1.25fr_0.95fr_1.35fr]" lift={false}>
      {/* 1 station */}
      <div className="flex items-center gap-4 p-5 xl:border-r xl:border-hair">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl tile"><MapPin size={22} strokeWidth={1.5} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">{b?.docked_station_id ? 'Docked at' : 'Nearest station'}</p>
          {st ? (
            <>
              <p className="truncate text-[15px] font-semibold">{st.name}</p>
              <p className="truncate text-[12px] text-muted">{st.area}</p>
              <p className="num mt-1 text-[11px] text-muted"><span className="font-semibold text-ink">{occupied}/{st.bays}</span> bays occupied</p>
            </>
          ) : <Skel className="mt-1 h-10 w-36" />}
        </div>
        <button onClick={() => goTo('live-map')} aria-label="Open stations view" className="grid h-10 w-10 shrink-0 place-items-center rounded-full tile transition hover:scale-105"><ChevronRight size={16} /></button>
      </div>

      {/* 2 why */}
      <div className="p-5 xl:border-r xl:border-hair">
        <h3 className="text-[14px] font-semibold">Why this Verdict?</h3>
        <ul className="mt-2.5 space-y-1.5" aria-live="polite">
          <AnimatePresence initial={false}>
            {wv ? wv.evidence.map((e) => (
              <motion.li layout key={e.rule} initial={{ opacity: 0, x: -8 }} animate={{ opacity: e.passed ? 1 : 0.45, x: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-2 text-[12px]">
                <motion.span key={String(e.passed)} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className={cn('grid h-4 w-4 shrink-0 place-items-center rounded-full', e.passed ? 'bg-[#4ade80] text-black' : 'bg-black/10 text-muted dark:bg-white/10')}>
                  {e.passed ? <Check size={10} strokeWidth={3} /> : <X size={10} strokeWidth={3} />}
                </motion.span>
                <span className="num truncate">{ruleText(e)}</span>
              </motion.li>
            )) : [0, 1, 2].map((i) => <Skel key={i} className="h-4 w-full" />)}
          </AnimatePresence>
        </ul>
      </div>

      {/* 3 battery image */}
      <div className="relative flex flex-col items-center justify-center overflow-hidden p-4 xl:border-r xl:border-hair">
        {b ? (
          <>
            <div className="relative w-[210px] max-w-full"><BatteryPack modules={b.modules} risk={b.risk} currentA={b.charge_current_a} dtdt={b.thermal_derivative_c_per_min} compact showCallouts={false} /></div>
            <span className="display -mt-3 text-[12px] font-semibold tracking-tight" style={{ transform: 'skewX(-7deg)' }}>{b.battery_id}</span>
            <span className="num text-[10px] text-muted">{b.chemistry} · {b.capacity_kwh} kWh</span>
          </>
        ) : <Skel className="h-24 w-40" />}
      </div>

      {/* 4 note carousel */}
      <div className="flex items-center gap-4 p-5">
        <div className="min-w-0 flex-1">
          <h3 className="text-[12px] text-muted">Attribution Note</h3>
          <AnimatePresence mode="wait" initial={false}>
            {note ? (
              <motion.div key={note.note_id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
                <div className="mt-1.5 flex items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-inv text-invfg"><Sparkles size={15} /></span>
                  <div className="min-w-0 leading-tight">
                    <p className="flex items-center gap-1 text-[13px] font-semibold">Attribution Agent <BadgeCheck size={14} className="fill-[#3b82f6] text-white" /></p>
                    <div className="mt-0.5 flex items-center gap-2"><Stars value={stars(note.confidence)} /><span className="num text-[10px] text-muted">{Math.round(note.confidence * 100)}% · {relTime(note.ts, now)}</span></div>
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 text-[11.5px] leading-snug text-muted" title={note.narrative}>
                  <span className="font-semibold" style={{ color: VERDICT[note.status].color }}>{VERDICT[note.status].short}: </span>{note.narrative}
                </p>
              </motion.div>
            ) : <Skel className="mt-2 h-20 w-full" />}
          </AnimatePresence>
        </div>
        <div className="flex flex-col items-center gap-2">
          <button onClick={() => setIdx((i) => Math.min(notes.length - 1, i + 1))} disabled={idx >= notes.length - 1} aria-label="Older note" className="grid h-9 w-9 place-items-center rounded-full tile transition hover:scale-105 disabled:opacity-30"><ChevronLeft size={16} /></button>
          <button onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0} aria-label="Newer note" className="grid h-9 w-9 place-items-center rounded-full tile transition hover:scale-105 disabled:opacity-30"><ChevronRight size={16} /></button>
          <span className="num text-[10px] text-muted">{notes.length ? `${Math.min(idx + 1, notes.length)}/${notes.length}` : ''}</span>
        </div>
      </div>
    </Card>
  );
}

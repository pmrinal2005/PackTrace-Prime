import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Radio, Shuffle } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useNow, useSelected, useWindowVerdict } from '@/lib/selectors';
import { DRIVERS, THRESHOLDS, VEHICLES } from '@/lib/config';
import { fmtRange, t, VERDICT } from '@/lib/format';
import { Card, CardHead, Fresh } from '../ui';
import { TimeSeries, useWidth } from '../charts';

const LANE_H = 30;
const LABEL_W = 78;
const HRS = [24, 72, 168];

export function CustodyTimeline() {
  const [ref, W] = useWidth<HTMLDivElement>();
  const segments = useStore((s) => s.segments);
  const swaps = useStore((s) => s.swaps);
  const harsh = useStore((s) => s.harsh);
  const history = useStore((s) => s.history);
  const mode = useStore((s) => s.timelineMode);
  const rekey = useStore((s) => s.rekey);
  const win = useStore((s) => s.window);
  const b = useSelected();
  const wv = useWindowVerdict();
  const now = useNow(5000);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState(0); // ms shifted into the past
  const drag = useRef<{ mode: 'new' | 'move'; a: number; w0?: { start: number; end: number } } | null>(null);

  const span = HRS[zoom] * 3600_000;
  const t1 = now - offset + span * 0.04;
  const t0 = t1 - span;
  const lanes = mode === 'vehicle' ? VEHICLES : DRIVERS.map((d) => d.id);
  const laneKey = (g: { vehicle_id: string; driver_id: string }) => (mode === 'vehicle' ? g.vehicle_id : g.driver_id);
  const plotW = Math.max(100, W - LABEL_W - 12);
  const X = (ms: number) => LABEL_W + ((ms - t0) / span) * plotW;
  const fromX = (x: number) => t0 + ((x - LABEL_W) / plotW) * span;
  const lanesH = lanes.length * LANE_H;
  const axisH = 22;

  const segs = useMemo(() => segments.filter((g) => t(g.end) > t0 || !g.end).filter((g) => t(g.start) < t1), [segments, t0, t1]);
  const range = win ?? (wv ? { start: wv.start, end: wv.end } : null);

  const spark = useMemo(() => (b ? (history[b.battery_id] ?? []).map((p) => ({ ts: p.ts, v: p.dtdt })) : []), [history, b]);
  const ticks = useMemo(() => (b ? harsh.filter((h) => h.battery_id === b.battery_id).map((h) => h.ts) : []), [harsh, b]);

  const pointer = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
    return e.clientX - r.left;
  };
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const ms = fromX(pointer(e));
    if (range && ms >= range.start && ms <= range.end) drag.current = { mode: 'move', a: ms, w0: range };
    else {
      drag.current = { mode: 'new', a: ms };
      useStore.setState({ window: { start: ms, end: ms + 20 * 60_000 } });
    }
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const ms = fromX(pointer(e));
    if (d.mode === 'new') {
      const s = Math.min(d.a, ms);
      const en = Math.max(d.a, ms);
      useStore.setState({ window: { start: s, end: Math.min(Date.now(), Math.max(en, s + 20 * 60_000)) } });
    } else if (d.w0) {
      const dx = ms - d.a;
      const len = d.w0.end - d.w0.start;
      const s = Math.min(Date.now() - len, d.w0.start + dx);
      useStore.setState({ window: { start: s, end: s + len } });
    }
  };
  const up = () => {
    if (drag.current) useStore.setState({ recomputedAt: Date.now() });
    drag.current = null;
  };

  const tickEvery = zoom === 0 ? 3 : zoom === 1 ? 12 : 24;
  const axis: number[] = [];
  for (let x = Math.ceil(t0 / (tickEvery * 3600_000)) * tickEvery * 3600_000; x < t1; x += tickEvery * 3600_000) axis.push(x);

  return (
    <Card id="custody-timeline" i={0} className="p-5" lift={false}>
      <CardHead
        title="Custody Timeline"
        sub={range ? `Window ${fmtRange(range.start, range.end)}${b ? ` · ${b.battery_id}` : ''}` : undefined}
        right={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Fresh topic="segment" />
            <div className="pill-seg flex rounded-full p-0.5 text-[11.5px]" role="group" aria-label="Lane grouping">
              {(['vehicle', 'driver'] as const).map((m) => (
                <button key={m} onClick={() => useStore.setState({ timelineMode: m })} className={cn('rounded-full px-3 py-1.5 font-medium capitalize', mode === m ? 'bg-inv text-invfg' : 'text-muted')}>{m}</button>
              ))}
            </div>
            <div className="pill-seg flex rounded-full p-0.5 text-[11.5px]" role="group" aria-label="Zoom">
              {HRS.map((h, i) => (
                <button key={h} onClick={() => setZoom(i)} className={cn('num rounded-full px-2.5 py-1.5 font-medium', zoom === i ? 'bg-inv text-invfg' : 'text-muted')}>{h <= 72 ? `${h}h` : `${h / 24}d`}</button>
              ))}
            </div>
            <button aria-label="Pan back" onClick={() => setOffset((o) => o + span * 0.35)} className="grid h-8 w-8 place-items-center rounded-full tile"><ChevronLeft size={15} /></button>
            <button aria-label="Pan forward" onClick={() => setOffset((o) => Math.max(0, o - span * 0.35))} className="grid h-8 w-8 place-items-center rounded-full tile"><ChevronRight size={15} /></button>
          </div>
        }
      />
      <div ref={ref} className="relative mt-3">
        {offset > 0 ? (
          <button onClick={() => setOffset(0)} className="absolute right-2 top-0 z-10 flex items-center gap-1 rounded-full bg-inv px-3 py-1.5 text-[11px] font-semibold text-invfg shadow-lg"><Radio size={12} /> Jump to now</button>
        ) : (
          <span className="absolute right-2 top-0 z-10 flex items-center gap-1.5 rounded-full tile px-2.5 py-1 text-[10.5px] text-muted"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4ade80]" /> live</span>
        )}
        <svg width={W} height={lanesH + axisH} className="block touch-none select-none" role="img" aria-label="Custody swimlanes">
          {lanes.map((l, i) => {
            const hl = rekey && (rekey.to_vehicle === l || rekey.from_vehicle === l) && mode === 'vehicle';
            return (
              <g key={l}>
                <rect x={LABEL_W} y={i * LANE_H + 2} width={plotW} height={LANE_H - 4} rx="8" fill="var(--tile)" stroke={hl ? '#4ade80' : 'none'} strokeWidth="1.5" className={hl ? 'hot-pulse' : ''} />
                <text x="4" y={i * LANE_H + LANE_H / 2 + 4} fontSize="11" fontWeight="600" className="num" fill="var(--text)">{l}</text>
              </g>
            );
          })}
          {axis.map((x) => (
            <g key={x}>
              <line x1={X(x)} x2={X(x)} y1="0" y2={lanesH} stroke="var(--grid-line)" />
              <text x={X(x)} y={lanesH + 15} textAnchor="middle" fontSize="9.5" className="num" fill="var(--muted)">
                {new Date(x).toLocaleString('en-GB', tickEvery >= 24 ? { day: 'numeric', month: 'short' } : { hour: '2-digit', minute: '2-digit' })}
              </text>
            </g>
          ))}
          {segs.map((g) => {
            const li = lanes.indexOf(laneKey(g));
            if (li < 0) return null;
            const s = Math.max(X(t(g.start)), LABEL_W);
            const e = Math.min(X(g.end ? t(g.end) : now), LABEL_W + plotW);
            const wd = Math.max(2, e - s);
            const sel = b?.battery_id === g.battery_id;
            const col = VERDICT[g.verdict].color;
            return (
              <motion.g key={g.battery_id + g.start} initial={false}>
                <motion.rect
                  initial={{ x: s, width: 0, opacity: 0 }}
                  animate={{ x: s, width: wd, opacity: sel ? 1 : 0.5 }}
                  transition={{ type: 'spring', stiffness: 220, damping: 26 }}
                  y={li * LANE_H + 5}
                  height={LANE_H - 10}
                  rx="6"
                  fill={col}
                  fillOpacity={sel ? 0.95 : 0.7}
                  stroke={sel ? 'var(--text)' : 'none'}
                  strokeWidth="1.4"
                  style={{ cursor: 'pointer' }}
                  onClick={() => useStore.getState().select(g.battery_id)}
                >
                  <title>{`${g.battery_id} · ${g.vehicle_id} · ${g.driver_id} · ${VERDICT[g.verdict].label} · ${g.harsh_events} harsh`}</title>
                </motion.rect>
                {wd > 52 && <text x={s + 7} y={li * LANE_H + LANE_H / 2 + 3.5} fontSize="10" fontWeight="600" fill="#000" fillOpacity=".75" className="num pointer-events-none">{g.battery_id.slice(3)}</text>}
              </motion.g>
            );
          })}
          {swaps.filter((s) => t(s.swap_ts) > t0).map((s) => {
            const li = lanes.indexOf(mode === 'vehicle' ? s.vehicle_id : (useStore.getState().vehicles[s.vehicle_id]?.driver_id ?? ''));
            if (li < 0) return null;
            const x = X(t(s.swap_ts));
            return (
              <g key={s.id}>
                <line x1={x} x2={x} y1={li * LANE_H + 1} y2={li * LANE_H + LANE_H - 1} stroke={s.reordered ? '#f59e0b' : 'var(--text)'} strokeWidth="2" />
                <text x={x + 3} y={li * LANE_H + 9} fontSize="8" className="num" fill={s.reordered ? '#f59e0b' : 'var(--text)'}>{s.station_id}{s.reordered ? ' ⇄' : ''}</text>
              </g>
            );
          })}
          {range && (
            <g>
              <rect x={X(range.start)} y="0" width={Math.max(2, X(range.end) - X(range.start))} height={lanesH} fill="#4ade80" fillOpacity=".12" stroke="#4ade80" strokeWidth="1.2" rx="4" />
              <rect x={X(range.start) - 2} y={lanesH / 2 - 12} width="4" height="24" rx="2" fill="#4ade80" />
              <rect x={X(range.end) - 2} y={lanesH / 2 - 12} width="4" height="24" rx="2" fill="#4ade80" />
            </g>
          )}
          <line x1={X(now)} x2={X(now)} y1="0" y2={lanesH} stroke="#ef4444" strokeWidth="1" strokeDasharray="3 3" />
          <rect x={LABEL_W} y="0" width={plotW} height={lanesH} fill="transparent" style={{ cursor: 'crosshair' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        </svg>

        <div className="mt-2">
          <p className="mb-1 flex items-center gap-2 text-[11px] text-muted">
            {b ? `${b.battery_id} thermal derivative (°C/min)` : <span className="skel h-3 w-40" />}
            <span className="flex items-center gap-1"><span className="h-2 w-[3px] rounded bg-[#ef4444]" /> harsh event</span>
            <span className="flex items-center gap-1"><span className="inline-block h-[2px] w-3 border-t border-dashed border-[#ef4444]" /> {THRESHOLDS.dtdt} limit</span>
            {swaps.some((s) => s.reordered) && <span className="flex items-center gap-1 text-[#f59e0b]"><Shuffle size={11} /> reordered swap</span>}
          </p>
          <div style={{ marginLeft: LABEL_W - 34 }}>
            <TimeSeries data={spark} w={plotW + 34 + 8} h={96} x0={t0} x1={t1} color="#fb923c" threshold={THRESHOLDS.dtdt} ticks={ticks} yMin={0} label="dT/dt sparkline" cursor={now} />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {(Object.keys(VERDICT) as (keyof typeof VERDICT)[]).map((k) => (
            <span key={k} className="flex items-center gap-1.5 text-[10.5px] text-muted"><span className="h-2 w-2 rounded-sm" style={{ background: VERDICT[k].color }} />{VERDICT[k].short}</span>
          ))}
        </div>
      </div>
    </Card>
  );
}

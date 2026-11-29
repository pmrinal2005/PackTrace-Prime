import { useEffect, useMemo } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useSelected } from '@/lib/selectors';
import { THRESHOLDS } from '@/lib/config';
import { slopeText } from '@/lib/format';
import { Card, CardHead, Fresh, MagBtn, Num, Skel, Sparkline } from '../ui';

const MIN = 70;
const MAX = 100;
const CX = 120;
const CY = 118;
const R = 92;
const ang = (v: number) => Math.PI * (1 - (Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN));
const pt = (v: number, r = R) => [CX + r * Math.cos(ang(v)), CY - r * Math.sin(ang(v))] as const;
const arc = (a: number, b: number, r = R) => {
  const [x0, y0] = pt(a, r);
  const [x1, y1] = pt(b, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

export function HealthGauge() {
  const b = useSelected();
  const hist = useStore((s) => (b ? s.history[b.battery_id] : undefined));
  const soh = b?.soh ?? MIN;
  const spring = useSpring(MIN, { stiffness: 55, damping: 15 });
  const ghost = useMotionValue(MIN);
  const ghostSpring = useSpring(ghost, { stiffness: 40, damping: 18 });
  useEffect(() => {
    if (b) {
      spring.set(soh);
      ghost.set(soh - b.soh_slope_per_week); // SoH 7 days ago
    }
  }, [soh, b?.soh_slope_per_week]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = useTransform(spring, (v) => arc(MIN, Math.max(MIN + 0.01, v)));
  const gd = useTransform(ghostSpring, (v) => arc(MIN, Math.max(MIN + 0.01, v), R + 10));
  const knobX = useTransform(spring, (v) => pt(v)[0]);
  const knobY = useTransform(spring, (v) => pt(v)[1]);

  const { peak, dtSeries } = useMemo(() => {
    const h = hist ?? [];
    const cut = Date.now() - 24 * 3600_000;
    const last24 = h.filter((p) => p.ts >= cut);
    return { peak: last24.length ? Math.max(...last24.map((p) => p.temp)) : null, dtSeries: h.slice(-48).map((p) => p.dtdt) };
  }, [hist]);

  const ticks = useMemo(() => Array.from({ length: MAX - MIN + 1 }, (_, i) => MIN + i), []);
  if (!b) return <Card i={4} className="p-5"><Skel className="mb-3 h-5 w-28" /><Skel className="h-32 w-full" /><Skel className="mt-3 h-14 w-full" /></Card>;
  const slopeBad = b.soh_slope_per_week <= THRESHOLDS.sohSlope;

  return (
    <Card i={4} className="flex flex-col p-5">
      <CardHead title="Health Gauge" sub={`Warranty floor ${THRESHOLDS.warrantySoh}% SoH`} right={<Fresh topic="passport" label={false} />} />
      <div className="relative mx-auto mt-2 w-full max-w-[250px]">
        <svg viewBox="0 6 240 132" className="w-full" role="img" aria-label={`State of health ${b.soh} percent`}>
          {/* red end-zone below warranty threshold */}
          <path d={arc(MIN, THRESHOLDS.warrantySoh, R + 1)} fill="none" stroke="#ef4444" strokeOpacity=".28" strokeWidth="11" strokeLinecap="butt" />
          <path d={arc(THRESHOLDS.warrantySoh, MAX, R + 1)} fill="none" className="stroke-black/[.06] dark:stroke-white/[.07]" strokeWidth="11" />
          {/* ghost arc: SoH 7 days ago */}
          <motion.path d={gd} fill="none" className="stroke-black/25 dark:stroke-white/30" strokeWidth="1.6" strokeDasharray="2 3" />
          <motion.path d={d} fill="none" stroke={b.soh < THRESHOLDS.warrantySoh + 3 ? '#fb923c' : '#4ade80'} strokeWidth="11" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 6px rgba(74,222,128,.35))' }} />
          <motion.circle cx={knobX} cy={knobY} r="5.5" className="fill-white stroke-black dark:fill-black dark:stroke-white" strokeWidth="2" />
          {ticks.map((v) => {
            const major = v % 5 === 0;
            const [x0, y0] = pt(v, R - 11);
            const [x1, y1] = pt(v, R - (major ? 19 : 16));
            const red = v <= THRESHOLDS.warrantySoh;
            return <line key={v} x1={x0} y1={y0} x2={x1} y2={y1} stroke={red ? '#ef4444' : 'currentColor'} strokeOpacity={major ? 0.7 : 0.25} strokeWidth={major ? 1.4 : 0.8} />;
          })}
          {ticks.filter((v) => v % 5 === 0).map((v) => {
            const [x, y] = pt(v, R - 29);
            return <text key={v} x={x} y={y + 3} textAnchor="middle" fontSize="8.5" className="num fill-[var(--muted)]">{v}</text>;
          })}
          {/* warranty notch */}
          {(() => {
            const [x0, y0] = pt(THRESHOLDS.warrantySoh, R + 9);
            const [x1, y1] = pt(THRESHOLDS.warrantySoh, R + 17);
            return <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />;
          })()}
        </svg>
        <div className="pointer-events-none absolute inset-x-0 bottom-1 text-center">
          <div className="text-[32px] font-semibold leading-none tracking-tight"><Num value={b.soh} d={1} className="!inline" /></div>
          <div className="mt-0.5 text-[11px] text-muted">SoH %</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="tile p-2.5">
          <p className="text-[10px] leading-tight text-muted">SoH slope</p>
          <p className="num mt-1 text-[13px] font-semibold leading-none" style={{ color: slopeBad ? '#fb923c' : undefined }}>{slopeText(b.soh_slope_per_week)}</p>
          <p className="mt-1 flex items-center gap-0.5 text-[10px] text-muted">
            {b.soh_slope_per_week < 0 ? <ArrowDownRight size={12} className="text-[#fb923c]" /> : <ArrowUpRight size={12} className="text-[#4ade80]" />}%/wk
          </p>
        </div>
        <div className="tile p-2.5">
          <p className="text-[10px] leading-tight text-muted">Peak 24h</p>
          {peak === null ? <Skel className="mt-1 h-4 w-12" /> : <p className="num mt-1 text-[13px] font-semibold leading-none"><Num value={peak} d={1} better="down" /></p>}
          <p className="mt-1 text-[10px] text-muted">°C</p>
        </div>
        <div className="tile p-2.5">
          <p className="text-[10px] leading-tight text-muted">dT/dt</p>
          <p className="num mt-1 text-[13px] font-semibold leading-none"><Num value={b.thermal_derivative_c_per_min} d={2} better="down" /></p>
          <div className="mt-0.5 flex items-center justify-between">
            <span className="text-[10px] text-muted">°C/min</span>
          </div>
          <Sparkline data={dtSeries} w={54} h={14} color={b.thermal_derivative_c_per_min > THRESHOLDS.dtdt ? '#fb923c' : '#4ade80'} className="mt-0.5" />
        </div>
      </div>

      <MagBtn onClick={() => useStore.setState({ drawer: true })} className="btn-inv mt-3 flex w-full items-center justify-between rounded-full px-5 py-3 text-[13px] font-medium">
        View Full Passport <ArrowRight size={16} />
      </MagBtn>
    </Card>
  );
}

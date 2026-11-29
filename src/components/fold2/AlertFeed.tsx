import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Check, ShieldAlert } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useNow } from '@/lib/selectors';
import { driverName, relTime } from '@/lib/format';
import { Card, CardHead, Fresh, Skel } from '../ui';

const SEV = { info: '#7C93B5', warn: '#FB923C', critical: '#EF4444' } as const;
const TYPE = { DRIVING_INDUCED_STRESS: 'driving-induced stress', FAST_CHARGE_CLUSTER: 'fast-charge cluster', ROUTE_CHARGING_DEGRADATION: 'route/charging degradation', CONTAGION_RISK: 'contagion risk' } as const;

export function AlertFeed() {
  const alerts = useStore((s) => s.alerts);
  const escalated = useStore((s) => s.escalated);
  const sel = useStore((s) => s.selectedBatteryId);
  const [f, setF] = useState<'all' | 'critical' | 'warn' | 'info'>('all');
  const now = useNow(1000);
  const list = useMemo(() => alerts.filter((a) => f === 'all' || a.severity === f).slice(0, 30), [alerts, f]);
  const counts = useMemo(() => ({ all: alerts.length, critical: alerts.filter((a) => a.severity === 'critical').length, warn: alerts.filter((a) => a.severity === 'warn').length, info: alerts.filter((a) => a.severity === 'info').length }), [alerts]);
  return (
    <Card id="alert-feed" i={1} className="flex flex-col p-5 xl:col-span-5" lift={false}>
      <CardHead title="Thermal Risk Alert Feed" sub={`${alerts.filter((a) => !a.acked).length} unacknowledged · newest first`} right={<Fresh topic="alert" />} />
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by severity">
        {(['all', 'critical', 'warn', 'info'] as const).map((k) => (
          <button key={k} onClick={() => setF(k)} aria-pressed={f === k} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium capitalize', f === k ? 'bg-inv text-invfg' : 'tile text-muted')}>
            {k !== 'all' && <span className="h-2 w-2 rounded-full" style={{ background: SEV[k] }} />}
            {k} <span className="num opacity-80">{counts[k]}</span>
          </button>
        ))}
      </div>
      <ul className="scroll-thin mt-3 max-h-[392px] min-h-[320px] flex-1 space-y-2 overflow-y-auto pr-1" aria-live="polite">
        <AnimatePresence initial={false}>
          {list.map((a) => {
            const pct = Math.min(1, a.thermal_derivative / (a.threshold * 2));
            return (
              <motion.li layout key={a.alert_id} initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: a.acked ? 0.6 : 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 30 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                className={cn('tile relative flex gap-3 overflow-hidden py-2.5 pl-4 pr-3', sel === a.battery_id && 'ring-1 ring-current')}>
                <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: SEV[a.severity] }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <button onClick={() => useStore.getState().select(a.battery_id)} className="num text-[13px] font-semibold hover:underline">{a.battery_id}</button>
                    <span className="num text-[10.5px] text-muted">{relTime(a.ts, now)}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{a.vehicle_id ?? a.station_id}{a.driver_id ? ` · ${driverName(a.driver_id)}` : ''}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: `${SEV[a.severity]}26`, color: SEV[a.severity] }}>{TYPE[a.type]}</span>
                    <div className="relative h-1.5 w-20 overflow-hidden rounded-full bg-black/10 dark:bg-white/10" title={`dT/dt ${a.thermal_derivative} vs ${a.threshold}`}>
                      <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, background: SEV[a.severity] }} />
                      <span className="absolute inset-y-0 w-px bg-current" style={{ left: '50%' }} />
                    </div>
                    <span className="num text-[10px] text-muted">{a.thermal_derivative}/{a.threshold}</span>
                  </div>
                </div>
                <div className="flex flex-col justify-center gap-1.5">
                  <button disabled={a.acked} onClick={() => useStore.getState().ackAlert(a.alert_id)} className="flex items-center gap-1 rounded-full bg-black/[.06] px-2.5 py-1 text-[10.5px] font-medium enabled:hover:bg-inv enabled:hover:text-invfg disabled:opacity-60 dark:bg-white/10">
                    <Check size={11} /> {a.acked ? 'Acked' : 'Ack'}
                  </button>
                  <button disabled={escalated.includes(a.alert_id)} onClick={() => useStore.getState().escalate(a.alert_id)} className="flex items-center gap-1 rounded-full bg-black/[.06] px-2.5 py-1 text-[10.5px] font-medium enabled:hover:bg-inv enabled:hover:text-invfg disabled:opacity-60 dark:bg-white/10">
                    {escalated.includes(a.alert_id) ? <ShieldAlert size={11} /> : <ArrowUpRight size={11} />} {escalated.includes(a.alert_id) ? 'Sent' : 'Escalate'}
                  </button>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
        {!alerts.length && <Skel className="h-20 w-full" />}
      </ul>
    </Card>
  );
}

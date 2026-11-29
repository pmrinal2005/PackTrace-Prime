import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownToLine, ArrowUpFromLine, Bolt, CarFront, Minus, Plug } from 'lucide-react';
import { useStore } from '@/lib/store';
import { nearestStation, useNow, useSelected } from '@/lib/selectors';
import { STATIONS } from '@/lib/config';
import { socColor } from '@/lib/format';
import { Card, CardHead, Fresh, Num, Skel } from '../ui';
import { RoadMap, project } from '../RoadMap';

export function MiniMap({ batteryId }: { batteryId: string }) {
  const b = useStore((s) => s.batteries[batteryId]);
  const veh = useStore((s) => (b?.current_vehicle_id ? s.vehicles[b.current_vehicle_id] : undefined));
  const st = b?.docked_station_id ? STATIONS.find((s) => s.id === b.docked_station_id) : undefined;
  if (!b) return <Skel className="h-[92px] w-full" />;
  const lat = veh?.lat ?? st?.lat ?? 12.95;
  const lon = veh?.lon ?? st?.lon ?? 77.63;
  const [x, y] = project(lat, lon);
  const near = veh ? nearestStation(veh.lat, veh.lon) : st!;
  const area = st ? `${st.name} · ${st.area}` : `Near ${near.name} · ${near.area}`;
  return (
    <div className="relative h-[96px] overflow-hidden rounded-2xl ring-1 ring-hair">
      <RoadMap viewBox={`${x - 170} ${y - 62} 340 124`} className="h-full w-full">
        {STATIONS.map((s) => {
          const [sx, sy] = project(s.lat, s.lon);
          return <rect key={s.id} x={sx - 6} y={sy - 6} width="12" height="12" rx="4" fill="none" stroke="var(--muted)" strokeWidth="1.5" opacity=".6" />;
        })}
        <circle cx={x} cy={y} r="16" fill="#4ade80" opacity=".22" className="hot-pulse" />
        <circle cx={x} cy={y} r="7" className="fill-[#0a0a0a] stroke-white dark:fill-white dark:stroke-black" strokeWidth="3" />
      </RoadMap>
      <div className="absolute inset-x-2 bottom-2 truncate rounded-full bg-black/70 px-2.5 py-1 text-[10px] text-white backdrop-blur">{area}</div>
    </div>
  );
}

export function PackStatus() {
  const b = useSelected();
  const now = useNow(1000);
  const lastTs = b ? Date.parse(b.ts) : 0;
  const segs = useMemo(() => Array.from({ length: 20 }, (_, i) => i), []);
  if (!b) return <Card i={5} className="p-5"><Skel className="mb-3 h-5 w-28" /><Skel className="h-24 w-full" /><Skel className="mt-3 h-8 w-full" /></Card>;
  const filled = Math.round(b.soc / 5);
  const col = socColor(b.soc);
  const charging = b.charge_current_a > 0;
  const docked = !!b.docked_station_id;
  const dir = b.charge_current_a > 0 ? 'Charging' : b.charge_current_a < 0 ? 'Discharging' : 'Idle';
  return (
    <Card i={5} className="flex flex-col p-5">
      <CardHead title="Pack Status" sub={`Updated ${Math.max(0, Math.round((now - lastTs) / 1000))}s ago`} right={<Fresh topic="passport" label={false} />} />
      <div className="mt-3"><MiniMap batteryId={b.battery_id} /></div>
      <div className="mt-3 flex items-end justify-between">
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          {b.fast_charge_flag ? <Bolt size={14} className="text-[#f59e0b]" fill="#f59e0b" /> : charging ? <Plug size={14} /> : null}
          {b.fast_charge_flag ? 'Fast-charging' : dir}
        </div>
        <div className="text-[28px] font-semibold leading-none"><Num value={b.soc} d={0} />
          <span className="text-[14px] text-muted">%</span></div>
      </div>
      <div className="relative mt-2 overflow-hidden rounded-md" role="meter" aria-valuenow={b.soc} aria-valuemin={0} aria-valuemax={100} aria-label="State of charge">
        <div className="flex gap-[3px]">
          {segs.map((i) => (
            <motion.span
              key={i}
              initial={{ opacity: 0, scaleY: 0.3 }}
              animate={{ opacity: 1, scaleY: 1, backgroundColor: i < filled ? col : 'rgba(128,128,128,.22)' }}
              transition={{ delay: 0.3 + i * 0.03, duration: 0.3 }}
              className="h-5 flex-1 rounded-[3px]"
            />
          ))}
        </div>
        {charging && <span className="pointer-events-none absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-transparent via-white/60 to-transparent" style={{ animation: 'sweep 1.6s linear infinite' }} />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="tile p-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-black/[.05] dark:bg-white/10">
            {b.charge_current_a > 0 ? <ArrowDownToLine size={14} strokeWidth={1.5} /> : b.charge_current_a < 0 ? <ArrowUpFromLine size={14} strokeWidth={1.5} /> : <Minus size={14} />}
          </span>
          <p className="num mt-2 text-[14px] font-semibold leading-none"><Num value={Math.abs(b.charge_current_a)} better="none" /> A</p>
          <p className="mt-1 text-[10px] text-muted">{dir}</p>
        </div>
        <div className="tile p-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-black/[.05] dark:bg-white/10">
            {docked ? <Plug size={14} strokeWidth={1.5} /> : <CarFront size={14} strokeWidth={1.5} />}
          </span>
          <p className="num mt-2 truncate text-[14px] font-semibold leading-none">{docked ? b.docked_station_id : b.current_vehicle_id}</p>
          <p className="mt-1 text-[10px] text-muted">{docked ? 'Docked @' : 'On vehicle'}</p>
        </div>
      </div>
    </Card>
  );
}

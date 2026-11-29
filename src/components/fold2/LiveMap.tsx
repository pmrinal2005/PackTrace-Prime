import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Car, Plug } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useScoped } from '@/lib/selectors';
import { STATIONS } from '@/lib/config';
import { VERDICT } from '@/lib/format';
import { Card, CardHead, Fresh } from '../ui';
import { RoadMap, project } from '../RoadMap';

const GEO_R = 62; // geofence radius in map units

export function LiveMap() {
  const vehicles = useStore((s) => s.vehicles);
  const batteries = useStore((s) => s.batteries);
  const alerts = useStore((s) => s.alerts);
  const layers = useStore((s) => s.layers);
  const sel = useStore((s) => s.selectedBatteryId);
  const { stations: scoped } = useScoped();
  const [pulse, setPulse] = useState<Record<string, number>>({});
  const inside = useRef<Record<string, string | null>>({});

  const vlist = Object.values(vehicles);
  const unacked = alerts.filter((a) => !a.acked);

  // geofence entry / exit pulses
  useEffect(() => {
    const upd: Record<string, number> = {};
    vlist.forEach((v) => {
      const [x, y] = project(v.lat, v.lon);
      const st = STATIONS.find((s) => {
        const [sx, sy] = project(s.lat, s.lon);
        return Math.hypot(sx - x, sy - y) < GEO_R;
      });
      const now = st?.id ?? null;
      const prev = inside.current[v.vehicle_id];
      if (prev !== undefined && prev !== now) {
        if (prev) upd[prev] = Date.now();
        if (now) upd[now] = Date.now();
      }
      inside.current[v.vehicle_id] = now;
    });
    if (Object.keys(upd).length) setPulse((p) => ({ ...p, ...upd }));
  }, [vehicles]); // eslint-disable-line react-hooks/exhaustive-deps

  const alertPts = useMemo(() => {
    const out: { id: string; x: number; y: number; sev: string }[] = [];
    unacked.slice(0, 12).forEach((a) => {
      const b = batteries[a.battery_id];
      const v = b?.current_vehicle_id ? vehicles[b.current_vehicle_id] : undefined;
      const st = b?.docked_station_id ? STATIONS.find((s) => s.id === b.docked_station_id) : undefined;
      const p = v ? project(v.lat, v.lon) : st ? project(st.lat, st.lon) : null;
      if (p) out.push({ id: a.alert_id, x: p[0] + 10, y: p[1] - 14, sev: a.severity });
    });
    return out;
  }, [unacked, batteries, vehicles]);

  const chip = (k: 'vehicles' | 'stations' | 'alerts', label: string, n: number, icon: React.ReactNode) => (
    <button key={k} onClick={() => useStore.setState({ layers: { ...layers, [k]: !layers[k] } })} aria-pressed={layers[k]} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition', layers[k] ? 'bg-inv text-invfg' : 'tile text-muted')}>
      {icon} {label} <span className="num opacity-80">{n}</span>
    </button>
  );

  return (
    <Card id="live-map" i={0} className="flex flex-col p-5 xl:col-span-7" lift={false}>
      <CardHead title="Live Geofence Map" sub="Vehicles coloured by the verdict of the mounted battery" right={<Fresh topic="pos" />} />
      <div className="mt-3 flex flex-wrap gap-2">
        {chip('vehicles', 'Vehicles', vlist.length, <Car size={13} />)}
        {chip('stations', 'Stations', scoped.length, <Plug size={13} />)}
        {chip('alerts', 'Alerts', unacked.length, <AlertTriangle size={13} />)}
      </div>
      <div className="relative mt-3 min-h-[320px] flex-1 overflow-hidden rounded-2xl ring-1 ring-hair">
        <RoadMap className="absolute inset-0 h-full w-full">
          {layers.stations &&
            STATIONS.map((s) => {
              const [x, y] = project(s.lat, s.lon);
              const on = scoped.some((c) => c.id === s.id);
              const p = pulse[s.id];
              return (
                <g key={s.id} opacity={on ? 1 : 0.3}>
                  <circle cx={x} cy={y} r={GEO_R} fill="#4ade80" fillOpacity=".06" stroke="#4ade80" strokeOpacity=".5" strokeDasharray="5 5" />
                  {p && Date.now() - p < 3000 && <circle key={p} cx={x} cy={y} r={GEO_R} fill="none" stroke="#4ade80" strokeWidth="3"><animate attributeName="r" from={GEO_R} to={GEO_R + 50} dur="1.6s" /><animate attributeName="opacity" from="1" to="0" dur="1.6s" /></circle>}
                  <rect x={x - 11} y={y - 11} width="22" height="22" rx="7" className="fill-[#0a0a0a] dark:fill-white" />
                  <path d={`M${x - 3} ${y - 5} l6 0 l-2.5 4 l3 0 l-5 6 l1 -4.5 l-3 0z`} className="fill-white dark:fill-black" />
                  <text x={x} y={y + 27} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--text)">{s.name}</text>
                </g>
              );
            })}
          {layers.vehicles &&
            vlist.map((v) => {
              const b = batteries[v.battery_id];
              const col = b ? VERDICT[b.verdict.status].color : '#7C93B5';
              const [x, y] = project(v.lat, v.lon);
              const trail = v.trail.map((p) => project(p.lat, p.lon));
              const on = sel === v.battery_id;
              return (
                <g key={v.vehicle_id} style={{ cursor: 'pointer' }} onClick={() => useStore.getState().select(v.battery_id)}>
                  {trail.length > 1 && <polyline points={trail.map((p) => p.join(',')).join(' ')} fill="none" stroke={col} strokeWidth="2.5" strokeOpacity=".5" strokeLinecap="round" strokeLinejoin="round" />}
                  {on && <circle cx={x} cy={y} r="17" fill="none" stroke={col} strokeWidth="2" className="hot-pulse" />}
                  <g transform={`translate(${x} ${y}) rotate(${v.heading})`}>
                    <path d="M0 -13 L8 8 L0 4 L-8 8 Z" fill={col} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
                  </g>
                  <text x={x + 12} y={y + 18} fontSize="11" fontWeight="600" className="num" fill="var(--text)">{v.vehicle_id}</text>
                  <title>{`${v.vehicle_id} · ${v.battery_id} · ${v.speed} km/h`}</title>
                </g>
              );
            })}
          {layers.alerts && alertPts.map((a) => (
            <g key={a.id} transform={`translate(${a.x} ${a.y})`}>
              <path d="M0 -9 L9 7 L-9 7 Z" fill={a.sev === 'critical' ? '#ef4444' : a.sev === 'warn' ? '#fb923c' : '#7c93b5'} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" className="hot-pulse" />
              <rect x="-1" y="-3" width="2" height="6" fill="#fff" />
            </g>
          ))}
        </RoadMap>
      </div>
    </Card>
  );
}

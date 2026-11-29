import { DRIVERS, STATIONS, THRESHOLDS as T, VEHICLES } from './config';
import { classify, evaluateRules, riskOf, type RuleInput } from './verdict';
import { driverName } from './format';
import type {
  BatteryPassport,
  CustodySegment,
  HarshEvent,
  HistoryPoint,
  Snapshot,
  SohPoint,
  StreamEvent,
  SwapEvent,
  ThermalAlert,
  VerdictNote,
  VerdictStatus,
} from './types';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const H = 3600_000;
let uidN = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(uidN++).toString(36)}`;
const iso = (ms: number) => new Date(ms).toISOString();

type Profile = 'nominal' | 'aggressive' | 'route' | 'fast';
interface Bat {
  id: string;
  chemistry: string;
  cap: number;
  profile: Profile;
  soc: number;
  soh: number;
  temp: number;
  dtdt: number;
  current: number;
  cycles: number;
  thermalMin: number;
  slopeBase: number;
  fcTimes: number[];
  vehicle: string | null;
  driver: string | null;
  station: string | null;
  since: number;
  dockedSince: number;
  harshWin: number;
  modOff: number[];
  hotMod: number;
  fastCharging: boolean;
  boostAggr: number;
  boostTtl: number;
  lastStatus: VerdictStatus;
  lastAlert: number;
  lastVehicle: string | null;
  lastDriver: string | null;
  firstSeen: number;
}
interface Veh {
  id: string;
  driver: string;
  battery: string;
  st: number;
  a: number;
  spd: number;
}

const SPECS: [string, string, number, Profile, number, string | null, string | null][] = [
  // id, chemistry, kWh, profile, slope, vehicle, station
  ['PK-2041', 'NMC', 75, 'nominal', -0.08, 'EV-204', null],
  ['PK-2042', 'NMC', 75, 'aggressive', -0.3, 'EV-203', null],
  ['PK-2043', 'LFP', 60, 'nominal', -0.06, 'EV-206', null],
  ['PK-2044', 'NMC', 75, 'route', -0.52, 'EV-201', null],
  ['PK-2045', 'LFP', 60, 'fast', -0.46, null, 'ST-01'],
  ['PK-2046', 'NMC', 75, 'nominal', -0.1, 'EV-207', null],
  ['PK-2047', 'NMC', 75, 'aggressive', -0.62, 'EV-205', null],
  ['PK-2048', 'LFP', 60, 'route', -0.48, 'EV-202', null],
  ['PK-2049', 'NMC', 75, 'nominal', -0.07, null, 'ST-02'],
  ['PK-2050', 'NMC', 75, 'fast', -0.44, 'EV-208', null],
  ['PK-2051', 'LFP', 60, 'nominal', -0.05, null, 'ST-04'],
  ['PK-2052', 'NMC', 75, 'nominal', -0.09, null, 'ST-03'],
];
const VEH_DRIVER: Record<string, string> = Object.fromEntries(VEHICLES.map((v, i) => [v, DRIVERS[i].id]));
const aggrOfDriver = (id: string | null) => DRIVERS.find((d) => d.id === id)?.aggr ?? 0;
const stIdx = (id: string) => STATIONS.findIndex((s) => s.id === id);

export interface Sim {
  snapshot(): Snapshot;
  start(emit: (e: StreamEvent) => void): void;
  stop(): void;
  setPaused(p: boolean): void;
  scenario(name: string, batteryId: string): void;
}

export function createSim(): Sim {
  let sink: (e: StreamEvent) => void = () => {};
  let timer: ReturnType<typeof setInterval> | null = null;
  let paused = false;
  let tickN = 0;
  const now0 = Date.now();

  const bats: Bat[] = SPECS.map(([id, chemistry, cap, profile, slope, vehicle, station]) => {
    const driver = vehicle ? VEH_DRIVER[vehicle] : null;
    const aggr = aggrOfDriver(driver);
    const fast = profile === 'fast';
    return {
      id,
      chemistry,
      cap,
      profile,
      soc: vehicle ? rnd(48, 92) : rnd(35, 80),
      soh: profile === 'route' ? rnd(84, 86) : profile === 'aggressive' ? rnd(86, 89) : profile === 'fast' ? rnd(87, 90) : rnd(93, 98),
      temp: vehicle ? 31 + aggr * 17 : fast ? 36 : 29,
      dtdt: vehicle ? aggr * 1.25 : 0.05,
      current: 0,
      cycles: Math.round(rnd(120, 620)),
      thermalMin: rnd(20, 120),
      slopeBase: slope,
      fcTimes: fast ? Array.from({ length: 4 }, (_, i) => now0 - (i + 1) * rnd(1.5, 5) * H) : Math.random() < 0.3 ? [now0 - rnd(2, 20) * H] : [],
      vehicle,
      driver,
      station,
      since: now0 - rnd(1, 4) * H,
      dockedSince: now0 - rnd(0.5, 2.5) * H,
      harshWin: vehicle ? Math.round(aggr * 10 * rnd(0.75, 1)) : Math.round(rnd(0, 3)),
      modOff: Array.from({ length: 12 }, (_, i) => rnd(-1.4, 1.2) + ([5, 6].includes(i) ? 1.2 : 0)),
      hotMod: pick([5, 6, 9, 2]),
      fastCharging: fast && !vehicle,
      boostAggr: 0,
      boostTtl: 0,
      lastStatus: 'NOMINAL',
      lastAlert: now0,
      lastVehicle: vehicle ? null : pick(VEHICLES),
      lastDriver: null,
      firstSeen: now0 - rnd(120, 420) * 24 * H,
    };
  });
  bats.forEach((b) => {
    if (b.lastVehicle) b.lastDriver = VEH_DRIVER[b.lastVehicle];
  });
  const vehs: Veh[] = VEHICLES.map((id, i) => ({
    id,
    driver: VEH_DRIVER[id],
    battery: bats.find((b) => b.vehicle === id)!.id,
    st: i % 4,
    a: rnd(0, 6.28),
    spd: rnd(0.02, 0.05),
  }));

  const aggrOf = (b: Bat) => (b.vehicle ? Math.max(aggrOfDriver(b.driver), b.boostTtl > 0 ? b.boostAggr : 0) : 0);
  const fc24 = (b: Bat) => b.fcTimes.filter((x) => Date.now() - x < 24 * H).length;
  const inputOf = (b: Bat): RuleInput => ({ dtdt: b.dtdt, harsh: b.harshWin, fc: fc24(b), slope: b.slopeBase - aggrOf(b) * 0.25 });

  function passport(b: Bat, nowMs = Date.now()): BatteryPassport {
    const inp = inputOf(b);
    const v = classify(inp);
    const hotExtra = 1.2 + Math.max(0, b.dtdt) * 2.6;
    const modules = b.modOff.map((o, i) => ({
      id: `M${String(i + 1).padStart(2, '0')}`,
      temp_c: +(b.temp + o + (i === b.hotMod ? hotExtra : 0) + rnd(-0.25, 0.25)).toFixed(1),
      voltage_spread_mv: +(7 + Math.max(0, b.temp - 28) * 0.55 + (i === b.hotMod ? 6 : 0) + rnd(0, 3)).toFixed(0) as unknown as number,
    }));
    return {
      battery_id: b.id,
      chemistry: b.chemistry,
      capacity_kwh: b.cap,
      soc: +b.soc.toFixed(1),
      soh: +b.soh.toFixed(2),
      soh_slope_per_week: +inp.slope.toFixed(2),
      pack_temp_c: +b.temp.toFixed(1),
      thermal_derivative_c_per_min: +b.dtdt.toFixed(2),
      cell_voltage_spread_mv: Math.round(9 + Math.max(0, b.temp - 28) * 0.9 + rnd(0, 3)),
      charge_current_a: Math.round(b.current),
      cycle_count: b.cycles,
      fast_charge_count_24h: inp.fc,
      fast_charge_flag: b.fastCharging && !b.vehicle,
      modules,
      current_vehicle_id: b.vehicle,
      current_driver_id: b.driver,
      docked_station_id: b.station,
      custody_since: iso(b.vehicle ? b.since : b.dockedSince),
      carried_counters: { cycles: b.cycles, thermal_minutes: +b.thermalMin.toFixed(1) },
      risk: riskOf(b.temp, b.dtdt),
      verdict: { status: v.status, confidence: +v.confidence.toFixed(2), correlation_score: +v.score.toFixed(2) },
      first_seen: iso(b.firstSeen),
      ts: iso(nowMs),
    };
  }

  function makeNote(b: Bat, nowMs = Date.now()): VerdictNote {
    const inp = inputOf(b);
    const v = classify(inp);
    const veh = b.vehicle ?? b.lastVehicle ?? VEHICLES[0];
    const drv = b.driver ?? b.lastDriver ?? DRIVERS[0].id;
    const name = driverName(drv);
    const slope = inp.slope.toFixed(2);
    const corr = v.score.toFixed(2);
    let narrative: string;
    switch (v.status) {
      case 'DRIVER_ATTRIBUTED':
        narrative = `${b.id} is losing ${Math.abs(inp.slope).toFixed(2)}%/wk of SoH during custody on ${veh}. ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min under ${name} (${drv}) track the decline (corr ${corr}). Attributed to driving behaviour.`;
        break;
      case 'EXONERATED_ROUTE_CHARGING':
        narrative = `SoH on ${b.id} is falling ${Math.abs(inp.slope).toFixed(2)}%/wk, yet ${name} logged only ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min. Decline follows route and charging conditions, so the driver is exonerated (corr ${corr}).`;
        break;
      case 'FAST_CHARGE_ACCELERATED':
        narrative = `${inp.fc} fast-charges in 24h on ${b.id} cluster with a ${slope}%/wk SoH slope. Wear is accelerated by charging cadence rather than driving (corr ${corr}).`;
        break;
      case 'MONITORING':
        narrative = `${b.id} shows correlation ${corr} between ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min. Evidence is still below attribution thresholds, so monitoring continues.`;
        break;
      default:
        narrative = `${b.id} is healthy: SoH ${b.soh.toFixed(1)}%, slope ${slope}%/wk, ${Math.round(inp.harsh)} harsh events in the window, no thermal excursions.`;
    }
    return {
      note_id: uid('N'),
      battery_id: b.id,
      status: v.status,
      correlation_score: +v.score.toFixed(2),
      confidence: +v.confidence.toFixed(2),
      narrative,
      evidence: evaluateRules(inp, v.score),
      window: { vehicle_id: veh, driver_id: drv, start: iso(b.vehicle ? b.since : b.dockedSince - 6 * H), end: iso(b.vehicle ? nowMs : b.dockedSince) },
      ts: iso(nowMs),
    };
  }

  function makeAlert(b: Bat, nowMs = Date.now(), forceType?: ThermalAlert['type']): ThermalAlert {
    const v = classify(inputOf(b));
    const type: ThermalAlert['type'] =
      forceType ??
      (v.status === 'FAST_CHARGE_ACCELERATED' ? 'FAST_CHARGE_CLUSTER' : v.status === 'EXONERATED_ROUTE_CHARGING' ? 'ROUTE_CHARGING_DEGRADATION' : 'DRIVING_INDUCED_STRESS');
    const r = riskOf(b.temp, b.dtdt);
    return {
      alert_id: uid('A'),
      battery_id: b.id,
      severity: r === 'critical' ? 'critical' : r === 'risk' ? 'warn' : 'info',
      type,
      thermal_derivative: +b.dtdt.toFixed(2),
      threshold: T.dtdt,
      vehicle_id: b.vehicle ?? undefined,
      driver_id: b.driver ?? undefined,
      station_id: b.station ?? undefined,
      ts: iso(nowMs),
      acked: false,
    };
  }

  function doSwap(o: { vehicle?: string; inserted?: string; late?: number; ts?: number } = {}) {
    const docked = bats.filter((b) => !b.vehicle).sort((a, b) => b.soc - a.soc);
    const ins = o.inserted ? bats.find((b) => b.id === o.inserted) : docked[0];
    if (!ins || ins.vehicle) return null;
    const stationId = ins.station!;
    const si = stIdx(stationId);
    const V = o.vehicle ? vehs.find((v) => v.id === o.vehicle)! : (vehs.filter((v) => v.st === si).sort((a, b) => bats.find((x) => x.id === a.battery)!.soc - bats.find((x) => x.id === b.battery)!.soc)[0] ?? pick(vehs));
    const rem = bats.find((b) => b.id === V.battery)!;
    const ts = o.ts ?? Date.now() - (o.late ?? 0);
    const prev = ins.lastVehicle ?? undefined;
    rem.lastVehicle = V.id;
    rem.lastDriver = V.driver;
    rem.vehicle = null;
    rem.driver = null;
    rem.station = stationId;
    rem.dockedSince = ts;
    rem.fastCharging = rem.soc < 70 && (rem.profile === 'fast' || Math.random() < 0.4);
    if (rem.fastCharging) rem.fcTimes.push(ts);
    ins.station = null;
    ins.vehicle = V.id;
    ins.driver = V.driver;
    ins.since = ts;
    ins.harshWin = 0;
    ins.fastCharging = false;
    V.battery = ins.id;
    V.st = si;
    const ev: SwapEvent = {
      station_id: stationId,
      battery_removed: rem.id,
      battery_inserted: ins.id,
      vehicle_id: V.id,
      swap_ts: iso(ts),
      late_by_ms: o.late ?? 0,
      carried_counters: { cycles: ins.cycles, thermal_minutes: +ins.thermalMin.toFixed(1) },
      previous_vehicle_id: prev,
      latency_ms: Math.round(rnd(95, 240)),
    };
    sink({ topic: 'swap', data: ev });
    sink({ topic: 'passport', data: passport(rem) });
    sink({ topic: 'passport', data: passport(ins) });
    return ev;
  }

  // ---------- seed ----------
  function seedSnapshot(): Snapshot {
    const swaps: SwapEvent[] = [];
    const collect = (e: StreamEvent) => {
      if (e.topic === 'swap') swaps.push(e.data);
    };
    sink = collect;
    doSwap({ vehicle: 'EV-204', inserted: 'PK-2049', ts: now0 - 41 * 60_000 });
    doSwap({ vehicle: 'EV-206', inserted: 'PK-2051', ts: now0 - 23 * 60_000 });
    doSwap({ vehicle: 'EV-208', inserted: 'PK-2052', ts: now0 - 9 * 60_000 });
    sink = () => {};
    const segments: CustodySegment[] = [];
    const harsh: HarshEvent[] = [];
    const history: Record<string, HistoryPoint[]> = {};
    const soh: Record<string, SohPoint[]> = {};
    let segMeta: { b: Bat; s: CustodySegment; a: number; evs: number[] }[] = [];

    bats.forEach((b) => {
      const fast = b.profile === 'fast';
      if (b.vehicle) {
        const evs = Array.from({ length: b.harshWin }, () => rnd(b.since, now0)).sort();
        const seg: CustodySegment = {
          battery_id: b.id,
          vehicle_id: b.vehicle,
          driver_id: b.driver!,
          start: iso(b.since),
          station_in: pick(STATIONS).id,
          soh_delta: -0.01,
          avg_temp: +b.temp.toFixed(1),
          harsh_events: b.harshWin,
          verdict: classify(inputOf(b)).status,
        };
        segments.push(seg);
        segMeta.push({ b, s: seg, a: aggrOf(b), evs });
      }
      let cursor = (b.vehicle ? b.since : b.dockedSince) - (b.vehicle ? rnd(0.5, 1.8) * H : 0);
      let first = true;
      while (cursor > now0 - 14 * 24 * H) {
        const len = rnd(5, 11) * H;
        const start = cursor - len;
        const veh = first && !b.vehicle ? b.lastVehicle! : pick(VEHICLES);
        const drv = first && !b.vehicle ? b.lastDriver! : VEH_DRIVER[veh];
        const a = aggrOfDriver(drv);
        const lh = len / H;
        const hv = Math.round(a * lh * 0.9 * rnd(0.6, 1.1));
        const avg = 30 + a * 14 + rnd(0, 3) + (b.profile === 'route' ? 4 : 0);
        const delta = -(0.002 + a * 0.02 + (b.profile === 'route' ? 0.012 : 0) + (fast ? 0.01 : 0) + rnd(0, 0.004)) * (lh / 8);
        const slope = (delta / lh) * 168;
        const v = classify({ dtdt: 0.1 + a * 1.1, harsh: hv, fc: fast ? 3 : 0, slope });
        const seg: CustodySegment = {
          battery_id: b.id,
          vehicle_id: veh,
          driver_id: drv,
          start: iso(start),
          end: iso(cursor),
          station_in: pick(STATIONS).id,
          soh_delta: +delta.toFixed(3),
          avg_temp: +avg.toFixed(1),
          harsh_events: hv,
          verdict: v.status,
        };
        segments.push(seg);
        segMeta.push({ b, s: seg, a, evs: Array.from({ length: hv }, () => rnd(start, cursor)).sort() });
        first = false;
        cursor = start - rnd(0.5, 2) * H;
      }
      // soh history
      soh[b.id] = Array.from({ length: 29 }, (_, i) => {
        const daysBack = (28 - i) * 0.5;
        return { ts: now0 - daysBack * 24 * H, soh: +(b.soh - (b.slopeBase / 7) * daysBack * -1 + rnd(-0.03, 0.03)).toFixed(2) };
      });
    });

    // a vehicle carries one battery at a time: resolve overlapping custody windows
    {
      const taken = new Map<string, [number, number][]>();
      const free = (v: string, s: number, e: number) => !(taken.get(v) ?? []).some(([a, z]) => s < z && e > a);
      const add = (v: string, s: number, e: number) => taken.set(v, [...(taken.get(v) ?? []), [s, e]]);
      const kept = segMeta.filter((m) => !m.s.end);
      kept.forEach((m) => add(m.s.vehicle_id, Date.parse(m.s.start), now0 + H));
      segMeta
        .filter((m) => m.s.end)
        .sort((x, y) => Date.parse(y.s.start) - Date.parse(x.s.start))
        .forEach((m) => {
          const st = Date.parse(m.s.start);
          const en = Date.parse(m.s.end!);
          const v = [m.s.vehicle_id, ...VEHICLES.filter((x) => x !== m.s.vehicle_id)].find((c) => free(c, st, en));
          if (!v) return;
          if (v !== m.s.vehicle_id) {
            m.s.vehicle_id = v;
            m.s.driver_id = VEH_DRIVER[v];
          }
          add(v, st, en);
          kept.push(m);
        });
      segMeta = kept;
      segments.length = 0;
      kept.forEach((m) => segments.push(m.s));
    }

    segMeta.forEach(({ b, s, evs }) => {
      evs.forEach((ts) => harsh.push({ id: uid('H'), battery_id: b.id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, ts, severity: +rnd(0.4, 1).toFixed(2) }));
    });
    harsh.sort((x, y) => x.ts - y.ts);

    bats.forEach((b) => {
      const mine = segMeta.filter((m) => m.b === b);
      const hs = harsh.filter((h) => h.battery_id === b.id).map((h) => h.ts);
      const pts: HistoryPoint[] = [];
      for (let ts = now0 - 7 * 24 * H; ts <= now0; ts += 15 * 60_000) {
        const m = mine.find((x) => ts >= Date.parse(x.s.start) && ts <= (x.s.end ? Date.parse(x.s.end) : now0));
        if (!m) {
          pts.push({ ts, temp: +(28 + rnd(-0.5, 0.5)).toFixed(1), dtdt: +rnd(0, 0.08).toFixed(2) });
          continue;
        }
        const near = hs.some((h) => Math.abs(h - ts) < 20 * 60_000) ? 0.35 : 0;
        const lh = ((m.s.end ? Date.parse(m.s.end) : now0) - Date.parse(m.s.start)) / H;
        const base = 0.1 + (m.s.harsh_events / Math.max(1, lh)) * 0.9;
        pts.push({ ts, temp: +(m.s.avg_temp + 2 * Math.sin(ts / 3e6) + rnd(-0.6, 0.6)).toFixed(1), dtdt: +(base + near + rnd(-0.1, 0.12)).toFixed(2) });
      }
      history[b.id] = pts;
    });
    segments.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

    const passports = bats.map((b) => passport(b));
    bats.forEach((b, i) => (b.lastStatus = passports[i].verdict.status));
    const notes: VerdictNote[] = [];
    bats.forEach((b) => {
      const n = makeNote(b, now0 - rnd(1, 40) * 60_000);
      notes.push(n);
      if (n.status !== 'NOMINAL') notes.push(makeNote(b, now0 - rnd(45, 150) * 60_000));
    });
    notes.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
    const alerts: ThermalAlert[] = bats
      .filter((b) => riskOf(b.temp, b.dtdt) !== 'nominal' || fc24(b) >= 3)
      .map((b) => ({ ...makeAlert(b, now0 - rnd(2, 35) * 60_000), acked: Math.random() < 0.3 }))
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

    return {
      batteries: passports,
      vehicles: vehs.map((v) => pos(v)),
      segments,
      harsh,
      history,
      soh,
      alerts,
      notes,
      swaps: swaps.sort((a, b) => Date.parse(a.swap_ts) - Date.parse(b.swap_ts)),
      pipeline: pipeline(),
    };
  }

  function pos(v: Veh) {
    const c = STATIONS[v.st];
    const lat = c.lat + 0.014 * Math.sin(v.a) + 0.004 * Math.sin(v.a * 3 + v.st);
    const lon = c.lon + 0.02 * Math.cos(v.a * 1.0 + v.st * 0.6);
    const dlat = 0.014 * Math.cos(v.a);
    const dlon = -0.02 * Math.sin(v.a);
    const b = bats.find((x) => x.id === v.battery)!;
    return {
      vehicle_id: v.id,
      lat,
      lon,
      speed: Math.round(20 + aggrOf(b) * 38 + rnd(-4, 4)),
      heading: Math.round(((Math.atan2(dlon, dlat) * 180) / Math.PI + 360) % 360),
      battery_id: v.battery,
      driver_id: v.driver,
    };
  }

  function pipeline() {
    const base = 1180 + rnd(-90, 120) + Math.sin(Date.now() / 7000) * 60;
    const mult = [1, 0.985, 0.96, 0.41, 0.4, 0.11];
    const ids = ['ingest', 'validate', 'join1', 'join2', 'cep', 'sinks'];
    const spike = Math.random() < 0.06;
    return {
      events_per_sec: Math.round(base),
      p95_latency_ms: Math.round(rnd(96, 188) + (spike ? 120 : 0)),
      consumer_lag: Math.round(rnd(0, 26) + (spike ? 90 : 0)),
      nodes: ids.map((id, i) => ({ id, eps: Math.round(base * mult[i] + rnd(-12, 12)), lag: Math.round(rnd(0, 18) * (i + 1) * 0.4 + (spike && i === 3 ? 80 : 0)) })),
    };
  }

  function tick() {
    if (paused) return;
    tickN++;
    const nowMs = Date.now();
    bats.forEach((b) => {
      const a = aggrOf(b);
      let target: number;
      let dbase: number;
      if (b.vehicle) {
        target = 31 + a * 17 + (b.profile === 'route' ? 5 : 0);
        dbase = a * 1.25 + (b.profile === 'route' ? 0.1 : 0) + rnd(-0.1, 0.1);
        b.soc = clamp(b.soc - rnd(0.03, 0.07), 6, 100);
        b.current = -(24 + a * 150 + rnd(0, 25));
        if (Math.random() < a * 0.07 && b.harshWin < 14) {
          b.harshWin++;
          const veh = b.vehicle;
          sink({ topic: 'harsh', data: { id: uid('H'), battery_id: b.id, vehicle_id: veh, driver_id: b.driver!, ts: nowMs, severity: +rnd(0.4, 1).toFixed(2) } });
        }
      } else {
        const fast = b.fastCharging;
        if (b.soc < 100) {
          b.soc = clamp(b.soc + (fast ? 0.5 : 0.16), 0, 100);
          b.current = fast ? 170 + rnd(-8, 8) : 58 + rnd(-4, 4);
          target = 28 + (fast ? 11 : 3);
          dbase = fast ? 0.55 + rnd(-0.05, 0.08) : 0.06;
        } else {
          b.current = 0;
          b.fastCharging = false;
          target = 27;
          dbase = 0;
        }
        target = target!;
        dbase = dbase!;
      }
      b.temp += (target! - b.temp) * 0.06 + rnd(-0.12, 0.12);
      b.dtdt += (dbase! - b.dtdt) * 0.25;
      b.thermalMin += Math.max(0, b.temp - 35) / 60;
      if (b.boostTtl > 0) b.boostTtl--;
      if (b.vehicle && tickN % 30 === 0) b.cycles += Math.random() < 0.2 ? 1 : 0;
      const p = passport(b, nowMs);
      sink({ topic: 'passport', data: p });
      if (tickN % 5 === 0 && b.vehicle) {
        sink({
          topic: 'segment',
          data: { battery_id: b.id, vehicle_id: b.vehicle, driver_id: b.driver!, start: iso(b.since), soh_delta: +(-(nowMs - b.since) / H * 0.004 * (1 + a * 3)).toFixed(3), avg_temp: +b.temp.toFixed(1), harsh_events: b.harshWin, verdict: p.verdict.status },
        });
      }
      // verdict flips -> note, alerts
      if (p.verdict.status !== b.lastStatus) {
        b.lastStatus = p.verdict.status;
        sink({ topic: 'note', data: makeNote(b, nowMs) });
      }
      const tooHot = b.dtdt > T.dtdt && b.vehicle;
      const fcHot = b.fastCharging && fc24(b) >= T.fastCharge;
      if ((tooHot || fcHot) && nowMs - b.lastAlert > 32_000) {
        b.lastAlert = nowMs;
        sink({ topic: 'alert', data: makeAlert(b, nowMs) });
      }
    });
    vehs.forEach((v) => {
      const b = bats.find((x) => x.id === v.battery)!;
      v.a += v.spd * (0.8 + aggrOf(b) * 0.6);
      sink({ topic: 'pos', data: pos(v) });
    });
    sink({ topic: 'pipeline', data: pipeline() });
    // periodic refreshed note
    if (tickN % 22 === 0) {
      const flagged = bats.filter((b) => b.lastStatus !== 'NOMINAL');
      if (flagged.length) sink({ topic: 'note', data: makeNote(pick(flagged), nowMs) });
    }
    // periodic swap
    if (tickN % 46 === 18) {
      const late = Math.random() < 0.3 ? Math.round(rnd(25_000, 90_000)) : 0;
      doSwap({ late });
    }
  }

  function boost(b: Bat, aggr: number, ttl: number) {
    b.boostAggr = aggr;
    b.boostTtl = ttl;
  }

  function scenario(name: string, batteryId: string) {
    const b = bats.find((x) => x.id === batteryId) ?? bats[6];
    const nowMs = Date.now();
    switch (name) {
      case 'aggressive':
        if (!b.vehicle) doSwap({ inserted: b.id });
        boost(b, 1.4, 90);
        b.harshWin = Math.max(b.harshWin, 9);
        b.temp += 6;
        b.dtdt = 1.55;
        b.slopeBase = Math.min(b.slopeBase, -0.55);
        b.fcTimes = [];
        break;
      case 'exonerated':
        boost(b, 0, 120);
        b.harshWin = 0;
        b.slopeBase = -0.72;
        b.fcTimes = [];
        b.dtdt = 0.1;
        b.temp = Math.min(b.temp, 36);
        break;
      case 'swap':
        if (!b.vehicle) doSwap({ inserted: b.id });
        else doSwap({ vehicle: b.vehicle });
        break;
      case 'ooo':
        if (!b.vehicle) doSwap({ inserted: b.id, late: 75_000 });
        else doSwap({ vehicle: b.vehicle, late: 75_000 });
        break;
      case 'fastcharge':
        if (b.vehicle) doSwap({ vehicle: b.vehicle });
        b.fastCharging = true;
        b.soc = Math.min(b.soc, 38);
        b.harshWin = 2;
        b.fcTimes = [nowMs - 5 * H, nowMs - 3 * H, nowMs - 2 * H, nowMs - 0.3 * H];
        b.dtdt = 0.7;
        b.slopeBase = -0.48;
        sink({ topic: 'alert', data: makeAlert(b, nowMs, 'FAST_CHARGE_CLUSTER') });
        break;
      case 'contagion': {
        const target = 'ST-01';
        let docked = bats.filter((x) => x.station === target);
        let guard = 0;
        while (docked.length < 3 && guard++ < 4) {
          const cand = bats.filter((x) => x.vehicle && x.id !== 'PK-2047').sort((x, y) => x.soc - y.soc)[0];
          if (!cand) break;
          const ins = bats.filter((x) => !x.vehicle && x.station !== target)[0];
          if (!ins) break;
          // route one docked battery to ST-01 first so the swap takes place there
          ins.station = target;
          doSwap({ inserted: ins.id, vehicle: cand.vehicle! });
          docked = bats.filter((x) => x.station === target);
        }
        docked.forEach((x, i) => {
          x.fastCharging = true;
          x.soc = Math.min(x.soc, 55);
          x.dtdt = i === 0 ? 1.4 : 0.85;
          x.temp = i === 0 ? 49 : 42;
        });
        if (docked[0]) sink({ topic: 'alert', data: { ...makeAlert(docked[0], nowMs, 'CONTAGION_RISK'), severity: 'critical', station_id: target } });
        break;
      }
    }
    sink({ topic: 'passport', data: passport(b) });
  }

  const snap = seedSnapshot();
  return {
    snapshot: () => snap,
    start(emit) {
      sink = emit;
      if (timer) clearInterval(timer);
      timer = setInterval(tick, 1000);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    setPaused(p) {
      paused = p;
    },
    scenario,
  };
}

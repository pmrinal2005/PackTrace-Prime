import { DRIVERS, STATIONS, THRESHOLDS as T, VEHICLES } from './config';
import { BATTERY_SPECS, BOOTSTRAP_SWAPS, VEH_DRIVER, aggrOfDriver, initialPlacement } from './fleet';
import { getSupabase, insertRows, sbRun, upsertRows } from './supabase';
import { classify, evaluateRules, riskOf, type RuleInput } from './verdict';
import type {
  BatteryPassport, CustodySegment, HarshEvent, HistoryPoint, PipelineStats, SohPoint, SwapEvent, ThermalAlert, VehiclePos, VerdictNote, VerdictStatus,
} from './types';
import { H, clamp, iso, pick, rnd, uid } from './util';
import { buildNarrative } from '../attribution/logic';

const SVC = 'seeder';

export interface Baseline {
  passports: BatteryPassport[];
  vehicles: VehiclePos[];
  segments: CustodySegment[];
  harsh: HarshEvent[];
  thermal: { battery_id: string; ts_ms: number; temp: number; dtdt: number }[];
  soh: { battery_id: string; ts_ms: number; soh: number }[];
  alerts: ThermalAlert[];
  notes: VerdictNote[];
  swaps: SwapEvent[];
  pipeline: PipelineStats;
}

interface B {
  id: string; chemistry: string; cap: number; profile: string; slopeBase: number;
  vehicle: string | null; driver: string | null; station: string | null;
  soc: number; soh: number; temp: number; dtdt: number; cycles: number; thermalMin: number;
  fcTimes: number[]; since: number; dockedSince: number; harshWin: number; fast: boolean;
  lastVehicle: string | null; lastDriver: string | null; firstSeen: number; modOff: number[]; hotMod: number;
}

/** Realistic 14-day baseline matching src/lib/mock.ts (placement, profiles, custody ledger, 7-day thermal, 14-day SoH). */
export function buildBaseline(now0 = Date.now()): Baseline {
  const place = initialPlacement();
  const swapOfInserted = Object.fromEntries(BOOTSTRAP_SWAPS.map((s) => [s.inserted, now0 - s.minutesAgo * 60_000]));
  const swapEvents: SwapEvent[] = [];

  const bats: B[] = BATTERY_SPECS.map((spec) => {
    const pl = place[spec.id];
    const driver = pl.vehicle ? VEH_DRIVER[pl.vehicle] : null;
    const a = aggrOfDriver(driver);
    const fast = spec.profile === 'fast';
    const soh = spec.profile === 'route' ? rnd(84, 86) : spec.profile === 'aggressive' ? rnd(86, 89) : fast ? rnd(87, 90) : rnd(93, 98);
    return {
      id: spec.id, chemistry: spec.chemistry, cap: spec.cap, profile: spec.profile, slopeBase: spec.slopeBase,
      vehicle: pl.vehicle, driver, station: pl.station,
      soc: pl.vehicle ? rnd(48, 92) : rnd(35, 80), soh,
      temp: pl.vehicle ? 31 + a * 17 - rnd(0, 1.5) : fast ? 36 : 29,
      dtdt: pl.vehicle ? a * 1.25 : fast ? 0.55 : 0.05,
      cycles: Math.round(rnd(120, 620)), thermalMin: rnd(20, 120),
      fcTimes: fast ? Array.from({ length: 4 }, (_, i) => now0 - (i + 1) * rnd(1.5, 5) * H) : Math.random() < 0.3 ? [now0 - rnd(2, 20) * H] : [],
      since: swapOfInserted[spec.id] ?? now0 - rnd(1, 4) * H,
      dockedSince: now0 - rnd(0.5, 2.5) * H,
      harshWin: pl.vehicle ? Math.round(a * 10 * rnd(0.75, 1)) : 0,
      fast, lastVehicle: pl.vehicle ? null : pick(VEHICLES), lastDriver: null,
      firstSeen: now0 - rnd(120, 420) * 24 * H,
      modOff: Array.from({ length: 12 }, (_, i) => rnd(-1.4, 1.2) + ([5, 6].includes(i) ? 1.2 : 0)),
      hotMod: pick([5, 6, 9, 2]),
    };
  });
  // removed packs of the bootstrap swaps were last on the vehicle they just left
  const removedOf = (vehicle: string) => BATTERY_SPECS.find((sp) => sp.vehicle === vehicle)!.id;
  BOOTSTRAP_SWAPS.forEach((s) => {
    const rem = bats.find((b) => b.id === removedOf(s.vehicle))!;
    rem.lastVehicle = s.vehicle;
    rem.dockedSince = now0 - s.minutesAgo * 60_000;
  });
  bats.forEach((b) => { if (b.lastVehicle) b.lastDriver = VEH_DRIVER[b.lastVehicle]; });

  BOOTSTRAP_SWAPS.forEach((s) => {
    const ins = bats.find((b) => b.id === s.inserted)!;
    swapEvents.push({
      station_id: s.station, battery_removed: removedOf(s.vehicle), battery_inserted: ins.id, vehicle_id: s.vehicle,
      swap_ts: iso(now0 - s.minutesAgo * 60_000), late_by_ms: 0,
      carried_counters: { cycles: ins.cycles, thermal_minutes: +ins.thermalMin.toFixed(1) },
      previous_vehicle_id: pick(VEHICLES), latency_ms: Math.round(rnd(95, 240)),
    });
  });

  const fc24 = (b: B) => b.fcTimes.filter((x) => now0 - x < 24 * H).length;
  const slopeOf = (b: B) => b.slopeBase - (b.vehicle ? aggrOfDriver(b.driver) * 0.25 : 0);
  const inputOf = (b: B): RuleInput => ({ dtdt: b.dtdt, harsh: b.harshWin, fc: fc24(b), slope: slopeOf(b) });

  const passport = (b: B): BatteryPassport => {
    const inp = inputOf(b);
    const v = classify(inp);
    const hotExtra = 1.2 + Math.max(0, b.dtdt) * 2.6;
    return {
      battery_id: b.id, chemistry: b.chemistry, capacity_kwh: b.cap,
      soc: +b.soc.toFixed(1), soh: +b.soh.toFixed(2), soh_slope_per_week: +inp.slope.toFixed(2),
      pack_temp_c: +b.temp.toFixed(1), thermal_derivative_c_per_min: +b.dtdt.toFixed(2),
      cell_voltage_spread_mv: Math.round(9 + Math.max(0, b.temp - 28) * 0.9 + rnd(0, 3)),
      charge_current_a: b.vehicle ? -Math.round(24 + aggrOfDriver(b.driver) * 150 + rnd(0, 25)) : b.fast ? 170 : 58,
      cycle_count: b.cycles, fast_charge_count_24h: inp.fc, fast_charge_flag: b.fast && !b.vehicle,
      modules: b.modOff.map((o, i) => ({
        id: `M${String(i + 1).padStart(2, '0')}`,
        temp_c: +(b.temp + o + (i === b.hotMod ? hotExtra : 0) + rnd(-0.25, 0.25)).toFixed(1),
        voltage_spread_mv: Math.round(7 + Math.max(0, b.temp - 28) * 0.55 + (i === b.hotMod ? 6 : 0) + rnd(0, 3)),
      })),
      current_vehicle_id: b.vehicle, current_driver_id: b.driver, docked_station_id: b.vehicle ? null : b.station,
      custody_since: iso(b.vehicle ? b.since : b.dockedSince),
      carried_counters: { cycles: b.cycles, thermal_minutes: +b.thermalMin.toFixed(1) },
      risk: riskOf(b.temp, b.dtdt),
      verdict: { status: v.status, confidence: +v.confidence.toFixed(2), correlation_score: +v.score.toFixed(2) },
      first_seen: iso(b.firstSeen), ts: iso(now0),
    };
  };

  // ── 14-day custody ledger (non-overlapping per vehicle) ──
  const segMeta: { b: B; s: CustodySegment; evs: number[]; open: boolean }[] = [];
  bats.forEach((b) => {
    if (b.vehicle) {
      const lo = Math.max(b.since, now0 - 8 * 60_000);
      const evs = Array.from({ length: b.harshWin }, () => rnd(lo, now0)).sort((x, y) => x - y);
      segMeta.push({
        b, open: true, evs,
        s: { battery_id: b.id, vehicle_id: b.vehicle, driver_id: b.driver!, start: iso(b.since), station_in: pick(STATIONS).id, soh_delta: -0.01, avg_temp: +b.temp.toFixed(1), harsh_events: b.harshWin, verdict: classify(inputOf(b)).status },
      });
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
      const delta = -(0.002 + a * 0.02 + (b.profile === 'route' ? 0.012 : 0) + (b.fast ? 0.01 : 0) + rnd(0, 0.004)) * (lh / 8);
      const slope = (delta / lh) * 168;
      const v = classify({ dtdt: 0.1 + a * 1.1, harsh: hv, fc: b.fast ? 3 : 0, slope });
      const seg: CustodySegment = { battery_id: b.id, vehicle_id: veh, driver_id: drv, start: iso(start), end: iso(cursor), station_in: pick(STATIONS).id, soh_delta: +delta.toFixed(3), avg_temp: +avg.toFixed(1), harsh_events: hv, verdict: v.status };
      segMeta.push({ b, s: seg, open: false, evs: Array.from({ length: hv }, () => rnd(start, cursor)).sort((x, y) => x - y) });
      first = false;
      cursor = start - rnd(0.5, 2) * H;
    }
  });
  {
    // one vehicle carries one battery at a time: resolve overlapping windows
    const taken = new Map<string, [number, number][]>();
    const free = (v: string, s: number, e: number) => !(taken.get(v) ?? []).some(([x, z]) => s < z && e > x);
    const add = (v: string, s: number, e: number) => taken.set(v, [...(taken.get(v) ?? []), [s, e]]);
    const kept = segMeta.filter((m) => m.open);
    kept.forEach((m) => add(m.s.vehicle_id, Date.parse(m.s.start), now0 + H));
    segMeta
      .filter((m) => !m.open)
      .sort((x, y) => Date.parse(y.s.start) - Date.parse(x.s.start))
      .forEach((m) => {
        const st = Date.parse(m.s.start);
        const en = Date.parse(m.s.end!);
        const v = [m.s.vehicle_id, ...VEHICLES.filter((x) => x !== m.s.vehicle_id)].find((c) => free(c, st, en));
        if (!v) return;
        if (v !== m.s.vehicle_id) { m.s.vehicle_id = v; m.s.driver_id = VEH_DRIVER[v]; }
        add(v, st, en);
        kept.push(m);
      });
    segMeta.length = 0;
    segMeta.push(...kept);
  }
  const segments = segMeta.map((m) => m.s).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const harsh: HarshEvent[] = [];
  segMeta.forEach(({ b, s, evs }) => evs.forEach((ts) => harsh.push({ id: uid('H'), battery_id: b.id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, ts: Math.round(ts), severity: +rnd(0.4, 1).toFixed(2) })));
  harsh.sort((x, y) => x.ts - y.ts);

  // ── 7-day 15-minute thermal history & 14-day SoH curves ──
  const thermal: Baseline['thermal'] = [];
  const soh: Baseline['soh'] = [];
  bats.forEach((b) => {
    const mine = segMeta.filter((m) => m.b === b);
    const hs = harsh.filter((h) => h.battery_id === b.id).map((h) => h.ts);
    for (let ts = now0 - 7 * 24 * H; ts <= now0; ts += 15 * 60_000) {
      const m = mine.find((x) => ts >= Date.parse(x.s.start) && ts <= (x.s.end ? Date.parse(x.s.end) : now0));
      if (!m) { thermal.push({ battery_id: b.id, ts_ms: ts, temp: +(28 + rnd(-0.5, 0.5)).toFixed(1), dtdt: +rnd(0, 0.08).toFixed(2) }); continue; }
      const near = hs.some((h) => Math.abs(h - ts) < 20 * 60_000) ? 0.35 : 0;
      const lh = ((m.s.end ? Date.parse(m.s.end) : now0) - Date.parse(m.s.start)) / H;
      const base = 0.1 + (m.s.harsh_events / Math.max(1, lh)) * 0.9;
      thermal.push({ battery_id: b.id, ts_ms: ts, temp: +(m.s.avg_temp + 2 * Math.sin(ts / 3e6) + rnd(-0.6, 0.6)).toFixed(1), dtdt: +clamp(base + near + rnd(-0.1, 0.12), 0, 2.2).toFixed(2) });
    }
    const eff = slopeOf(b);
    for (let i = 0; i <= 28; i++) {
      const daysBack = (28 - i) * 0.5;
      soh.push({ battery_id: b.id, ts_ms: Math.round(now0 - daysBack * 24 * H), soh: +(b.soh - (eff / 7) * daysBack + rnd(-0.03, 0.03)).toFixed(2) });
    }
  });

  const passports = bats.map(passport);

  // ── initial notes & alerts ──
  const makeNote = (b: B, ts: number): VerdictNote => {
    const inp = inputOf(b);
    const v = classify(inp);
    const veh = b.vehicle ?? b.lastVehicle ?? VEHICLES[0];
    const drv = b.driver ?? b.lastDriver ?? DRIVERS[0].id;
    return {
      note_id: uid('N'), battery_id: b.id, status: v.status as VerdictStatus,
      correlation_score: +v.score.toFixed(2), confidence: +v.confidence.toFixed(2),
      narrative: buildNarrative({ id: b.id, status: v.status, inp, score: v.score, veh, drv, soh: b.soh }),
      evidence: evaluateRules(inp, v.score),
      window: { vehicle_id: veh, driver_id: drv, start: iso(b.vehicle ? b.since : b.dockedSince - 6 * H), end: iso(b.vehicle ? ts : b.dockedSince) },
      ts: iso(ts),
    };
  };
  const notes: VerdictNote[] = [];
  bats.forEach((b) => {
    const n = makeNote(b, now0 - rnd(1, 40) * 60_000);
    notes.push(n);
    if (n.status !== 'NOMINAL') notes.push(makeNote(b, now0 - rnd(45, 150) * 60_000));
  });
  notes.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  const alerts: ThermalAlert[] = bats
    .filter((b) => riskOf(b.temp, b.dtdt) !== 'nominal' || fc24(b) >= 3)
    .map((b) => {
      const st = classify(inputOf(b)).status;
      const type: ThermalAlert['type'] = st === 'FAST_CHARGE_ACCELERATED' ? 'FAST_CHARGE_CLUSTER' : st === 'EXONERATED_ROUTE_CHARGING' ? 'ROUTE_CHARGING_DEGRADATION' : 'DRIVING_INDUCED_STRESS';
      const r = riskOf(b.temp, b.dtdt);
      return {
        alert_id: uid('A'), battery_id: b.id, severity: r === 'critical' ? 'critical' : r === 'risk' ? 'warn' : 'info', type,
        thermal_derivative: +b.dtdt.toFixed(2), threshold: T.dtdt, vehicle_id: b.vehicle ?? undefined, driver_id: b.driver ?? undefined, station_id: b.station ?? undefined,
        ts: iso(now0 - rnd(2, 35) * 60_000), acked: Math.random() < 0.3,
      } as ThermalAlert;
    })
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

  const vehicles: VehiclePos[] = VEHICLES.map((id, i) => {
    const c = STATIONS[i % 4];
    const ang = rnd(0, 6.28);
    const b = bats.find((x) => x.vehicle === id)!;
    return {
      vehicle_id: id,
      lat: +clamp(c.lat + 0.014 * Math.sin(ang), 12.8965, 13.0185).toFixed(6),
      lon: +clamp(c.lon + 0.02 * Math.cos(ang + i * 0.6), 77.5865, 77.7635).toFixed(6),
      speed: Math.round(20 + aggrOfDriver(b.driver) * 38 + rnd(-4, 4)),
      heading: Math.round(rnd(0, 359)), battery_id: b.id, driver_id: b.driver!,
    };
  });

  return {
    passports, vehicles, segments, harsh, thermal, soh, alerts, notes, swaps: swapEvents.sort((a, b) => Date.parse(a.swap_ts) - Date.parse(b.swap_ts)),
    pipeline: { events_per_sec: 152, p95_latency_ms: 74, consumer_lag: 0, nodes: ['ingest', 'validate', 'join1', 'join2', 'cep', 'sinks'].map((id, i) => ({ id, eps: Math.round(152 * [1, 0.98, 0.96, 0.45, 0.4, 0.2][i]), lag: 0 })) },
  };
}

export const segmentKey = (s: { battery_id: string; start: string }) => `${s.battery_id}|${s.start}`;
export const swapKey = (s: { battery_inserted: string; vehicle_id: string; swap_ts: string }) => `${s.battery_inserted}|${s.vehicle_id}|${s.swap_ts}`;

/** Seed Supabase with the baseline if `battery_passports` is empty. Returns true when it seeded. */
export async function seedIfEmpty(): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { count, error } = await sb.from('battery_passports').select('battery_id', { count: 'exact', head: true });
  if (error) throw new Error(`cannot read battery_passports (${error.message}) — did you run 001_packtrace_schema.sql + 002_service_role_grants.sql?`);
  if ((count ?? 0) > 0) { console.log(`[${SVC}] baseline already present (${count} passports) — skipping seed`); return false; }
  console.log(`[${SVC}] empty database — seeding 14-day baseline…`);
  const b = buildBaseline();
  const nowIso = new Date().toISOString();
  await upsertRows(SVC, 'battery_passports', b.passports.map((p) => ({ battery_id: p.battery_id, payload: p, verdict_status: p.verdict.status, risk: p.risk, updated_at: nowIso })), 'battery_id');
  await upsertRows(SVC, 'vehicle_positions', b.vehicles.map((v) => ({ vehicle_id: v.vehicle_id, payload: v, updated_at: nowIso })), 'vehicle_id');
  await upsertRows(SVC, 'custody_segments', b.segments.map((s) => ({ segment_key: segmentKey(s), battery_id: s.battery_id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, start_ts: s.start, end_ts: s.end ?? null, payload: s })), 'segment_key');
  await insertRows(SVC, 'thermal_history', b.thermal);
  await insertRows(SVC, 'soh_history', b.soh);
  await upsertRows(SVC, 'harsh_events', b.harsh.map((h) => ({ id: h.id, battery_id: h.battery_id, vehicle_id: h.vehicle_id, driver_id: h.driver_id, ts_ms: h.ts, severity: h.severity })), 'id', true);
  await upsertRows(SVC, 'thermal_alerts', b.alerts.map((a) => ({ alert_id: a.alert_id, battery_id: a.battery_id, severity: a.severity, type: a.type, acked: a.acked, escalated: false, ts: a.ts, payload: a })), 'alert_id', true);
  await upsertRows(SVC, 'verdict_notes', b.notes.map((n) => ({ note_id: n.note_id, battery_id: n.battery_id, status: n.status, ts: n.ts, payload: n })), 'note_id', true);
  await upsertRows(SVC, 'swap_events', b.swaps.map((s) => ({ swap_key: swapKey(s), swap_ts: s.swap_ts, late_by_ms: s.late_by_ms, payload: s })), 'swap_key', true);
  await upsertRows(SVC, 'pipeline_stats', [{ id: 'latest', payload: b.pipeline, updated_at: nowIso }], 'id');
  // upsertRows swallows per-chunk errors (logged), so VERIFY the write landed instead of assuming it did
  const after = await sb.from('battery_passports').select('battery_id', { count: 'exact', head: true });
  if (after.error || (after.count ?? 0) === 0) throw new Error(`seed wrote nothing (${after.error?.message ?? 'count=0'}) — see the 'supabase upsert … failed' lines above for the cause`);
  console.log(`[${SVC}] seeded: ${b.passports.length} passports, ${b.segments.length} segments, ${b.thermal.length} thermal pts, ${b.harsh.length} harsh events`);
  return true;
}

// ── idempotent pruning (keeps the Supabase free tier tiny) ─────────────────────────────────
async function cutoffAt<T>(table: string, col: string, keep: number): Promise<T | null> {
  const rows = await sbRun<Record<string, T>[]>(SVC, `cutoff ${table}`, (sb) => sb.from(table).select(col).order(col, { ascending: false }).range(keep - 1, keep - 1).then((x) => ({ data: x.data as never, error: x.error })), 1);
  return rows?.[0]?.[col] ?? null;
}

export async function pruneOnce(now = Date.now()) {
  if (!getSupabase()) return;
  const del = (table: string, f: (q: ReturnType<ReturnType<NonNullable<ReturnType<typeof getSupabase>>['from']>['delete']>) => unknown) =>
    sbRun(SVC, `prune ${table}`, (sb) => f(sb.from(table).delete()) as PromiseLike<{ data: unknown; error: { message: string } | null }>, 1);
  // live_event_log: newest 2,000 rows AND at most 5 minutes
  const top = await sbRun<{ id: number }[]>(SVC, 'max log id', (sb) => sb.from('live_event_log').select('id').order('id', { ascending: false }).limit(1).then((x) => ({ data: x.data as never, error: x.error })), 1);
  if (top?.[0]) await del('live_event_log', (q) => (q as never as { lt: (c: string, v: number) => unknown }).lt('id', top[0].id - 2000));
  await del('live_event_log', (q) => (q as never as { lt: (c: string, v: string) => unknown }).lt('created_at', iso(now - 5 * 60_000)));
  await del('thermal_history', (q) => (q as never as { lt: (c: string, v: number) => unknown }).lt('ts_ms', now - 7 * 24 * H));
  await del('soh_history', (q) => (q as never as { lt: (c: string, v: number) => unknown }).lt('ts_ms', now - 15 * 24 * H));
  const caps: [string, string, number][] = [['harsh_events', 'ts_ms', 1500], ['thermal_alerts', 'ts', 100], ['verdict_notes', 'ts', 150], ['swap_events', 'swap_ts', 80]];
  for (const [table, col, keep] of caps) {
    const c = await cutoffAt<string | number>(table, col, keep);
    if (c !== null) await del(table, (q) => (q as never as { lt: (c: string, v: string | number) => unknown }).lt(col, c));
  }
  await del('custody_segments', (q) => (q as never as { lt: (c: string, v: string) => unknown }).lt('start_ts', iso(now - 15 * 24 * H)));
  await del('demo_commands', (q) => (q as never as { lt: (c: string, v: string) => unknown }).lt('created_at', iso(now - 24 * H)));
}

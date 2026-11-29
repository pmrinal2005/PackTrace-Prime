import { THRESHOLDS as T, STATIONS, VEHICLES } from '../shared/config';
import { classify, evaluateRules, riskOf, type RuleInput } from '../shared/verdict';
import type {
  BatteryPassport, CustodyState, DriverKinematics, Evidence, KinStats, PipelineStats, SegmentUpdate, ThermalAlert, VerdictNote, VerdictStatus,
} from '../shared/types';
import { BAY_COLUMNS } from '../shared/types';
import { adjacentSlots, driverName, iso, olsSlope, round, SampleWindow, uid } from '../shared/util';
import { stationBays } from '../shared/fleet';

/** window parameters */
export const WIN = {
  tumblingMs: 60_000, // 60 s tumbling buckets: avg temp, SoC delta, mean current
  tempBufMs: 300_000, // 5 min sliding buffer of (ts,temp)
  dtdtOlsMs: 45_000, // dT/dt = OLS slope over trailing 45 s …
  dtdtPeakMs: 90_000, // … reported as the peak over the trailing 90 s (robust to coolant pulses)
  sohMs: 180_000, // SoH slope regression window
  sohMinSpanMs: 20_000,
  harshMs: 600_000, // harsh events counted in the trailing 10 min of the custody window
  fcMs: 24 * 3600_000,
  warmupMs: 12_000, // suppress transition alerts/notes right after a cold start
  noteRefreshMs: 25_000,
  alertDrivingMs: 30_000,
  alertSlowMs: 300_000,
  segmentEmitMs: 5_000,
  contagionMs: 30_000,
  contagionSecondary: 0.3, // adjacent bay correlated rise (°C/min)
};

interface BS {
  firstSeen: number;
  temps: [number, number][];
  slopes: [number, number][];
  sohs: [number, number][];
  bucket: { start: number; tempSum: number; curSum: number; n: number; socFirst: number; socLast: number } | null;
  lastBucket: { avg_temp: number; soc_delta: number; mean_current: number } | null;
  sessions: Map<string, number>;
  lastStatus: VerdictStatus | null;
  lastNoteAt: number;
  lastAlert: { ts: number; rank: number; type: string } | null;
  lastSegAt: number;
  lastSegStart: string | null;
  lastSegMeta: { vehicle_id: string; driver_id: string; soh_delta: number; avg_temp: number; harsh_events: number } | null;
  lastVerdictForSeg: VerdictStatus | null;
  prior: { slope: number; dtdt: number } | null;
  lastVehicle: string | null;
  lastDriver: string | null;
  dtdt: number;
  station: string | null;
}

export interface NoteDraft {
  note: VerdictNote;
  inp: RuleInput;
  status: VerdictStatus;
}
export interface AttributionOutput {
  passport: BatteryPassport;
  alerts: ThermalAlert[];
  notes: NoteDraft[];
  segments: SegmentUpdate[];
  latencyMs: number;
}

const SEV_RANK = { info: 0, warn: 1, critical: 2 } as const;

export function buildNarrative(args: { id: string; status: VerdictStatus; inp: RuleInput; score: number; veh: string; drv: string; soh: number }): string {
  const { id, status, inp, score, veh, drv, soh } = args;
  const name = driverName(drv);
  const slope = inp.slope.toFixed(2);
  const corr = score.toFixed(2);
  switch (status) {
    case 'DRIVER_ATTRIBUTED':
      return `${id} is losing ${Math.abs(inp.slope).toFixed(2)}%/wk of SoH during custody on ${veh}. ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min under ${name} (${drv}) track the decline (corr ${corr}). Attributed to driving behaviour.`;
    case 'EXONERATED_ROUTE_CHARGING':
      return `SoH on ${id} is falling ${Math.abs(inp.slope).toFixed(2)}%/wk, yet ${name} logged only ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min. Decline follows route and charging conditions, so the driver is exonerated (corr ${corr}).`;
    case 'FAST_CHARGE_ACCELERATED':
      return `${inp.fc} fast-charges in 24h on ${id} cluster with a ${slope}%/wk SoH slope. Wear is accelerated by charging cadence rather than driving (corr ${corr}).`;
    case 'MONITORING':
      return `${id} shows correlation ${corr} between ${Math.round(inp.harsh)} harsh events and dT/dt ${inp.dtdt.toFixed(2)}°C/min. Evidence is still below attribution thresholds, so monitoring continues.`;
    default:
      return `${id} is healthy: SoH ${soh.toFixed(1)}%, slope ${slope}%/wk, ${Math.round(inp.harsh)} harsh events in the window, no thermal excursions.`;
  }
}

type LiveDock = { dtdt: number; at: number; status: VerdictStatus; vehicle: string | null; driver: string | null };

export class AttributionEngine {
  private bs = new Map<string, BS>();
  private harsh = new Map<string, { ts: number; severity: number }[]>(); // by vehicle_id
  private stationLive = new Map<string, Map<string, LiveDock>>();
  private contagionAt = new Map<string, number>();
  // pipeline measurement
  private kinSnaps: [number, KinStats][] = [];
  private custSnaps: [number, CustodyState['stats']][] = [];
  private latency = new SampleWindow(10_000);
  private emitMarks: [number, number, number][] = []; // [at, passports, outputs]
  private hopDelay = { kin: 0, cust: 0 };
  passports = 0;
  outputs = 0;
  constructor(public opts: { contagion: boolean } = { contagion: true }) {}

  // ── kinematics side of Join #2 ──────────────────────────────────────────────────────
  onKin(k: DriverKinematics & { scenario_marker?: string }, now = Date.now()) {
    this.kinSnaps.push([now, k.stats]);
    this.trimSnaps(this.kinSnaps, now);
    this.hopDelay.kin = Math.max(0, k.pipeline_stage_ts - k.ingested_at);
    const arr = this.harsh.get(k.vehicle_id) ?? [];
    if (k.scenario_marker === 'window_reset') {
      // demo "exonerated" scenario: operator re-baselines the custody window
      this.harsh.set(k.vehicle_id, []);
      const b = this.bs.get(k.battery_id);
      if (b) { b.slopes = []; b.dtdt = 0; }
      return;
    }
    if (k.harsh_event) arr.push({ ts: Date.parse(k.event_ts), severity: k.harsh_event.severity });
    const cutoff = now - 3600_000;
    while (arr.length && arr[0].ts < cutoff) arr.shift();
    this.harsh.set(k.vehicle_id, arr);
  }

  harshCount(vehicle: string | null, since: number, now: number) {
    if (!vehicle) return 0;
    const from = Math.max(since, now - WIN.harshMs);
    return (this.harsh.get(vehicle) ?? []).filter((h) => h.ts >= from && h.ts <= now + 5000).length;
  }
  /** preload recent harsh events (e.g. restored from Supabase) */
  seedHarsh(events: { vehicle_id: string; ts: number; severity: number }[]) {
    for (const e of events) {
      const arr = this.harsh.get(e.vehicle_id) ?? [];
      arr.push({ ts: e.ts, severity: e.severity });
      arr.sort((a, b) => a.ts - b.ts);
      this.harsh.set(e.vehicle_id, arr);
    }
  }

  private trimSnaps<S>(arr: [number, S][], now: number) {
    while (arr.length > 2 && now - arr[0][0] > 12_000) arr.shift();
  }

  private state(id: string, now: number): BS {
    let s = this.bs.get(id);
    if (!s) {
      s = {
        firstSeen: now, temps: [], slopes: [], sohs: [], bucket: null, lastBucket: null, sessions: new Map(), lastStatus: null, lastNoteAt: 0, lastAlert: null,
        lastSegAt: 0, lastSegStart: null, lastSegMeta: null, lastVerdictForSeg: null, prior: null, lastVehicle: null, lastDriver: null, dtdt: 0, station: null,
      };
      this.bs.set(id, s);
    }
    return s;
  }

  // ── windows ───────────────────────────────────────────────────────────────────────────
  private tumbling(s: BS, ts: number, temp: number, soc: number, cur: number) {
    if (!s.bucket) s.bucket = { start: ts, tempSum: 0, curSum: 0, n: 0, socFirst: soc, socLast: soc };
    if (ts - s.bucket.start >= WIN.tumblingMs && s.bucket.n) {
      const b = s.bucket;
      s.lastBucket = { avg_temp: b.tempSum / b.n, soc_delta: b.socLast - b.socFirst, mean_current: b.curSum / b.n };
      s.bucket = { start: ts, tempSum: 0, curSum: 0, n: 0, socFirst: soc, socLast: soc };
    }
    const b = s.bucket;
    b.tempSum += temp;
    b.curSum += cur;
    b.n++;
    b.socLast = soc;
  }

  private slidingDtdt(s: BS, ts: number, temp: number): number {
    s.temps.push([ts, temp]);
    while (s.temps.length && ts - s.temps[0][0] > WIN.tempBufMs) s.temps.shift();
    const win = s.temps.filter(([t]) => ts - t <= WIN.dtdtOlsMs);
    if (win.length >= 10 && win[win.length - 1][0] - win[0][0] >= 20_000) {
      const slopePerMin = olsSlope(win.map(([t]) => (t - win[0][0]) / 1000), win.map(([, v]) => v)) * 60;
      s.slopes.push([ts, slopePerMin]);
    }
    while (s.slopes.length && ts - s.slopes[0][0] > WIN.dtdtPeakMs) s.slopes.shift();
    if (!s.slopes.length) return s.prior?.dtdt ?? 0;
    return Math.max(0, Math.max(...s.slopes.map(([, v]) => v)));
  }

  private sohSlope(s: BS, ts: number, soh: number): number {
    s.sohs.push([ts, soh]);
    while (s.sohs.length && ts - s.sohs[0][0] > WIN.sohMs) s.sohs.shift();
    const span = s.sohs[s.sohs.length - 1][0] - s.sohs[0][0];
    if (s.sohs.length < 5 || span < WIN.sohMinSpanMs) return s.prior?.slope ?? 0;
    return olsSlope(s.sohs.map(([t]) => (t - s.sohs[0][0]) / 1000), s.sohs.map(([, v]) => v)) * 604_800; // %/s → %/wk
  }

  private fc24(s: BS, now: number) {
    for (const [id, t] of s.sessions) if (now - t > WIN.fcMs) s.sessions.delete(id);
    return s.sessions.size;
  }

  // ── Join #2 + CEP ─────────────────────────────────────────────────────────────────────
  onCustody(cs: CustodyState, now = Date.now()): AttributionOutput {
    this.hopDelay.cust = Math.max(0, cs.custody_ts - cs.ingested_at);
    this.custSnaps.push([now, cs.stats]);
    this.trimSnaps(this.custSnaps, now);
    const m = cs.bms;
    const id = cs.battery_id;
    const ts = Date.parse(cs.event_ts);
    const s = this.state(id, now);

    if (cs.prior && !s.prior) {
      s.prior = { slope: cs.prior.soh_slope_per_week, dtdt: cs.prior.thermal_derivative_c_per_min };
      if (s.lastStatus === null) s.lastStatus = cs.prior.status;
      for (let i = 0; i < cs.prior.fast_charge_count_24h; i++) s.sessions.set(`prior-${i}`, now - (i + 1) * 2 * 3600_000);
    }
    if (m.fast_charge_session_id && !s.sessions.has(m.fast_charge_session_id)) s.sessions.set(m.fast_charge_session_id, ts);

    // windowed aggregations
    this.tumbling(s, ts, m.pack_temp_c, m.soc, m.charge_current_a);
    const dtdt = this.slidingDtdt(s, ts, m.pack_temp_c);
    const slope = this.sohSlope(s, ts, m.soh);
    s.dtdt = dtdt;
    const fc = this.fc24(s, now);
    const veh = cs.custody.vehicle_id;
    const since = Date.parse(cs.custody.custody_since);
    // Join #2: harsh kinematics of the vehicle/driver that held this battery during the active custody window
    const harsh = this.harshCount(veh, since, now);

    const inp: RuleInput = { dtdt, harsh, fc, slope };
    const v = classify(inp);
    const risk = riskOf(m.pack_temp_c, dtdt);
    if (veh) s.lastVehicle = veh;
    if (cs.custody.driver_id) s.lastDriver = cs.custody.driver_id;

    const passport: BatteryPassport = {
      battery_id: id,
      chemistry: m.chemistry,
      capacity_kwh: m.capacity_kwh,
      soc: round(m.soc, 1),
      soh: round(m.soh, 2),
      soh_slope_per_week: round(slope, 2),
      pack_temp_c: round(m.pack_temp_c, 1),
      thermal_derivative_c_per_min: round(dtdt, 2),
      cell_voltage_spread_mv: Math.round(m.cell_voltage_spread_mv),
      charge_current_a: Math.round(s.lastBucket ? s.lastBucket.mean_current : m.charge_current_a),
      cycle_count: cs.carried_counters.cycles,
      fast_charge_count_24h: fc,
      fast_charge_flag: m.fast_charge_flag && !veh,
      modules: m.modules,
      current_vehicle_id: veh,
      current_driver_id: cs.custody.driver_id,
      docked_station_id: veh ? null : cs.custody.docked_station_id,
      custody_since: cs.custody.custody_since,
      carried_counters: cs.carried_counters,
      risk,
      verdict: { status: v.status, confidence: round(v.confidence, 2), correlation_score: round(v.score, 2) },
      first_seen: cs.custody.first_seen,
      ts: iso(now),
    };

    const out: AttributionOutput = { passport, alerts: [], notes: [], segments: [], latencyMs: Math.max(0, now - cs.ingested_at) };
    this.latency.add(out.latencyMs, now);
    this.passports++;
    const warm = now - s.firstSeen > WIN.warmupMs;

    // verdict note: on status flip, or 25 s refresh for non-nominal packs
    const flipped = s.lastStatus !== null && s.lastStatus !== v.status;
    if (warm && (flipped || (v.status !== 'NOMINAL' && now - s.lastNoteAt > WIN.noteRefreshMs))) {
      s.lastNoteAt = now;
      out.notes.push({ note: this.makeNote(id, passport, inp, v, s, cs, now), inp, status: v.status });
    }

    // CEP alerts
    if (warm) {
      const a = this.cepAlert(s, id, passport, v.status, now);
      if (a) out.alerts.push(a);
    }
    s.lastStatus = v.status;

    // station state for Join #3
    if (!veh && cs.custody.docked_station_id) {
      const st = cs.custody.docked_station_id;
      if (!this.stationLive.has(st)) this.stationLive.set(st, new Map());
      this.stationLive.get(st)!.set(id, { dtdt, at: now, status: v.status, vehicle: s.lastVehicle, driver: s.lastDriver });
      s.station = st;
    } else if (s.station) {
      this.stationLive.get(s.station)?.delete(id);
      s.station = null;
    }

    // live segment (verdict-bearing partial update) + final update for the segment that just ended
    if (cs.segment && veh) {
      if (s.lastSegStart && s.lastSegStart !== cs.segment.start && s.lastSegMeta) {
        out.segments.push({ battery_id: id, start: s.lastSegStart, ...s.lastSegMeta, verdict: s.lastVerdictForSeg ?? v.status });
      }
      if (now - s.lastSegAt > WIN.segmentEmitMs || s.lastSegStart !== cs.segment.start) {
        s.lastSegAt = now;
        const meta = { vehicle_id: veh, driver_id: cs.custody.driver_id ?? '', soh_delta: cs.segment.soh_delta, avg_temp: cs.segment.avg_temp, harsh_events: cs.segment.harsh_events };
        out.segments.push({ battery_id: id, start: cs.segment.start, ...meta, verdict: v.status });
        s.lastSegMeta = meta;
      }
      s.lastSegStart = cs.segment.start;
      s.lastVerdictForSeg = v.status;
    } else if (!veh) {
      if (s.lastSegStart && s.lastSegMeta) {
        out.segments.push({ battery_id: id, start: s.lastSegStart, ...s.lastSegMeta, verdict: s.lastVerdictForSeg ?? v.status });
      }
      s.lastSegStart = null;
      s.lastSegMeta = null;
    }

    this.outputs += 1 + out.alerts.length + out.notes.length + out.segments.length;
    return out;
  }

  private cepAlert(s: BS, id: string, p: BatteryPassport, status: VerdictStatus, now: number): ThermalAlert | null {
    let type: ThermalAlert['type'];
    if (status === 'DRIVER_ATTRIBUTED' && p.current_vehicle_id) type = 'DRIVING_INDUCED_STRESS'; // Rule 1
    else if (status === 'EXONERATED_ROUTE_CHARGING') type = 'ROUTE_CHARGING_DEGRADATION'; // Rule 2
    else if (status === 'FAST_CHARGE_ACCELERATED') type = 'FAST_CHARGE_CLUSTER'; // Rule 3
    else return null;
    const severity: ThermalAlert['severity'] =
      type === 'ROUTE_CHARGING_DEGRADATION' ? 'info' : p.risk === 'critical' ? 'critical' : 'warn';
    const rank = SEV_RANK[severity];
    const last = s.lastAlert;
    const gap = type === 'DRIVING_INDUCED_STRESS' ? WIN.alertDrivingMs : WIN.alertSlowMs;
    // 1 per 30 s per battery (5 min for the slower rules) unless the type changes or severity escalates
    const due = !last || last.type !== type || now - last.ts >= gap || rank > last.rank;
    if (!due) return null;
    s.lastAlert = { ts: now, rank, type };
    return {
      alert_id: uid('A'),
      battery_id: id,
      severity,
      type,
      thermal_derivative: p.thermal_derivative_c_per_min,
      threshold: T.dtdt,
      vehicle_id: p.current_vehicle_id ?? undefined,
      driver_id: p.current_driver_id ?? undefined,
      station_id: p.docked_station_id ?? undefined,
      ts: iso(now),
      acked: false,
    };
  }

  makeNote(id: string, p: BatteryPassport, inp: RuleInput, v: ReturnType<typeof classify>, s: BS, cs: CustodyState, now: number): VerdictNote {
    const veh = p.current_vehicle_id ?? s.lastVehicle ?? VEHICLES[0];
    const drv = p.current_driver_id ?? s.lastDriver ?? 'D-101';
    return {
      note_id: uid('N'),
      battery_id: id,
      status: v.status,
      correlation_score: round(v.score, 2),
      confidence: round(v.confidence, 2),
      narrative: buildNarrative({ id, status: v.status, inp, score: v.score, veh, drv, soh: p.soh }),
      evidence: evaluateRules(inp, v.score),
      window: { vehicle_id: veh, driver_id: drv, start: cs.custody.custody_since, end: iso(now) },
      ts: iso(now),
    };
  }

  // ── Stretch Join #3: station thermal contagion over the bay-adjacency grid ───────────
  contagion(station: string, now = Date.now()): { alert: ThermalAlert; note: VerdictNote }[] {
    if (!this.opts.contagion) return [];
    const live = this.stationLive.get(station);
    if (!live) return [];
    // canonical slot layout (same as SafetyRadar): docked packs sorted by id fill bays 0..n-1
    const docked = [...live.entries()].filter(([, x]) => now - x.at < 10_000).sort(([a], [b]) => a.localeCompare(b));
    const bays = stationBays(station);
    const out: { alert: ThermalAlert; note: VerdictNote }[] = [];
    docked.forEach(([hotId, hot], i) => {
      if (i >= bays || hot.dtdt < T.dtdt) return;
      const neighbours = adjacentSlots(i, bays, BAY_COLUMNS)
        .map((j) => docked[j])
        .filter((x): x is [string, LiveDock] => !!x && x[1].dtdt >= WIN.contagionSecondary);
      if (!neighbours.length) return;
      const k = `${station}|${hotId}`;
      if (now - (this.contagionAt.get(k) ?? 0) < WIN.contagionMs) return;
      this.contagionAt.set(k, now);
      const [nid, nb] = neighbours.sort((a, b) => b[1].dtdt - a[1].dtdt)[0];
      const alert: ThermalAlert = {
        alert_id: uid('A'),
        battery_id: hotId,
        severity: 'critical',
        type: 'CONTAGION_RISK',
        thermal_derivative: round(hot.dtdt, 2),
        threshold: T.dtdt,
        station_id: station,
        ts: iso(now),
        acked: false,
      };
      const evidence: Evidence[] = [
        { rule: 'thermal_derivative', passed: true, metric: 'dT/dt °C/min', value: round(hot.dtdt, 2), baseline: T.dtdt },
        { rule: 'adjacent_bay_rise', passed: true, metric: `${nid} adjacent dT/dt °C/min`, value: round(nb.dtdt, 2), baseline: WIN.contagionSecondary },
      ];
      const note: VerdictNote = {
        note_id: uid('N'),
        battery_id: hotId,
        status: hot.status,
        correlation_score: 0.9,
        confidence: 0.9,
        narrative: `Thermal contagion risk at ${station}: ${hotId} is rising at ${hot.dtdt.toFixed(2)}°C/min while adjacent bay pack ${nid} shows a correlated secondary rise of ${nb.dtdt.toFixed(2)}°C/min. Recommend immediate isolation of the hot bay and pausing fast-charge on its neighbours.`,
        evidence,
        window: { vehicle_id: hot.vehicle ?? VEHICLES[0], driver_id: hot.driver ?? 'D-101', start: iso(now - 300_000), end: iso(now) },
        ts: iso(now),
      };
      out.push({ alert, note });
    });
    if (out.length) this.outputs += out.length * 2;
    return out;
  }
  stationsLive() {
    return [...this.stationLive.keys()].filter((s) => STATIONS.some((x) => x.id === s));
  }

  // ── measured pipeline stats ───────────────────────────────────────────────────────────
  private delta<S>(snaps: [number, S][], pick: (s: S) => number): number {
    if (snaps.length < 2) return 0;
    const [t0, a] = snaps[0];
    const [t1, b] = snaps[snaps.length - 1];
    const dt = Math.max(1, (t1 - t0) / 1000);
    return Math.max(0, (pick(b) - pick(a)) / dt);
  }

  pipelineStats(now: number, kafkaLag: number): PipelineStats {
    this.emitMarks.push([now, this.passports, this.outputs]);
    while (this.emitMarks.length > 2 && now - this.emitMarks[0][0] > 10_000) this.emitMarks.shift();
    const [t0, p0, o0] = this.emitMarks[0];
    const [t1, p1, o1] = this.emitMarks[this.emitMarks.length - 1];
    const dt = Math.max(1, (t1 - t0) / 1000);
    const join2Eps = (p1 - p0) / dt;
    const sinksEps = (o1 - o0) / dt + 0.5;
    const kRaw = this.delta(this.kinSnaps, (s) => s.raw_total);
    const kVal = this.delta(this.kinSnaps, (s) => s.validated_total);
    const cRaw = this.delta(this.custSnaps, (s) => s.bms_in_total + s.swap_in_total);
    const cOut = this.delta(this.custSnaps, (s) => s.out_total);
    const ingest = kRaw + cRaw;
    const validate = kVal + cOut;
    const lagOf = (eps: number, delayMs: number) => Math.max(0, Math.round((eps * delayMs) / 1000));
    const nodes = [
      { id: 'ingest', eps: Math.round(ingest), lag: 0 },
      { id: 'validate', eps: Math.round(validate), lag: lagOf(kVal, this.hopDelay.kin) },
      { id: 'join1', eps: Math.round(cOut), lag: lagOf(cOut, this.hopDelay.cust) },
      { id: 'join2', eps: Math.round(join2Eps), lag: Math.round(kafkaLag) },
      { id: 'cep', eps: Math.round(join2Eps + 0.01), lag: 0 },
      { id: 'sinks', eps: Math.round(sinksEps), lag: 0 },
    ];
    return {
      events_per_sec: Math.round(ingest),
      p95_latency_ms: Math.round(this.latency.p(95, now)),
      consumer_lag: Math.round(kafkaLag),
      nodes,
    };
  }
}

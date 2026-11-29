import { BATTERY_IDS } from '../shared/fleet';
import type {
  BatteryPassport, BayCell, CustodySegment, CustodyState, CustodyStats, DriverKinematics, PriorHints,
  RawBmsTelemetry, RawSwapEvent, SegmentUpdate, SwapEvent, VerdictStatus,
} from '../shared/types';
import { iso, round } from '../shared/util';

/** bounded event-time lateness tolerance for out-of-order swaps */
export const MAX_LATENESS_MS = 120_000;
/** swaps older than this relative to the watermark are flagged `reordered` (smaller skews are normal jitter) */
export const REORDER_FLAG_MS = 5_000;

interface Seg {
  battery_id: string;
  vehicle_id: string;
  driver_id: string;
  start: number;
  end?: number;
  station_in?: string;
  harsh: number;
  tempSum: number;
  tempN: number;
  sohStart: number | null;
  sohDeltaBase: number; // restored soh_delta when sohStart is unknown
}
interface BatState {
  cycles: number;
  thermalMin: number;
  firstSeen: number;
  lastTs: number;
  soh: number | null;
  dockedSince: number;
  dockedStation: string | null;
  lastVehicle: string | null;
  prior: PriorHints | null;
}

export interface SwapResult {
  swap?: SwapEvent;
  updates: SegmentUpdate[];
  late: boolean;
  dropped: boolean;
  duplicate: boolean;
}

export class CustodyEngine {
  batteries = new Map<string, BatState>();
  segs: Seg[] = [];
  stationBays = new Map<string, BayCell[]>();
  watermark = 0;
  stats: CustodyStats = { bms_in_total: 0, swap_in_total: 0, kin_in_total: 0, out_total: 0, late_total: 0 };
  private seenSwaps = new Set<string>();
  private seenHarsh = new Set<string>();
  dropped = { bms: 0, swaps: 0, late: 0 };

  // ── restore ───────────────────────────────────────────────────────────────────────────
  restore(passports: BatteryPassport[], segments: CustodySegment[], now = Date.now()) {
    for (const p of passports) {
      this.batteries.set(p.battery_id, {
        cycles: p.carried_counters?.cycles ?? p.cycle_count,
        thermalMin: p.carried_counters?.thermal_minutes ?? 0,
        firstSeen: Date.parse(p.first_seen) || now,
        lastTs: 0,
        soh: p.soh,
        dockedSince: p.current_vehicle_id ? now : Date.parse(p.custody_since) || now,
        dockedStation: p.docked_station_id,
        lastVehicle: p.current_vehicle_id,
        prior: { soh_slope_per_week: p.soh_slope_per_week, thermal_derivative_c_per_min: p.thermal_derivative_c_per_min, fast_charge_count_24h: p.fast_charge_count_24h, status: p.verdict.status },
      });
    }
    this.segs = segments.map((s) => ({
      battery_id: s.battery_id, vehicle_id: s.vehicle_id, driver_id: s.driver_id,
      start: Date.parse(s.start), end: s.end ? Date.parse(s.end) : undefined, station_in: s.station_in,
      harsh: s.harsh_events, tempSum: s.avg_temp * 20, tempN: 20, sohStart: null, sohDeltaBase: s.soh_delta,
    }));
    // a battery whose open segment disagrees with its passport is trusted to the passport
    for (const p of passports) {
      const open = this.segs.filter((s) => s.battery_id === p.battery_id && s.end === undefined);
      if (p.current_vehicle_id && !open.some((s) => s.vehicle_id === p.current_vehicle_id)) {
        this.segs.push({ battery_id: p.battery_id, vehicle_id: p.current_vehicle_id, driver_id: p.current_driver_id ?? '', start: Date.parse(p.custody_since), harsh: 0, tempSum: p.pack_temp_c * 20, tempN: 20, sohStart: null, sohDeltaBase: 0 });
      }
      if (!p.current_vehicle_id) open.forEach((s) => (s.end = Date.parse(p.custody_since)));
    }
  }

  // ── lookups ───────────────────────────────────────────────────────────────────────────
  private openSeg(battery: string): Seg | undefined {
    return this.segs.filter((s) => s.battery_id === battery && s.end === undefined).sort((a, b) => b.start - a.start)[0];
  }
  currentVehicle(battery: string) {
    return this.openSeg(battery)?.vehicle_id ?? null;
  }
  currentBatteryByVehicle(vehicle: string) {
    return this.segs.filter((s) => s.vehicle_id === vehicle && s.end === undefined).sort((a, b) => b.start - a.start)[0]?.battery_id ?? null;
  }
  private bat(id: string, ts: number): BatState {
    let b = this.batteries.get(id);
    if (!b) {
      b = { cycles: 0, thermalMin: 0, firstSeen: ts, lastTs: 0, soh: null, dockedSince: ts, dockedStation: null, lastVehicle: null, prior: null };
      this.batteries.set(id, b);
    }
    return b;
  }
  segKey = (s: Seg) => `${s.battery_id}|${iso(s.start)}`;
  toSegment(s: Seg): CustodySegment {
    const soh = this.batteries.get(s.battery_id)?.soh;
    const sohDelta = s.sohStart !== null && soh != null ? soh - s.sohStart : s.sohDeltaBase;
    return {
      battery_id: s.battery_id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, start: iso(s.start),
      end: s.end !== undefined ? iso(s.end) : undefined, station_in: s.station_in,
      soh_delta: round(sohDelta, 3), avg_temp: round(s.tempN ? s.tempSum / s.tempN : 0, 1), harsh_events: s.harsh, verdict: 'NOMINAL' as VerdictStatus,
    };
  }
  private lifecycle(s: Seg): SegmentUpdate {
    return { battery_id: s.battery_id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, start: iso(s.start), end: s.end !== undefined ? iso(s.end) : undefined, station_in: s.station_in };
  }

  // ── BMS (the left side of the join) ───────────────────────────────────────────────────
  onBms(m: RawBmsTelemetry, now = Date.now()): CustodyState | null {
    this.stats.bms_in_total++;
    if (!m || typeof m.battery_id !== 'string' || !BATTERY_IDS.includes(m.battery_id) || !Number.isFinite(m.pack_temp_c) || !Number.isFinite(m.soh)) {
      this.dropped.bms++;
      return null;
    }
    const ts = Date.parse(m.event_ts);
    if (!Number.isFinite(ts)) { this.dropped.bms++; return null; }
    this.watermark = Math.max(this.watermark, ts);
    const b = this.bat(m.battery_id, ts);
    // counters travel with the battery key — they are NEVER reset on a swap
    b.cycles = Math.max(b.cycles, m.cycle_count);
    if (b.lastTs && ts > b.lastTs) b.thermalMin += (Math.max(0, m.pack_temp_c - 35) / 60) * Math.min(5, (ts - b.lastTs) / 1000);
    b.lastTs = ts;
    b.soh = m.soh;

    const seg = this.openSeg(m.battery_id);
    if (seg) {
      seg.tempSum += m.pack_temp_c;
      seg.tempN++;
      if (seg.sohStart === null) seg.sohStart = m.soh - seg.sohDeltaBase;
    }
    const docked = !seg;
    const station = docked ? b.dockedStation ?? m.docked_station_id : null;
    if (docked && m.docked_station_id && !b.dockedStation) b.dockedStation = m.docked_station_id;
    const bays = docked && station ? this.stationBays.get(station) ?? null : null;
    const bayId = docked ? bays?.find((x) => x.battery_id === m.battery_id)?.bay_id ?? m.bay_id : null;
    const prior = b.prior;
    b.prior = null; // deliver restored hints once

    this.stats.out_total++;
    return {
      battery_id: m.battery_id,
      bms: m,
      custody: {
        vehicle_id: seg?.vehicle_id ?? null,
        driver_id: seg?.driver_id ?? null,
        docked_station_id: station,
        bay_id: bayId,
        custody_since: iso(seg ? seg.start : b.dockedSince),
        first_seen: iso(b.firstSeen),
      },
      carried_counters: { cycles: b.cycles, thermal_minutes: round(b.thermalMin, 1) },
      segment: seg ? { start: iso(seg.start), avg_temp: round(seg.tempSum / Math.max(1, seg.tempN), 1), harsh_events: seg.harsh, soh_delta: round(seg.sohStart !== null ? m.soh - seg.sohStart : seg.sohDeltaBase, 3) } : null,
      station_bays: bays,
      prior,
      event_ts: m.event_ts,
      ingested_at: m.ingested_at,
      custody_ts: now,
      stats: { ...this.stats },
    };
  }

  // ── kinematics (harsh events attach to the segment that owned the vehicle at that time) ─
  onKin(k: DriverKinematics) {
    this.stats.kin_in_total++;
    if (!k.harsh_event || this.seenHarsh.has(k.harsh_event.id)) return;
    this.seenHarsh.add(k.harsh_event.id);
    if (this.seenHarsh.size > 5000) this.seenHarsh.clear();
    const ts = Date.parse(k.event_ts);
    const seg = this.segs.filter((s) => s.vehicle_id === k.vehicle_id && s.start <= ts && (s.end === undefined || s.end > ts)).sort((a, b) => b.start - a.start)[0];
    if (seg) seg.harsh++;
  }

  // ── swaps: Join #1 ────────────────────────────────────────────────────────────────────
  onSwap(e: RawSwapEvent, now = Date.now()): SwapResult {
    this.stats.swap_in_total++;
    const res: SwapResult = { updates: [], late: false, dropped: false, duplicate: false };
    if (!e || typeof e !== 'object') { this.dropped.swaps++; res.dropped = true; return res; }
    if (e.event_type === 'BAY_ADJACENCY_UPDATE') {
      if (Array.isArray(e.bays)) this.stationBays.set(e.station_id, e.bays);
      return res;
    }
    if (e.event_type !== 'GEOFENCE_SWAP' || !e.battery_inserted || !e.vehicle_id || !e.battery_removed) { this.dropped.swaps++; res.dropped = true; return res; }
    const T = Date.parse(e.swap_ts);
    if (!Number.isFinite(T)) { this.dropped.swaps++; res.dropped = true; return res; }
    const key = `${e.battery_inserted}|${e.vehicle_id}|${e.swap_ts}`;
    if (this.seenSwaps.has(key)) { res.duplicate = true; return res; }
    this.seenSwaps.add(key);

    // event-time watermark: lateness = how far behind the newest event time this swap is
    const wm = Math.max(this.watermark, e.ingested_at ? Math.min(e.ingested_at, now) : 0);
    const lateness = Math.max(0, wm - T);
    if (lateness > MAX_LATENESS_MS) {
      this.stats.late_total++;
      this.dropped.late++;
      res.dropped = true; // beyond bounded lateness → needs batch reconciliation
      return res;
    }
    const reordered = lateness > REORDER_FLAG_MS || e.late_by_ms > 0;
    res.late = reordered;
    if (reordered) this.stats.late_total++;
    if (Array.isArray(e.bays)) this.stationBays.set(e.station_id, e.bays);

    const ins = this.bat(e.battery_inserted, T);
    const rem = this.bat(e.battery_removed, T);
    const prevVehicle = this.segs.filter((s) => s.battery_id === e.battery_inserted && s.start < T).sort((a, b) => b.start - a.start)[0]?.vehicle_id;
    const touched = new Set<Seg>();

    // 1) close the removed battery's custody at T (chronologically — covers late arrivals)
    const remSeg = this.segs.filter((s) => s.battery_id === e.battery_removed && s.start <= T && (s.end === undefined || s.end > T)).sort((a, b) => b.start - a.start)[0];
    if (remSeg) { remSeg.end = T; touched.add(remSeg); }
    // 2) close any segment of the inserted battery covering T, and any other open segment on the vehicle
    this.segs.filter((s) => (s.battery_id === e.battery_inserted || s.vehicle_id === e.vehicle_id) && s !== remSeg && s.start < T && (s.end === undefined || s.end > T) && !(s.battery_id === e.battery_inserted && s.vehicle_id === e.vehicle_id && s.start === T))
      .forEach((s) => { s.end = T; touched.add(s); });
    // 3) open the new custody segment anchored at swap_ts (re-keyed: battery → vehicle/driver)
    const sohNow = ins.soh;
    const fresh: Seg = {
      battery_id: e.battery_inserted, vehicle_id: e.vehicle_id, driver_id: e.driver_id ?? '', start: T, station_in: e.station_id,
      harsh: 0, tempSum: 0, tempN: 0, sohStart: sohNow, sohDeltaBase: 0,
    };
    // re-slot: if later segments already exist (late event), bound the new segment by the next start on either timeline
    const nextStart = Math.min(
      ...this.segs.filter((s) => (s.vehicle_id === e.vehicle_id || s.battery_id === e.battery_inserted) && s.start > T).map((s) => s.start),
      Infinity,
    );
    if (Number.isFinite(nextStart)) fresh.end = nextStart;
    this.segs.push(fresh);
    touched.add(fresh);
    this.segs.sort((a, b) => a.start - b.start);

    // 4) dock the removed battery at the station (only if this swap is its latest custody change)
    if (!this.segs.some((s) => s.battery_id === e.battery_removed && s.start > T)) {
      rem.dockedSince = T;
      rem.dockedStation = e.station_id;
      rem.lastVehicle = e.vehicle_id;
    }
    ins.dockedStation = null;
    res.updates = [...touched].map((s) => this.lifecycle(s));
    res.swap = {
      station_id: e.station_id,
      battery_removed: e.battery_removed,
      battery_inserted: e.battery_inserted,
      vehicle_id: e.vehicle_id,
      swap_ts: iso(T),
      late_by_ms: reordered ? Math.max(e.late_by_ms, lateness) : 0,
      carried_counters: { cycles: ins.cycles, thermal_minutes: round(ins.thermalMin, 1) },
      previous_vehicle_id: prevVehicle,
      latency_ms: Math.max(0, now - (e.ingested_at || now)),
    };
    return res;
  }

  /** segment snapshots for the UI/persistence after a re-slot */
  segmentsOf(battery: string) {
    return this.segs.filter((s) => s.battery_id === battery).map((s) => this.toSegment(s));
  }
}

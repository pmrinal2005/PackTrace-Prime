import { DRIVERS, MAP_BOUNDS, STATIONS, VEHICLES } from '../shared/config';
import { BATTERY_SPECS, VEH_DRIVER, aggrOfDriver, initialPlacement, stIdx, stationBays, type BatterySpec } from '../shared/fleet';
import type { BatteryPassport, BayCell, RawBmsTelemetry, RawSwapEvent, RawVehicleGps } from '../shared/types';
import { BAY_COLUMNS } from '../shared/types';
import { H, clamp, iso, pick, rnd, round, slotLayout } from '../shared/util';

/** Per-second harsh-maneuver probability per unit driver aggression. (D-105: ~1.6 %/s ≈ 9 events / 10 min) */
export const HARSH_RATE = 0.0165;

interface Override {
  heat: number; // °C/min
  cap: number; // °C ceiling before a coolant pulse
  ttl: number; // seconds left
}
interface Bat {
  spec: BatterySpec;
  soc: number;
  soh: number;
  temp: number; // true (noise-free) pack temperature
  cap: number; // coolant-pulse ceiling
  coolTicks: number;
  current: number;
  cycles: number;
  vehicle: string | null;
  driver: string | null;
  station: string | null;
  bay: string | null;
  slopeBase: number;
  modOff: number[];
  hotMod: number;
  fastCharging: boolean;
  fcSession: string | null;
  fcBurst: number; // remaining rapid back-to-back session ticks (fastcharge scenario)
  boostAggr: number;
  boostTtl: number;
  calmTtl: number;
  override: Override | null;
  lastVehicle: string | null;
}
interface Veh {
  id: string;
  driver: string;
  battery: string;
  st: number;
  a: number;
  spd: number;
  speed: number;
  prevHeading: number;
  burstLeft: number;
  windowReset: boolean;
}

export interface TickOutput {
  gps: RawVehicleGps[];
  bms: RawBmsTelemetry[];
  swaps: RawSwapEvent[];
}

export class FleetWorld {
  bats: Bat[];
  vehs: Veh[];
  tickN = 0;

  constructor(baseline?: Record<string, BatteryPassport>) {
    const place = this.resolvePlacement(baseline);
    this.bats = BATTERY_SPECS.map((spec) => {
      const pl = place[spec.id];
      const p = baseline?.[spec.id];
      const driver = pl.vehicle ? VEH_DRIVER[pl.vehicle] : null;
      const a = aggrOfDriver(driver);
      const fast = spec.profile === 'fast';
      const soh = p?.soh ?? (spec.profile === 'route' ? rnd(84, 86) : spec.profile === 'aggressive' ? rnd(86, 89) : fast ? rnd(87, 90) : rnd(93, 98));
      const temp = p?.pack_temp_c ?? (pl.vehicle ? 31 + a * 17 - rnd(0, 2) : fast ? 36 : 29);
      const b: Bat = {
        spec,
        soc: p?.soc ?? (pl.vehicle ? rnd(48, 92) : rnd(35, 80)),
        soh,
        temp,
        cap: 0,
        coolTicks: 0,
        current: 0,
        cycles: p?.cycle_count ?? Math.round(rnd(120, 620)),
        vehicle: pl.vehicle,
        driver,
        station: pl.station,
        bay: null,
        slopeBase: spec.slopeBase,
        modOff: Array.from({ length: 12 }, (_, i) => rnd(-1.4, 1.2) + ([5, 6].includes(i) ? 1.2 : 0)),
        hotMod: pick([5, 6, 9, 2]),
        fastCharging: !!(p?.fast_charge_flag),
        fcSession: p?.fast_charge_flag ? `FC-${spec.id}-boot` : null,
        fcBurst: 0,
        boostAggr: 0,
        boostTtl: 0,
        calmTtl: 0,
        override: null,
        lastVehicle: null,
      };
      b.cap = this.capFor(b);
      return b;
    });
    this.vehs = VEHICLES.map((id, i) => ({
      id,
      driver: VEH_DRIVER[id],
      battery: this.bats.find((b) => b.vehicle === id)!.spec.id,
      st: i % 4,
      a: rnd(0, 6.28),
      spd: rnd(0.02, 0.05),
      speed: 25,
      prevHeading: 0,
      burstLeft: 0,
      windowReset: false,
    }));
    STATIONS.forEach((s) => this.reslot(s.id));
  }

  private resolvePlacement(baseline?: Record<string, BatteryPassport>) {
    const fallback = initialPlacement();
    if (!baseline || Object.keys(baseline).length < BATTERY_SPECS.length) return fallback;
    const pl: Record<string, { vehicle: string | null; station: string | null }> = {};
    const used = new Set<string>();
    for (const spec of BATTERY_SPECS) {
      const p = baseline[spec.id];
      if (!p) return fallback;
      const v = p.current_vehicle_id;
      if (v) {
        if (used.has(v) || !VEHICLES.includes(v)) return fallback;
        used.add(v);
      }
      pl[spec.id] = { vehicle: v, station: v ? null : p.docked_station_id };
    }
    return used.size === VEHICLES.length ? pl : fallback;
  }

  // ── helpers ───────────────────────────────────────────────────────────────────────────
  private aggrOf(b: Bat) {
    if (!b.vehicle) return 0;
    if (b.calmTtl > 0) return 0;
    return Math.max(aggrOfDriver(b.driver), b.boostTtl > 0 ? b.boostAggr : 0);
  }
  private capFor(b: Bat) {
    if (b.vehicle) return 31 + this.aggrOf(b) * 17 + 3.5 + (b.spec.profile === 'route' ? 5 : 0);
    return b.fastCharging ? 39 : 31;
  }
  private bat(id: string) {
    return this.bats.find((b) => b.spec.id === id)!;
  }
  dockedAt(station: string) {
    return this.bats.filter((b) => !b.vehicle && b.station === station);
  }
  /** canonical bay layout (docked batteries sorted by id → slots 0..n-1) */
  bays(station: string): BayCell[] {
    return slotLayout(stationBays(station), this.dockedAt(station).map((b) => b.spec.id));
  }
  private reslot(station: string) {
    const layout = this.bays(station);
    this.bats.forEach((b) => {
      if (!b.vehicle && b.station === station) b.bay = layout.find((x) => x.battery_id === b.spec.id)?.bay_id ?? null;
    });
  }
  batteryOnVehicle(v: string) {
    return this.bats.find((b) => b.vehicle === v);
  }

  // ── positions ─────────────────────────────────────────────────────────────────────────
  private pathPos(v: Veh) {
    const c = STATIONS[v.st];
    const lat = c.lat + 0.014 * Math.sin(v.a) + 0.004 * Math.sin(v.a * 3 + v.st);
    const lon = c.lon + 0.02 * Math.cos(v.a * 1.0 + v.st * 0.6);
    const dlat = 0.014 * Math.cos(v.a);
    const dlon = -0.02 * Math.sin(v.a);
    return {
      lat: clamp(lat, MAP_BOUNDS.lat0 + 0.0015, MAP_BOUNDS.lat1 - 0.0015),
      lon: clamp(lon, MAP_BOUNDS.lon0 + 0.0015, MAP_BOUNDS.lon1 - 0.0015),
      heading: ((Math.atan2(dlon, dlat) * 180) / Math.PI + 360) % 360,
    };
  }

  // ── swaps ─────────────────────────────────────────────────────────────────────────────
  /** physical swap at the station nearest the inserted pack. Returns the raw (possibly back-dated) geofence event. */
  doSwap(o: { vehicle?: string; inserted?: string; lateMs?: number; now?: number } = {}): RawSwapEvent | null {
    const now = o.now ?? Date.now();
    const docked = this.bats.filter((b) => !b.vehicle && b.station).sort((a, b) => b.soc - a.soc);
    const ins = o.inserted ? this.bat(o.inserted) : docked[0];
    if (!ins || ins.vehicle || !ins.station) return null;
    const stationId = ins.station;
    const si = stIdx(stationId);
    const V = o.vehicle
      ? this.vehs.find((v) => v.id === o.vehicle)!
      : (this.vehs.filter((v) => v.st === si).sort((a, b) => this.bat(a.battery).soc - this.bat(b.battery).soc)[0] ?? pick(this.vehs));
    const rem = this.bat(V.battery);
    const lateMs = o.lateMs ?? 0;
    const swapMs = now - lateMs;

    rem.lastVehicle = V.id;
    rem.vehicle = null;
    rem.driver = null;
    rem.station = stationId;
    rem.fastCharging = rem.soc < 70 && (rem.spec.profile === 'fast' || Math.random() < 0.4);
    rem.fcSession = rem.fastCharging ? `FC-${rem.spec.id}-${now.toString(36)}` : null;
    rem.override = null;
    rem.boostTtl = 0;
    rem.calmTtl = 0;
    rem.cap = this.capFor(rem);

    ins.station = null;
    ins.bay = null;
    ins.vehicle = V.id;
    ins.driver = V.driver;
    ins.fastCharging = false;
    ins.fcSession = null;
    ins.cap = this.capFor(ins);
    V.battery = ins.spec.id;
    V.st = si;
    this.reslot(stationId);

    return {
      station_id: stationId,
      event_type: 'GEOFENCE_SWAP',
      battery_removed: rem.spec.id,
      battery_inserted: ins.spec.id,
      vehicle_id: V.id,
      driver_id: V.driver,
      swap_ts: iso(swapMs),
      late_by_ms: lateMs,
      bays: this.bays(stationId),
      bay_columns: BAY_COLUMNS,
      ingested_at: now,
    };
  }

  adjacencyUpdates(now = Date.now()): RawSwapEvent[] {
    return STATIONS.map((s) => ({
      station_id: s.id,
      event_type: 'BAY_ADJACENCY_UPDATE',
      battery_removed: null,
      battery_inserted: null,
      vehicle_id: null,
      driver_id: null,
      swap_ts: iso(now),
      late_by_ms: 0,
      bays: this.bays(s.id),
      bay_columns: BAY_COLUMNS,
      ingested_at: now,
    }));
  }

  // ── demo scenarios (real anomalies injected as raw telemetry) ─────────────────────────
  scenario(name: string, batteryId: string | null, now = Date.now()): RawSwapEvent[] {
    const b = (batteryId && this.bats.find((x) => x.spec.id === batteryId)) || this.bat('PK-2047');
    const out: RawSwapEvent[] = [];
    const push = (e: RawSwapEvent | null) => e && out.push(e);
    switch (name) {
      case 'aggressive': {
        if (!b.vehicle) push(this.doSwap({ inserted: b.spec.id, now }));
        b.boostAggr = 1.4;
        b.boostTtl = 240;
        b.calmTtl = 0;
        b.slopeBase = Math.min(b.slopeBase, -0.55);
        b.override = { heat: 1.75, cap: b.temp + 6, ttl: 240 };
        b.cap = b.temp + 6;
        const v = this.vehs.find((x) => x.id === b.vehicle);
        if (v) v.burstLeft = 9; // nine raw harsh GPS spikes over the next ~18 s
        break;
      }
      case 'exonerated': {
        b.calmTtl = 600;
        b.boostTtl = 0;
        b.slopeBase = -0.72;
        b.override = { heat: 0.08, cap: b.temp + 1.5, ttl: 600 };
        b.cap = b.temp + 1.5;
        const v = this.vehs.find((x) => x.id === b.vehicle);
        if (v) { v.burstLeft = 0; v.windowReset = true; }
        break;
      }
      case 'swap':
        push(b.vehicle ? this.doSwap({ vehicle: b.vehicle, now }) : this.doSwap({ inserted: b.spec.id, now }));
        break;
      case 'ooo':
        push(b.vehicle ? this.doSwap({ vehicle: b.vehicle, lateMs: Math.round(rnd(60_000, 80_000)), now }) : this.doSwap({ inserted: b.spec.id, lateMs: Math.round(rnd(60_000, 80_000)), now }));
        break;
      case 'fastcharge': {
        b.fcBurst = 4; // four distinct fast-charge sessions in four ticks
        b.slopeBase = -0.48;
        b.override = { heat: 0.7, cap: b.temp + 5, ttl: 300 };
        b.cap = b.temp + 5;
        break;
      }
      case 'contagion': {
        const target = 'ST-01';
        let guard = 0;
        while (this.dockedAt(target).length < 3 && guard++ < 4) {
          const cand = this.bats.filter((x) => x.vehicle && x.spec.id !== 'PK-2047').sort((x, y) => x.soc - y.soc)[0];
          const ins = this.bats.find((x) => !x.vehicle && x.station !== target);
          if (!cand || !ins) break;
          ins.station = target; // route the pack to ST-01 so the swap happens there
          push(this.doSwap({ inserted: ins.spec.id, vehicle: cand.vehicle!, now }));
        }
        const docked = this.dockedAt(target).sort((x, y) => x.spec.id.localeCompare(y.spec.id));
        docked.forEach((x, i) => {
          x.fastCharging = true;
          x.fcSession = x.fcSession ?? `FC-${x.spec.id}-${now.toString(36)}`;
          x.soc = Math.min(x.soc, 55);
          const heat = i === 0 ? 1.5 : i === 1 ? 0.95 : 0.55; // slot 0 hot, slot 1 (adjacent) secondary rise
          x.override = { heat, cap: x.temp + (i === 0 ? 14 : 9), ttl: 300 };
          x.cap = x.temp + (i === 0 ? 14 : 9);
        });
        break;
      }
    }
    return out;
  }

  // ── tick (1 Hz) ───────────────────────────────────────────────────────────────────────
  tick(now = Date.now()): TickOutput {
    this.tickN++;
    const gps: RawVehicleGps[] = [];
    const bms: RawBmsTelemetry[] = [];
    const swaps: RawSwapEvent[] = [];
    const ambient = 27 + 4 * Math.sin(now / 3_600_000) + rnd(-0.3, 0.3);

    // vehicles
    for (const v of this.vehs) {
      const b = this.bat(v.battery);
      const a = this.aggrOf(b);
      v.a += v.spd * (0.8 + a * 0.6);
      const target = 20 + a * 38;
      v.speed += (target - v.speed) * 0.2 + rnd(-1.4, 1.4);
      const path = this.pathPos(v);
      let heading = path.heading;
      // organic harsh maneuvers + scripted burst (scenario)
      const burst = v.burstLeft > 0 && this.tickN % 2 === 0;
      if (burst || Math.random() < a * HARSH_RATE) {
        if (burst) v.burstLeft--;
        const r = Math.random();
        if (r < 0.45 || v.speed < 25) v.speed += rnd(14, 24);
        else if (r < 0.8) v.speed -= rnd(14, 22);
        else heading = (heading + (Math.random() < 0.5 ? 1 : -1) * rnd(40, 75) + 360) % 360;
      }
      v.speed = clamp(v.speed, 3, 120);
      v.prevHeading = heading;
      const rec: RawVehicleGps = {
        vehicle_id: v.id,
        driver_id: v.driver,
        battery_id: v.battery,
        lat: +path.lat.toFixed(6),
        lon: +path.lon.toFixed(6),
        speed_kmh: round(v.speed, 1),
        heading_deg: round(heading, 1),
        ambient_temp_c: round(ambient, 1),
        event_ts: iso(now),
        ingested_at: now,
      };
      if (v.windowReset) {
        (rec as RawVehicleGps & { scenario_marker?: string }).scenario_marker = 'window_reset';
        v.windowReset = false;
      }
      gps.push(rec);
    }

    // batteries
    for (const b of this.bats) {
      const a = this.aggrOf(b);
      if (b.boostTtl > 0) b.boostTtl--;
      if (b.calmTtl > 0) b.calmTtl--;
      let heat: number;
      let cap = b.cap;
      if (b.override && b.override.ttl > 0) {
        heat = b.override.heat;
        cap = b.override.cap;
        b.override.ttl--;
        if (b.override.ttl <= 0) { b.override = null; b.cap = this.capFor(b); }
      } else if (b.vehicle) {
        heat = a * 1.25 + (b.spec.profile === 'route' ? 0.1 : 0) + rnd(-0.1, 0.1);
        cap = this.capFor(b);
        b.cap = cap;
      } else if (b.soc < 100) {
        heat = b.fastCharging ? 0.55 + rnd(-0.05, 0.08) : 0.06;
        cap = this.capFor(b);
        b.cap = cap;
      } else {
        heat = 0;
        b.fastCharging = false;
        b.fcSession = null;
      }

      // energy
      if (b.vehicle) {
        b.soc = clamp(b.soc - rnd(0.03, 0.07), 6, 100);
        b.current = -(24 + a * 150 + rnd(0, 25));
        if (this.tickN % 30 === 0 && Math.random() < 0.2) b.cycles++;
      } else if (b.soc < 100) {
        b.soc = clamp(b.soc + (b.fastCharging ? 0.5 : 0.16), 0, 100);
        b.current = b.fastCharging ? 170 + rnd(-8, 8) : 58 + rnd(-4, 4);
      } else b.current = 0;

      // thermal: heating ramp, coolant pulse at the ceiling (sawtooth keeps sustained dT/dt observable)
      if (b.coolTicks > 0) {
        b.temp -= 0.5;
        b.coolTicks--;
      } else if (heat > 0.001 && b.temp >= cap) {
        b.coolTicks = 6;
      } else if (heat > 0.001) {
        b.temp += heat / 60;
      } else {
        const eq = b.vehicle ? 31 : b.fastCharging ? 36 : 27;
        b.temp += (eq - b.temp) * 0.02;
      }
      b.temp = clamp(b.temp, 20, 70);

      // state of health: deterministic drift, rate = baseline wear + driving-aggression penalty (%/wk)
      const perWeek = Math.abs(b.slopeBase - a * 0.25);
      b.soh -= perWeek / 604_800;

      // fast-charge sessions
      let sessionId = b.fcSession;
      let fcFlag = b.fastCharging && !b.vehicle;
      if (b.fcBurst > 0) {
        b.fcBurst--;
        sessionId = `FC-${b.spec.id}-${now.toString(36)}-${b.fcBurst}`;
        fcFlag = true;
      }

      const dtdtNow = Math.max(0, heat);
      const hotExtra = 1.2 + dtdtNow * 2.6;
      const t = b.temp + rnd(-0.15, 0.15);
      const modules = b.modOff.map((o, i) => ({
        id: `M${String(i + 1).padStart(2, '0')}`,
        temp_c: +(t + o + (i === b.hotMod ? hotExtra : 0) + rnd(-0.25, 0.25)).toFixed(1),
        voltage_spread_mv: Math.round(7 + Math.max(0, b.temp - 28) * 0.55 + (i === b.hotMod ? 6 : 0) + rnd(0, 3)),
      }));
      bms.push({
        battery_id: b.spec.id,
        chemistry: b.spec.chemistry,
        capacity_kwh: b.spec.cap,
        soc: round(b.soc, 2),
        soh: +b.soh.toFixed(6),
        pack_temp_c: round(t, 2),
        modules,
        cell_voltage_spread_mv: Math.round(9 + Math.max(0, b.temp - 28) * 0.9 + rnd(0, 3)),
        charge_current_a: Math.round(b.current),
        cycle_count: b.cycles,
        fast_charge_flag: fcFlag,
        fast_charge_session_id: sessionId,
        docked_station_id: b.vehicle ? null : b.station,
        bay_id: b.vehicle ? null : b.bay,
        ambient_temp_c: round(ambient, 1),
        event_ts: iso(now),
        ingested_at: now,
      });
    }
    return { gps, bms, swaps };
  }
}

export { DRIVERS, H };

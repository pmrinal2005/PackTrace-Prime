import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AttributionEngine } from '../attribution/logic';
import { CustodyEngine } from '../custody/logic';
import { KinematicsTracker, validateGps } from '../kinematics/logic';
import { FleetWorld } from '../producer/world';
import { buildBaseline } from '../shared/seeder';
import { classify as svcClassify, evaluateRules as svcRules } from '../shared/verdict';
import type { CustodyState, RawBmsTelemetry, RawSwapEvent, RawVehicleGps } from '../shared/types';
// frontend implementation — the services copy must be a byte-for-byte functional mirror
import { classify as uiClassify, evaluateRules as uiRules } from '../../../src/lib/verdict';

const iso = (ms: number) => new Date(ms).toISOString();
const goodGps = (over: Partial<RawVehicleGps> = {}, t = Date.now()): RawVehicleGps => ({
  vehicle_id: 'EV-205', driver_id: 'D-105', battery_id: 'PK-2047', lat: 12.95, lon: 77.62, speed_kmh: 40, heading_deg: 90, ambient_temp_c: 27, event_ts: iso(t), ingested_at: t, ...over,
});
const bms = (id: string, t: number, o: Partial<RawBmsTelemetry> = {}): RawBmsTelemetry => ({
  battery_id: id, chemistry: 'NMC', capacity_kwh: 75, soc: 60, soh: 88, pack_temp_c: 40, modules: [], cell_voltage_spread_mv: 12, charge_current_a: -50,
  cycle_count: 300, fast_charge_flag: false, fast_charge_session_id: null, docked_station_id: null, bay_id: null, ambient_temp_c: 27, event_ts: iso(t), ingested_at: t, ...o,
});

describe('(a) stateless validator', () => {
  it('accepts a good ping and drops malformed ones', () => {
    assert.ok(validateGps(goodGps()));
    assert.equal(validateGps(goodGps({ lat: 0, lon: 0 })), null, 'out of MAP_BOUNDS');
    assert.equal(validateGps(goodGps({ speed_kmh: 999 })), null, 'speed range');
    assert.equal(validateGps(goodGps({ heading_deg: 400 })), null, 'heading range');
    assert.equal(validateGps(goodGps({ event_ts: 'not-a-date' })), null, 'bad timestamp');
    assert.equal(validateGps({ vehicle_id: 'EV-201' }), null, 'missing fields');
    assert.equal(validateGps('garbage-record'), null, 'non-object');
    assert.equal(validateGps(goodGps({ vehicle_id: 'EV-999' })), null, 'unknown vehicle');
  });
  it('derives harsh flags from consecutive pings (severity within 0.40–1.00)', () => {
    const k = new KinematicsTracker();
    const t0 = Date.now();
    const a = validateGps(goodGps({}, t0))!;
    const b = validateGps(goodGps({ speed_kmh: 62 }, t0 + 1000))!; // +22 km/h in 1 s
    const c = validateGps(goodGps({ speed_kmh: 63, heading_deg: 160 }, t0 + 2000))!; // +70° in 1 s
    assert.equal(k.step(a).harsh, null);
    const d1 = k.step(b);
    assert.equal(d1.harsh?.kind, 'harsh_accel');
    assert.ok(d1.harsh!.severity >= 0.4 && d1.harsh!.severity <= 1);
    assert.equal(k.step(c).harsh?.kind, 'harsh_corner');
  });
  it('producer raw GPS always passes validation (stays inside MAP_BOUNDS)', () => {
    const w = new FleetWorld();
    for (let i = 0; i < 400; i++) w.tick(Date.now() + i * 1000).gps.forEach((g) => assert.ok(validateGps(g), JSON.stringify(g)));
  });
});

describe('(b) Join #1 custody re-keying', () => {
  const setup = () => {
    const base = buildBaseline();
    const e = new CustodyEngine();
    e.restore(base.passports, base.segments);
    const onVeh = base.passports.find((p) => p.current_vehicle_id)!;
    const docked = base.passports.find((p) => !p.current_vehicle_id)!;
    return { e, onVeh, docked };
  };
  const swapEv = (ins: string, rem: string, veh: string, ts: number, ing: number, late = 0): RawSwapEvent => ({
    station_id: 'ST-02', event_type: 'GEOFENCE_SWAP', battery_removed: rem, battery_inserted: ins, vehicle_id: veh, driver_id: 'D-104', swap_ts: iso(ts), late_by_ms: late, bays: [], bay_columns: 4, ingested_at: ing,
  });

  it('carries cycles + thermal minutes across a normal swap (never resets)', () => {
    const { e, onVeh, docked } = setup();
    const t = Date.now();
    for (let i = 0; i < 30; i++) {
      e.onBms(bms(docked.battery_id, t + i * 1000, { cycle_count: 700, pack_temp_c: 45 }), t + i * 1000);
      e.onBms(bms(onVeh.battery_id, t + i * 1000, { cycle_count: 200 }), t + i * 1000);
    }
    const before = e.onBms(bms(docked.battery_id, t + 30_000, { cycle_count: 700, pack_temp_c: 45 }), t + 30_000)!;
    assert.ok(before.carried_counters.thermal_minutes > 0);
    const r = e.onSwap(swapEv(docked.battery_id, onVeh.battery_id, onVeh.current_vehicle_id!, t + 31_000, t + 31_000), t + 31_000);
    assert.ok(r.swap && !r.late);
    assert.equal(r.swap!.carried_counters!.cycles, 700);
    assert.ok(r.swap!.carried_counters!.thermal_minutes >= before.carried_counters.thermal_minutes);
    const after = e.onBms(bms(docked.battery_id, t + 32_000, { cycle_count: 700, pack_temp_c: 45 }), t + 32_000)!;
    assert.equal(after.custody.vehicle_id, onVeh.current_vehicle_id, 'battery re-keyed to the new vehicle');
    assert.ok(after.carried_counters.cycles >= 700 && after.carried_counters.thermal_minutes >= before.carried_counters.thermal_minutes);
    const gone = e.onBms(bms(onVeh.battery_id, t + 32_000), t + 32_000)!;
    assert.equal(gone.custody.vehicle_id, null, 'removed battery is docked');
  });

  it('re-slots a 75 s late swap chronologically and preserves counters', () => {
    const { e, onVeh, docked } = setup();
    const now = Date.now();
    e.onBms(bms(docked.battery_id, now, { cycle_count: 500, pack_temp_c: 42 }), now);
    const before = e.onBms(bms(docked.battery_id, now + 1000, { cycle_count: 500, pack_temp_c: 42 }), now + 1000)!;
    const T = now - 75_000 + 1000;
    const r = e.onSwap(swapEv(docked.battery_id, onVeh.battery_id, onVeh.current_vehicle_id!, T, now + 1000, 75_000), now + 1000);
    assert.ok(r.swap && r.late, 'flagged reordered');
    assert.ok(r.swap!.late_by_ms >= 74_000);
    assert.equal(r.swap!.carried_counters!.cycles, 500);
    assert.ok(r.swap!.carried_counters!.thermal_minutes >= before.carried_counters.thermal_minutes);
    const seg = e.segmentsOf(docked.battery_id).find((s) => Date.parse(s.start) === T)!;
    assert.ok(seg && !seg.end, 'new segment anchored at swap_ts');
    const closed = e.segmentsOf(onVeh.battery_id).find((s) => s.end && Date.parse(s.end) === T);
    assert.ok(closed, 'removed battery segment closed at the back-dated swap_ts');
  });

  it('drops swaps beyond the 120 s lateness bound', () => {
    const { e, onVeh, docked } = setup();
    const now = Date.now();
    e.onBms(bms(docked.battery_id, now), now);
    const r = e.onSwap(swapEv(docked.battery_id, onVeh.battery_id, onVeh.current_vehicle_id!, now - 130_000, now), now);
    assert.ok(r.dropped && !r.swap);
  });
});

describe('(c) Join #2 / CEP parity with src/lib/verdict.ts', () => {
  it('classify + evidence are identical to the frontend on a dense grid', () => {
    for (const dtdt of [0, 0.2, 0.55, 0.6, 0.81, 1.2, 1.9])
      for (const harsh of [0, 2, 5, 9, 14])
        for (const fc of [0, 2, 3, 5])
          for (const slope of [0, -0.2, -0.35, -0.6, -1]) {
            const i = { dtdt, harsh, fc, slope };
            assert.deepEqual(svcClassify(i), uiClassify(i));
            assert.deepEqual(svcRules(i, 0.5), uiRules(i, 0.5));
          }
  });

  const drive = (opts: { vehicle: string | null; heat: number; sohPerWeek: number; harsh: number; sessions?: string[]; secs?: number }) => {
    const eng = new AttributionEngine({ contagion: true });
    const t0 = Date.now() - 200_000;
    const veh = opts.vehicle;
    for (let i = 0; i < opts.harsh; i++) eng.onKin({ vehicle_id: veh ?? 'EV-205', driver_id: 'D-105', battery_id: 'PK-2047', lat: 12.9, lon: 77.6, speed: 50, heading: 0, accel_kmh_s: 15, heading_rate_dps: 0, speed_spike_score: 2, harsh_event: { id: `h${i}`, kind: 'harsh_accel', severity: 0.8 }, event_ts: iso(t0 + 190_000 - i * 1000), ingested_at: t0, pipeline_stage_ts: t0, stats: { raw_total: 1, validated_total: 1, dropped_total: 0 } }, t0 + 195_000);
    let last: ReturnType<AttributionEngine['onCustody']> | undefined;
    const secs = opts.secs ?? 120;
    for (let i = 0; i <= secs; i++) {
      const ts = t0 + i * 1000;
      const cs: CustodyState = {
        battery_id: 'PK-2047',
        bms: bms('PK-2047', ts, { pack_temp_c: 35 + (opts.heat * i) / 60, soh: 88 + (opts.sohPerWeek * i) / 604_800, fast_charge_session_id: opts.sessions?.[i] ?? null, docked_station_id: veh ? null : 'ST-01' }),
        custody: { vehicle_id: veh, driver_id: veh ? 'D-105' : null, docked_station_id: veh ? null : 'ST-01', bay_id: null, custody_since: iso(t0 - 3600_000), first_seen: iso(t0 - 1e9) },
        carried_counters: { cycles: 300, thermal_minutes: 50 }, segment: veh ? { start: iso(t0 - 3600_000), avg_temp: 40, harsh_events: opts.harsh, soh_delta: -0.1 } : null,
        station_bays: null, prior: null, event_ts: iso(ts), ingested_at: ts, custody_ts: ts, stats: { bms_in_total: i, swap_in_total: 0, kin_in_total: 0, out_total: i, late_total: 0 },
      };
      last = eng.onCustody(cs, t0 + 195_000 + i * 1000 - (secs - i) * 0 + 0);
    }
    return last!.passport;
  };

  it('aggressive driving → DRIVER_ATTRIBUTED', () => {
    const p = drive({ vehicle: 'EV-205', heat: 1.5, sohPerWeek: -0.9, harsh: 9 });
    assert.equal(p.verdict.status, 'DRIVER_ATTRIBUTED');
    assert.ok(p.thermal_derivative_c_per_min > 0.8, `dtdt ${p.thermal_derivative_c_per_min}`);
    assert.ok(p.soh_slope_per_week <= -0.35, `slope ${p.soh_slope_per_week}`);
  });
  it('calm driving + falling SoH → EXONERATED_ROUTE_CHARGING', () => {
    const p = drive({ vehicle: 'EV-201', heat: 0.1, sohPerWeek: -0.55, harsh: 1 });
    assert.equal(p.verdict.status, 'EXONERATED_ROUTE_CHARGING');
    assert.ok(p.verdict.correlation_score < 0.4);
  });
  it('≥3 fast-charge sessions in 24 h + low correlation → FAST_CHARGE_ACCELERATED', () => {
    const p = drive({ vehicle: null, heat: 0.3, sohPerWeek: -0.46, harsh: 0, sessions: Array.from({ length: 121 }, (_, i) => (i % 30 === 0 ? `S${i}` : null)) as (string | null)[] as string[] });
    assert.equal(p.fast_charge_count_24h, 5);
    assert.equal(p.verdict.status, 'FAST_CHARGE_ACCELERATED');
  });
});

describe('(d) Stretch Join #3 contagion over the bay-adjacency grid', () => {
  const run = (heats: Record<string, number>, bayCount = 8) => {
    const eng = new AttributionEngine({ contagion: true });
    const t0 = Date.now() - 100_000;
    const ids = Object.keys(heats);
    let alerts = 0;
    let found: string[] = [];
    for (let i = 0; i <= 90; i++) {
      const ts = t0 + i * 1000;
      for (const id of ids) {
        const cs = {
          battery_id: id,
          bms: bms(id, ts, { pack_temp_c: 30 + (heats[id] * i) / 60, docked_station_id: 'ST-01', soh: 90 }),
          custody: { vehicle_id: null, driver_id: null, docked_station_id: 'ST-01', bay_id: null, custody_since: iso(t0), first_seen: iso(t0) },
          carried_counters: { cycles: 1, thermal_minutes: 1 }, segment: null, station_bays: null, prior: null, event_ts: iso(ts), ingested_at: ts, custody_ts: ts,
          stats: { bms_in_total: i, swap_in_total: 0, kin_in_total: 0, out_total: i, late_total: 0 },
        } as CustodyState;
        eng.onCustody(cs, ts + 50);
      }
      const c = eng.contagion('ST-01', ts + 60);
      alerts += c.length;
      found = found.concat(c.map((x) => `${x.alert.battery_id}:${x.alert.type}:${x.alert.severity}`));
    }
    return { alerts, found, bayCount };
  };

  it('fires CRITICAL CONTAGION_RISK when a hot bay has an adjacent correlated rise', () => {
    // sorted slots: PK-2041 (0, hot) – PK-2045 (1, adjacent, secondary rise)
    const r = run({ 'PK-2041': 1.5, 'PK-2045': 0.9, 'PK-2050': 0.02 });
    assert.ok(r.alerts >= 1);
    assert.ok(r.found.includes('PK-2041:CONTAGION_RISK:critical'), r.found.join());
    assert.ok(r.found.every((f) => f.endsWith(':CONTAGION_RISK:critical') && !f.startsWith('PK-2050')), 'non-adjacent PK-2050 never alerts');
  });
  it('ignores a hot bay whose only warm neighbour is NOT adjacent', () => {
    // slot0 hot, slot1 cold, slot2 warm (distance 2 → not adjacent)
    const r = run({ 'PK-2041': 1.5, 'PK-2045': 0.02, 'PK-2050': 0.9 });
    assert.equal(r.alerts, 0);
  });
  it('is cleanly disabled with ENABLE_STRETCH_CONTAGION=false', () => {
    const eng = new AttributionEngine({ contagion: false });
    assert.deepEqual(eng.contagion('ST-01'), []);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AttributionEngine } from '../attribution/logic';
import { CustodyEngine } from '../custody/logic';
import { KinematicsTracker, validateGps } from '../kinematics/logic';
import { FleetWorld } from '../producer/world';
import { buildBaseline } from '../shared/seeder';
import type { BatteryPassport, DriverKinematics } from '../shared/types';

/** Runs producer → kinematics → custody → attribution entirely in-process on a virtual clock. */
function harness() {
  const base = buildBaseline(Date.now() - 1000);
  const world = new FleetWorld(Object.fromEntries(base.passports.map((p) => [p.battery_id, p])));
  const cust = new CustodyEngine();
  cust.restore(base.passports, base.segments);
  const att = new AttributionEngine({ contagion: true });
  att.seedHarsh(base.harsh.map((h) => ({ vehicle_id: h.vehicle_id, ts: h.ts, severity: h.severity })));
  const kin = new KinematicsTracker();
  let now = Date.now();
  const passports: Record<string, BatteryPassport> = {};
  const alerts: { type: string; battery: string; sev: string }[] = [];
  const stats = { raw_total: 0, validated_total: 0, dropped_total: 0 };
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      now += 1000;
      const t = world.tick(now);
      for (const g of t.gps) {
        stats.raw_total++;
        const v = validateGps(g);
        if (!v) { stats.dropped_total++; continue; }
        stats.validated_total++;
        const d = kin.step(v);
        const k: DriverKinematics & { scenario_marker?: string } = { vehicle_id: v.vehicle_id, driver_id: v.driver_id, battery_id: v.battery_id, lat: v.lat, lon: v.lon, speed: v.speed_kmh, heading: v.heading_deg, accel_kmh_s: d.accel_kmh_s, heading_rate_dps: d.heading_rate_dps, speed_spike_score: d.speed_spike_score, harsh_event: d.harsh, event_ts: v.event_ts, ingested_at: now, pipeline_stage_ts: now, stats: { ...stats } };
        if (v.scenario_marker) k.scenario_marker = v.scenario_marker;
        cust.onKin(k);
        att.onKin(k, now);
      }
      for (const b of t.bms) {
        const cs = cust.onBms(b, now);
        if (!cs) continue;
        const r = att.onCustody(cs, now);
        passports[cs.battery_id] = r.passport;
        r.alerts.forEach((a) => alerts.push({ type: a.type, battery: a.battery_id, sev: a.severity }));
      }
    }
  };
  const swap = (e: ReturnType<FleetWorld['doSwap']> | null) => e && cust.onSwap(e, now);
  return { world, cust, att, step, passports, alerts, swap, now: () => now };
}

describe('end-to-end in-process simulation', () => {
  it('steady state matches the intended fleet story', () => {
    const h = harness();
    h.step(240);
    const st = (id: string) => h.passports[id].verdict.status;
    console.log(Object.values(h.passports).map((p) => `${p.battery_id} ${p.current_vehicle_id ?? p.docked_station_id} ${p.verdict.status} dtdt=${p.thermal_derivative_c_per_min} slope=${p.soh_slope_per_week} corr=${p.verdict.correlation_score}`).join('\n'));
    assert.equal(st('PK-2047'), 'DRIVER_ATTRIBUTED');
    assert.equal(st('PK-2044'), 'EXONERATED_ROUTE_CHARGING');
    assert.equal(st('PK-2048'), 'EXONERATED_ROUTE_CHARGING');
    assert.equal(st('PK-2046'), 'NOMINAL');
    assert.equal(st('PK-2045'), 'FAST_CHARGE_ACCELERATED');
  });

  it('aggressive scenario on a nominal pack flips it to DRIVER_ATTRIBUTED within ~90 s', () => {
    const h = harness();
    h.step(120);
    assert.notEqual(h.passports['PK-2046'].verdict.status, 'DRIVER_ATTRIBUTED');
    h.world.scenario('aggressive', 'PK-2046', h.now()).forEach((e) => h.swap(e));
    h.step(100);
    const p = h.passports['PK-2046'];
    console.log('after aggressive:', p.verdict, p.thermal_derivative_c_per_min, p.soh_slope_per_week);
    assert.equal(p.verdict.status, 'DRIVER_ATTRIBUTED');
  });

  it('exonerated scenario flips an attributed pack back within ~2.5 min', () => {
    const h = harness();
    h.step(150);
    assert.equal(h.passports['PK-2047'].verdict.status, 'DRIVER_ATTRIBUTED');
    h.world.scenario('exonerated', 'PK-2047', h.now());
    h.step(150);
    const p = h.passports['PK-2047'];
    console.log('after exonerated:', p.verdict, p.thermal_derivative_c_per_min, p.soh_slope_per_week);
    assert.equal(p.verdict.status, 'EXONERATED_ROUTE_CHARGING');
  });

  it('swap + out-of-order swap keep counters and re-key', () => {
    const h = harness();
    h.step(60);
    const docked = h.world.bats.find((b) => !b.vehicle)!;
    const before = h.passports[docked.spec.id].carried_counters;
    const evs = h.world.scenario('ooo', docked.spec.id, h.now());
    assert.equal(evs.length, 1);
    const r = h.swap(evs[0])!;
    assert.ok(r.swap && r.late, 'late swap re-slotted');
    h.step(5);
    const after = h.passports[docked.spec.id];
    assert.ok(after.current_vehicle_id, 're-keyed onto a vehicle');
    assert.ok(after.carried_counters.cycles >= before.cycles && after.carried_counters.thermal_minutes >= before.thermal_minutes);
  });

  it('fastcharge scenario → FAST_CHARGE_ACCELERATED; contagion scenario → CONTAGION_RISK at ST-01', () => {
    const h = harness();
    h.step(90);
    h.world.scenario('fastcharge', 'PK-2041', h.now());
    h.step(40);
    assert.equal(h.passports['PK-2041'].verdict.status, 'FAST_CHARGE_ACCELERATED');
    const h2 = harness();
    h2.step(60);
    h2.world.scenario('contagion', null, h2.now()).forEach((e) => h2.swap(e));
    let seen = 0;
    for (let i = 0; i < 150; i++) {
      h2.step(1);
      seen += h2.att.contagion('ST-01', h2.now()).length;
    }
    assert.ok(seen >= 1, 'contagion alert raised');
    assert.equal(h2.world.dockedAt('ST-01').length >= 3, true);
  });
});

import { STATIONS } from '../shared/config';
import { BatchedProducer, createKafka, onShutdown } from '../shared/kafka';
import { getSupabase, sbRun } from '../shared/supabase';
import { TOPICS } from '../shared/topics';
import type { BatteryPassport, RawSwapEvent } from '../shared/types';
import { log, rnd, sleep } from '../shared/util';
import { FleetWorld } from './world';

const SVC = 'producer';

async function loadBaseline(): Promise<Record<string, BatteryPassport> | undefined> {
  if (!getSupabase()) return undefined;
  // sinkbridge seeds the 14-day baseline on first boot; give it up to ~25 s so live state continues seamlessly
  for (let i = 0; i < 12; i++) {
    const rows = await sbRun<{ battery_id: string; payload: BatteryPassport }[]>(SVC, 'load baseline', (sb) => sb.from('battery_passports').select('battery_id,payload').then((x) => ({ data: x.data as never, error: x.error })), 1);
    if (rows && rows.length >= 12) {
      log(SVC, `resuming from ${rows.length} persisted passports`);
      return Object.fromEntries(rows.map((r) => [r.battery_id, r.payload]));
    }
    await sleep(2000);
  }
  log(SVC, 'no persisted baseline found — starting from synthetic defaults');
  return undefined;
}

export async function startProducer() {
  const kafka = createKafka('packtrace-producer');
  const out = new BatchedProducer(kafka, SVC);
  await out.connect();
  const world = new FleetWorld(await loadBaseline());
  const injectMalformed = process.env.INJECT_MALFORMED_TEST === 'true';
  let emitted = 0;
  let malformedSent = 0;

  const publishSwap = (e: RawSwapEvent) => {
    // geofence swaps are keyed by vehicle_id; bay-adjacency snapshots by station_id
    out.publish(TOPICS.rawSwaps, e.event_type === 'GEOFENCE_SWAP' ? e.vehicle_id! : e.station_id, e);
  };

  const maybeMalformed = () => {
    if (!injectMalformed || emitted < 200) return;
    emitted = 0;
    malformedSent++;
    const variants = [
      { vehicle_id: 'EV-2XX', driver_id: 'D-1XX', lat: 0, lon: 0, speed_kmh: 999, heading_deg: 400, event_ts: 'not-a-date', ingested_at: Date.now() },
      { vehicle_id: 'EV-201', lat: 12.95, lon: 77.62 }, // missing required fields
      'garbage-record',
    ];
    out.publish(TOPICS.rawGps, 'malformed', variants[malformedSent % variants.length]);
  };

  // ── 1 Hz telemetry ──
  const timer = setInterval(() => {
    try {
      const now = Date.now();
      const t = world.tick(now);
      t.gps.forEach((g) => out.publish(TOPICS.rawGps, g.vehicle_id, g));
      t.bms.forEach((b) => out.publish(TOPICS.rawBms, b.battery_id, b));
      emitted += t.gps.length + t.bms.length;
      maybeMalformed();
      // periodic geofence swap (~45 s), 30 % arrive late (25–90 s back-dated → out-of-order)
      if (world.tickN % 46 === 18) {
        const lateMs = Math.random() < 0.3 ? Math.round(rnd(25_000, 90_000)) : 0;
        const ev = world.doSwap({ lateMs, now });
        if (ev) { publishSwap(ev); log(SVC, `swap ${ev.battery_inserted} → ${ev.vehicle_id} @ ${ev.station_id}${lateMs ? ` (late ${Math.round(lateMs / 1000)}s)` : ''}`); }
      }
      // bay adjacency snapshots every 15 s for Stretch Join #3
      if (world.tickN % 15 === 0) world.adjacencyUpdates(now).forEach(publishSwap);
    } catch (e) {
      log(SVC, `tick error: ${(e as Error).message}`);
    }
  }, 1000);
  onShutdown(() => clearInterval(timer));

  // ── choreography: the 90-second jury demo, as real injected telemetry ──
  const runScenario = (scenario: string, batteryId: string | null) => {
    const swaps = world.scenario(scenario, batteryId);
    swaps.forEach(publishSwap);
    log(SVC, `scenario ${scenario} → ${batteryId ?? 'default'} (${swaps.length} swap events)`);
  };
  const choreography = () => {
    const steps: [number, string, string | null][] = [
      [0, 'swap', null], [8, 'ooo', null], [20, 'aggressive', 'PK-2047'], [45, 'exonerated', 'PK-2044'], [70, 'contagion', null],
    ];
    steps.forEach(([sec, sc, b]) => setTimeout(() => runScenario(sc, b), sec * 1000));
  };

  // ── Demo Director bridge: poll demo_commands every second ──
  let polling = false;
  const poll = setInterval(async () => {
    if (polling || !getSupabase()) return;
    polling = true;
    try {
      const rows = await sbRun<{ id: number; scenario: string; battery_id: string | null }[]>(SVC, 'poll demo_commands', (sb) =>
        sb.from('demo_commands').select('id,scenario,battery_id').eq('status', 'pending').order('id').limit(10).then((x) => ({ data: x.data as never, error: x.error })), 1);
      for (const cmd of rows ?? []) {
        // atomic claim: only the pod whose UPDATE flips pending → processed owns the command
        const claimed = await sbRun<{ id: number }[]>(SVC, 'claim command', (sb) =>
          sb.from('demo_commands').update({ status: 'processed', processed_at: new Date().toISOString() }).eq('id', cmd.id).eq('status', 'pending').select('id').then((x) => ({ data: x.data as never, error: x.error })), 1);
        if (!claimed?.length) continue;
        try {
          if (cmd.scenario === 'choreography') choreography();
          else runScenario(cmd.scenario, cmd.battery_id);
        } catch (e) {
          log(SVC, `command ${cmd.id} failed: ${(e as Error).message}`);
          await sbRun(SVC, 'mark failed', (sb) => sb.from('demo_commands').update({ status: 'failed' }).eq('id', cmd.id).then((x) => ({ data: x.data as never, error: x.error })), 1);
        }
      }
    } finally {
      polling = false;
    }
  }, 1000);
  onShutdown(() => clearInterval(poll));

  log(SVC, `producing 8 vehicles + 12 batteries @1Hz across ${STATIONS.length} stations${injectMalformed ? ' (malformed injection ON)' : ''}`);
}

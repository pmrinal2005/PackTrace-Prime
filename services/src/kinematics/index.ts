import { BatchedProducer, createKafka, runConsumer } from '../shared/kafka';
import { GROUPS, TOPICS } from '../shared/topics';
import type { DriverKinematics, HarshEvent, KinStats, UiEnvelope, VehiclePos } from '../shared/types';
import { log } from '../shared/util';
import { KinematicsTracker, validateGps } from './logic';

const SVC = 'kinematics';

export async function startKinematics() {
  const kafka = createKafka('packtrace-kinematics');
  const out = new BatchedProducer(kafka, SVC);
  await out.connect();
  const tracker = new KinematicsTracker();
  const stats: KinStats = { raw_total: 0, validated_total: 0, dropped_total: 0 };

  runConsumer({
    kafka,
    service: SVC,
    groupId: GROUPS.kinematics,
    topics: [TOPICS.rawGps],
    onMalformed: () => { stats.raw_total++; stats.dropped_total++; },
    onMessage: ({ value }) => {
      stats.raw_total++;
      const g = validateGps(value);
      if (!g) {
        stats.dropped_total++; // stateless schema validation: drop, count, carry on
        if (stats.dropped_total % 10 === 1) log(SVC, `dropped invalid GPS record (#${stats.dropped_total})`);
        return;
      }
      stats.validated_total++;
      const d = tracker.step(g);
      const rec: DriverKinematics & { scenario_marker?: string } = {
        vehicle_id: g.vehicle_id,
        driver_id: g.driver_id,
        battery_id: g.battery_id,
        lat: g.lat,
        lon: g.lon,
        speed: g.speed_kmh,
        heading: g.heading_deg,
        accel_kmh_s: d.accel_kmh_s,
        heading_rate_dps: d.heading_rate_dps,
        speed_spike_score: d.speed_spike_score,
        harsh_event: d.harsh,
        event_ts: g.event_ts,
        ingested_at: g.ingested_at,
        pipeline_stage_ts: Date.now(),
        stats: { ...stats },
      };
      if (g.scenario_marker) rec.scenario_marker = g.scenario_marker;
      out.publish(TOPICS.kinematics, g.vehicle_id, rec);

      const pos: VehiclePos = { vehicle_id: g.vehicle_id, lat: g.lat, lon: g.lon, speed: Math.round(g.speed_kmh), heading: Math.round(g.heading_deg), battery_id: g.battery_id, driver_id: g.driver_id };
      const posEv: UiEnvelope = { topic: 'pos', entity_id: g.vehicle_id, data: pos };
      out.publish(TOPICS.ui, g.vehicle_id, posEv);
      if (d.harsh) {
        const h: HarshEvent = { id: d.harsh.id, battery_id: g.battery_id, vehicle_id: g.vehicle_id, driver_id: g.driver_id, ts: Date.parse(g.event_ts), severity: d.harsh.severity };
        const hEv: UiEnvelope = { topic: 'harsh', entity_id: g.vehicle_id, data: h };
        out.publish(TOPICS.ui, g.vehicle_id, hEv);
      }
    },
  });
  log(SVC, 'ready');
}

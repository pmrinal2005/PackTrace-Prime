import { BatchedProducer, assertPrefix, createKafka, onShutdown, runConsumer } from '../shared/kafka';
import { getSupabase, sbRun } from '../shared/supabase';
import { GROUPS, TOPICS } from '../shared/topics';
import type { CustodyState, DriverKinematics, UiEnvelope, VerdictNote } from '../shared/types';
import { log } from '../shared/util';
import { AttributionEngine } from './logic';
import { llmConfigured, refineNarrative } from './llm';

const SVC = 'attribution';

export async function startAttribution() {
  const kafka = createKafka('packtrace-attribution');
  const out = new BatchedProducer(kafka, SVC);
  await out.connect();
  const contagion = (process.env.ENABLE_STRETCH_CONTAGION ?? 'true').toLowerCase() !== 'false';
  const dedicated = process.env.CONTAGION_DEDICATED_TOPIC ? assertPrefix(process.env.CONTAGION_DEDICATED_TOPIC, 'topic') : null;
  const engine = new AttributionEngine({ contagion });

  // optional warm start: recent harsh events so the 10-min custody window is populated immediately
  if (getSupabase()) {
    const since = Date.now() - 3600_000;
    const rows = await sbRun<{ vehicle_id: string; ts_ms: number; severity: number }[]>(SVC, 'restore harsh', (sb) =>
      sb.from('harsh_events').select('vehicle_id,ts_ms,severity').gte('ts_ms', since).limit(1500).then((x) => ({ data: x.data as never, error: x.error })), 2);
    if (rows?.length) { engine.seedHarsh(rows.map((r) => ({ vehicle_id: r.vehicle_id, ts: Number(r.ts_ms), severity: r.severity }))); log(SVC, `seeded ${rows.length} recent harsh events`); }
  }

  const ui = (env: UiEnvelope) => out.publish(TOPICS.ui, env.entity_id, env);
  const publishNote = (note: VerdictNote) => out.publish(TOPICS.notes, note.battery_id, note);

  const consumer = runConsumer({
    kafka,
    service: SVC,
    groupId: GROUPS.attribution,
    topics: [TOPICS.custody, TOPICS.kinematics],
    onMessage: ({ topic, value }) => {
      if (topic === TOPICS.kinematics) return engine.onKin(value as DriverKinematics);
      const cs = value as CustodyState;
      if (!cs?.bms || !cs.battery_id) return;
      const r = engine.onCustody(cs);
      out.publish(TOPICS.passport, cs.battery_id, r.passport);
      r.alerts.forEach((a) => out.publish(TOPICS.alerts, a.battery_id, a));
      r.segments.forEach((s) => ui({ topic: 'segment', entity_id: s.battery_id, data: s }));
      for (const d of r.notes) {
        if (llmConfigured()) {
          // non-blocking: refine within 2 s, otherwise the deterministic narrative is published instead
          void refineNarrative(d.note.narrative, d.note.evidence).then((text) => publishNote({ ...d.note, narrative: text }));
        } else publishNote(d.note);
      }
      if (r.passport.docked_station_id) {
        for (const c of engine.contagion(r.passport.docked_station_id)) {
          out.publish(TOPICS.alerts, c.alert.battery_id, c.alert);
          if (dedicated) out.publish(dedicated, c.alert.station_id ?? c.alert.battery_id, c.alert);
          publishNote(c.note);
          log(SVC, `CONTAGION_RISK at ${c.alert.station_id}: ${c.alert.battery_id} dT/dt ${c.alert.thermal_derivative}`);
        }
      }
    },
  });

  // measured PipelineStats every 2 s
  const t = setInterval(() => {
    const stats = engine.pipelineStats(Date.now(), consumer.lag());
    ui({ topic: 'pipeline', entity_id: 'pipeline', data: stats });
  }, 2000);
  onShutdown(() => clearInterval(t));
  log(SVC, `ready · stretch contagion ${contagion ? 'ENABLED' : 'disabled'} · LLM ${llmConfigured() ? 'on' : 'off (deterministic narratives)'}`);
}

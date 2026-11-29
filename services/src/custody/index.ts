import { BatchedProducer, createKafka, runConsumer } from '../shared/kafka';
import { getSupabase, sbRun } from '../shared/supabase';
import { GROUPS, TOPICS } from '../shared/topics';
import type { BatteryPassport, CustodySegment, DriverKinematics, RawBmsTelemetry, RawSwapEvent, UiEnvelope } from '../shared/types';
import { log } from '../shared/util';
import { CustodyEngine } from './logic';

const SVC = 'custody';

export async function startCustody() {
  const kafka = createKafka('packtrace-custody');
  const out = new BatchedProducer(kafka, SVC);
  await out.connect();
  const engine = new CustodyEngine();

  // restore custody tables so a pod restart never wipes history or counters
  if (getSupabase()) {
    const [passports, segs] = await Promise.all([
      sbRun<{ payload: BatteryPassport }[]>(SVC, 'restore passports', (sb) => sb.from('battery_passports').select('payload').then((x) => ({ data: x.data as never, error: x.error }))),
      sbRun<{ payload: CustodySegment }[]>(SVC, 'restore segments', (sb) => sb.from('custody_segments').select('payload,end_ts').order('start_ts', { ascending: false }).limit(400).then((x) => ({ data: x.data as never, error: x.error }))),
    ]);
    if (passports?.length) {
      engine.restore(passports.map((r) => r.payload), (segs ?? []).map((r) => r.payload));
      log(SVC, `restored ${passports.length} passports + ${segs?.length ?? 0} segments from Supabase`);
    }
  } else log(SVC, 'Supabase not configured — starting with empty custody tables');

  const ui = (env: UiEnvelope, key: string) => out.publish(TOPICS.ui, key, env);

  runConsumer({
    kafka,
    service: SVC,
    groupId: GROUPS.custody,
    topics: [TOPICS.rawBms, TOPICS.rawSwaps, TOPICS.kinematics],
    onMessage: ({ topic, value }) => {
      if (topic === TOPICS.rawBms) {
        const st = engine.onBms(value as RawBmsTelemetry);
        if (st) out.publish(TOPICS.custody, st.battery_id, st);
      } else if (topic === TOPICS.kinematics) {
        engine.onKin(value as DriverKinematics);
      } else if (topic === TOPICS.rawSwaps) {
        const r = engine.onSwap(value as RawSwapEvent);
        if (r.swap) {
          ui({ topic: 'swap', entity_id: r.swap.battery_inserted, data: r.swap }, r.swap.battery_inserted);
          for (const u of r.updates) ui({ topic: 'segment', entity_id: u.battery_id, data: u }, u.battery_id);
          log(SVC, `re-keyed ${r.swap.battery_inserted} → ${r.swap.vehicle_id} @ ${r.swap.station_id}${r.late ? ` (late ${Math.round(r.swap.late_by_ms / 1000)}s, re-slotted)` : ''} · carried ${r.swap.carried_counters?.cycles} cycles`);
        } else if (r.dropped) log(SVC, 'swap dropped (invalid or beyond 120 s lateness → needs batch reconciliation)');
      }
    },
  });
  log(SVC, 'ready');
}

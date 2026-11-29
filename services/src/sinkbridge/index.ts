import { createKafka, onShutdown, runConsumer } from '../shared/kafka';
import { seedIfEmpty, segmentKey, swapKey, pruneOnce } from '../shared/seeder';
import { supabasePreflight } from '../shared/preflight';
import { getSupabase, insertRows, sbRun, upsertRows } from '../shared/supabase';
import { GROUPS, TOPICS } from '../shared/topics';
import type { BatteryPassport, CustodySegment, HarshEvent, PipelineStats, SegmentUpdate, StreamEvent, SwapEvent, ThermalAlert, UiEnvelope, VehiclePos, VerdictNote } from '../shared/types';
import { log, sleep } from '../shared/util';

const SVC = 'sinkbridge';
const FLUSH_MS = 250;
const PASSPORT_DB_MS = 1000;
const PASSPORT_LOG_MS = 2000;
const POS_MS = 1500;
const THERMAL_MS = Number(process.env.THERMAL_SAMPLE_MS ?? 5000);
const SOH_MS = 5 * 60_000;

export async function startSinkbridge() {
  // ORDER MATTERS: Supabase preflight + baseline seed run BEFORE any Kafka client is created. Previously `createKafka()` came first
  // and threw on a missing/misnamed KAFKA_* var, so the process never reached the seed → Supabase stayed empty and the dashboard
  // fell back to the (frozen) simulator with no clue why. Now the dashboard gets real baseline data even while Kafka is still being wired.
  if (getSupabase()) {
    await supabasePreflight(SVC); // loud, actionable log lines if the key is wrong or GRANTs are missing (never throws)
    // idempotent: seeds the 14-day baseline only when battery_passports is empty; throws (→ retry) if it cannot read/verify the write
    for (let i = 0; i < 6; i++) {
      try { await seedIfEmpty(); break; } catch (e) { log(SVC, `seed attempt ${i + 1}/6 failed: ${(e as Error).message}`); await sleep(3000 * (i + 1)); }
    }
  } else log(SVC, 'WARNING: Supabase is not configured — consumed events will be dropped');

  const kafka = createKafka('packtrace-sinkbridge'); // throws with a clear message if KAFKA_BROKERS / KAFKA_PASSWORD are missing (index.ts retries with backoff)

  // custody-segment cache (merge partial updates from custody + attribution)
  const segCache = new Map<string, CustodySegment>();
  const rows = await sbRun<{ payload: CustodySegment }[]>(SVC, 'load segments', (sb) => sb.from('custody_segments').select('payload').order('start_ts', { ascending: false }).limit(500).then((x) => ({ data: x.data as never, error: x.error })));
  rows?.forEach((r) => segCache.set(segmentKey(r.payload), r.payload));

  const passports = new Map<string, BatteryPassport>();
  const lastPassportDb = new Map<string, number>();
  const lastPassportLog = new Map<string, number>();
  const lastThermal = new Map<string, number>();
  const lastSoh = new Map<string, number>();
  const lastPos = new Map<string, number>();
  const positions = new Map<string, VehiclePos>();
  const dirtySegs = new Set<string>();
  let alerts: ThermalAlert[] = [];
  let notes: VerdictNote[] = [];
  let swaps: SwapEvent[] = [];
  let harsh: HarshEvent[] = [];
  let thermal: { battery_id: string; ts_ms: number; temp: number; dtdt: number }[] = [];
  let sohRows: { battery_id: string; ts_ms: number; soh: number }[] = [];
  let pipeline: PipelineStats | null = null;
  let logRows: { topic: string; payload: StreamEvent }[] = [];
  let consumed = 0;

  const logEv = (ev: StreamEvent) => logRows.push({ topic: ev.topic, payload: ev });

  runConsumer({
    kafka,
    service: SVC,
    groupId: GROUPS.sinkbridge,
    topics: [TOPICS.passport, TOPICS.alerts, TOPICS.notes, TOPICS.ui],
    onMessage: ({ topic, value }) => {
      consumed++;
      const now = Date.now();
      if (topic === TOPICS.passport) {
        const p = value as BatteryPassport;
        if (!p?.battery_id) return;
        passports.set(p.battery_id, p);
        if (now - (lastPassportLog.get(p.battery_id) ?? 0) >= PASSPORT_LOG_MS) { lastPassportLog.set(p.battery_id, now); logEv({ topic: 'passport', data: p }); }
        if (now - (lastThermal.get(p.battery_id) ?? 0) >= THERMAL_MS) { lastThermal.set(p.battery_id, now); thermal.push({ battery_id: p.battery_id, ts_ms: now, temp: p.pack_temp_c, dtdt: p.thermal_derivative_c_per_min }); }
        if (now - (lastSoh.get(p.battery_id) ?? 0) >= SOH_MS) { lastSoh.set(p.battery_id, now); sohRows.push({ battery_id: p.battery_id, ts_ms: now, soh: p.soh }); }
      } else if (topic === TOPICS.alerts) {
        const a = value as ThermalAlert;
        if (!a?.alert_id) return;
        alerts.push(a);
        logEv({ topic: 'alert', data: a });
      } else if (topic === TOPICS.notes) {
        const n = value as VerdictNote;
        if (!n?.note_id) return;
        notes.push(n);
        logEv({ topic: 'note', data: n });
      } else if (topic === TOPICS.ui) {
        const u = value as UiEnvelope;
        if (!u?.topic) return;
        switch (u.topic) {
          case 'pos':
            positions.set(u.data.vehicle_id, u.data);
            if (now - (lastPos.get(u.data.vehicle_id) ?? 0) >= POS_MS) { lastPos.set(u.data.vehicle_id, now); logEv({ topic: 'pos', data: u.data }); }
            break;
          case 'harsh':
            harsh.push(u.data);
            logEv({ topic: 'harsh', data: u.data });
            break;
          case 'swap':
            swaps.push(u.data);
            logEv({ topic: 'swap', data: u.data });
            break;
          case 'segment': {
            const upd = u.data as SegmentUpdate;
            const key = segmentKey(upd);
            const cur = segCache.get(key) ?? ({ battery_id: upd.battery_id, vehicle_id: '', driver_id: '', start: upd.start, soh_delta: 0, avg_temp: 0, harsh_events: 0, verdict: 'NOMINAL' } as CustodySegment);
            segCache.set(key, { ...cur, ...upd });
            dirtySegs.add(key);
            logEv({ topic: 'segment', data: upd as CustodySegment });
            break;
          }
          case 'pipeline':
            pipeline = u.data;
            logEv({ topic: 'pipeline', data: u.data });
            break;
        }
      }
    },
  });

  let flushing = false;
  const flush = async () => {
    if (flushing || !getSupabase()) return;
    flushing = true;
    try {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      // passports: latest per battery, at most 1 write/s each
      const pRows: object[] = [];
      for (const [id, p] of passports) {
        if (now - (lastPassportDb.get(id) ?? 0) < PASSPORT_DB_MS) continue;
        lastPassportDb.set(id, now);
        pRows.push({ battery_id: id, payload: p, verdict_status: p.verdict.status, risk: p.risk, updated_at: nowIso });
        passports.delete(id);
      }
      const posRows = [...positions.values()].map((v) => ({ vehicle_id: v.vehicle_id, payload: v, updated_at: nowIso }));
      positions.clear();
      const segRows = [...dirtySegs].map((k) => segCache.get(k)!).map((s) => ({ segment_key: segmentKey(s), battery_id: s.battery_id, vehicle_id: s.vehicle_id, driver_id: s.driver_id, start_ts: s.start, end_ts: s.end ?? null, payload: s }));
      dirtySegs.clear();
      const a = alerts, n = notes, s = swaps, h = harsh, t = thermal, so = sohRows, lg = logRows, pl = pipeline;
      alerts = []; notes = []; swaps = []; harsh = []; thermal = []; sohRows = []; logRows = []; pipeline = null;

      await Promise.all([
        upsertRows(SVC, 'battery_passports', pRows, 'battery_id'),
        upsertRows(SVC, 'vehicle_positions', posRows, 'vehicle_id'),
        upsertRows(SVC, 'custody_segments', segRows, 'segment_key'),
        // alerts/swaps/harsh are immutable → DO NOTHING on conflict, which preserves acked/escalated flags
        upsertRows(SVC, 'thermal_alerts', a.map((x) => ({ alert_id: x.alert_id, battery_id: x.battery_id, severity: x.severity, type: x.type, acked: false, escalated: false, ts: x.ts, payload: x })), 'alert_id', true),
        upsertRows(SVC, 'verdict_notes', n.map((x) => ({ note_id: x.note_id, battery_id: x.battery_id, status: x.status, ts: x.ts, payload: x })), 'note_id', true),
        upsertRows(SVC, 'swap_events', s.map((x) => ({ swap_key: swapKey(x), swap_ts: x.swap_ts, late_by_ms: Math.round(x.late_by_ms), payload: x })), 'swap_key', true),
        upsertRows(SVC, 'harsh_events', h.map((x) => ({ id: x.id, battery_id: x.battery_id, vehicle_id: x.vehicle_id, driver_id: x.driver_id, ts_ms: x.ts, severity: x.severity })), 'id', true),
        insertRows(SVC, 'thermal_history', t),
        insertRows(SVC, 'soh_history', so),
        pl ? upsertRows(SVC, 'pipeline_stats', [{ id: 'latest', payload: pl, updated_at: nowIso }], 'id') : Promise.resolve(true),
      ]);
      // the SSE bridge frames go last, so a client never sees an event before its row is queryable
      await insertRows(SVC, 'live_event_log', lg);
    } catch (e) {
      log(SVC, `flush error: ${(e as Error).message}`);
    } finally {
      flushing = false;
    }
  };
  const ft = setInterval(() => void flush(), FLUSH_MS);
  const pt = setInterval(() => void pruneOnce().catch((e) => log(SVC, `prune error: ${(e as Error).message}`)), 60_000);
  const st = setInterval(() => log(SVC, `consumed ${consumed} msgs`), 60_000);
  onShutdown(async () => { clearInterval(ft); clearInterval(pt); clearInterval(st); await flush(); });
  log(SVC, 'ready');
}

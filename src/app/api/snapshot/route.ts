import { NextResponse } from 'next/server';
import { createSim } from '@/lib/mock';
import { diagnose, keyRole, liveSupabase } from '@/lib/supabase-server';
import type { BatteryPassport, CustodySegment, HarshEvent, HistoryPoint, PipelineStats, Snapshot, SohPoint, SwapEvent, ThermalAlert, VehiclePos, VerdictNote } from '@/lib/types';

export const dynamic = 'force-dynamic';

const H = 3600_000;
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

/**
 * Simulator snapshot used ONLY when live data is unavailable. It is always labelled:
 *   X-PackTrace-Source: fallback-sim    → live read worked but the DB is empty (first boot, sink not seeded yet)
 *   X-PackTrace-Source: fallback-error  → live read FAILED (wrong key / missing GRANTs / schema / network)
 *   X-PackTrace-Reason: <diagnosis code> → see /api/health for the human-readable hint
 * The client shows a banner for both and keeps retrying, so the dashboard heals itself once the cause is fixed.
 */
const fallback = (source: 'fallback-sim' | 'fallback-error', reason = 'EMPTY_DB') =>
  NextResponse.json(createSim().snapshot(), { headers: { ...NO_STORE, 'X-PackTrace-Source': source, 'X-PackTrace-Reason': reason } });

export async function GET() {
  // mock mode (default) or Supabase unconfigured → today's behaviour, untouched
  const sb = liveSupabase();
  if (!sb) return NextResponse.json(createSim().snapshot(), { headers: { ...NO_STORE, 'X-PackTrace-Source': 'mock' } });

  try {
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const [pass, veh, seg, harsh, alerts, notes, swaps, pipe, op, latest, thermal, soh] = await Promise.all([
      sb.from('battery_passports').select('payload'),
      sb.from('vehicle_positions').select('payload'),
      sb.from('custody_segments').select('payload,end_ts').gte('start_ts', iso(now - 15 * 24 * H)).order('start_ts', { ascending: true }).limit(1000),
      sb.from('harsh_events').select('id,battery_id,vehicle_id,driver_id,ts_ms,severity').order('ts_ms', { ascending: false }).limit(1500),
      sb.from('thermal_alerts').select('payload,acked,escalated').order('ts', { ascending: false }).limit(100),
      sb.from('verdict_notes').select('payload').order('ts', { ascending: false }).limit(140),
      sb.from('swap_events').select('payload').order('swap_ts', { ascending: false }).limit(60),
      sb.from('pipeline_stats').select('payload').eq('id', 'latest').maybeSingle(),
      sb.from('operator_state').select('entity_id,pinned,flagged'),
      sb.from('live_event_log').select('id').order('id', { ascending: false }).limit(1),
      sb.rpc('packtrace_thermal_history', { p_since_ms: now - 7 * 24 * H, p_bucket_ms: 15 * 60_000 }),
      sb.rpc('packtrace_soh_history', { p_since_ms: now - 14 * 24 * H, p_bucket_ms: 3 * H }),
    ]);

    // a failed core read is NOT the same as an empty DB — surface it instead of silently masking it
    const failed = [pass, veh, seg, alerts, notes, swaps, pipe, latest].find((r) => r.error);
    if (failed?.error) {
      const d = diagnose(failed.error as { message?: string; code?: string }, keyRole());
      console.error(`[snapshot] live read failed (${d.code}): ${failed.error.message} — ${d.hint}`);
      return fallback('fallback-error', d.code);
    }
    const batteries = (pass.data ?? []).map((r) => r.payload as BatteryPassport);
    if (!batteries.length) {
      console.warn('[snapshot] battery_passports is empty — packtracesinkbridge has not seeded/written yet; serving labelled simulator snapshot');
      return fallback('fallback-sim', 'EMPTY_DB'); // very first boot: sinkbridge has not seeded yet
    }

    let history = (thermal.data ?? {}) as Record<string, HistoryPoint[]>;
    let sohMap = (soh.data ?? {}) as Record<string, SohPoint[]>;
    if (thermal.error || !Object.keys(history).length) {
      // RPC missing (migration not fully applied) → bounded raw fallback
      const raw = await sb.from('thermal_history').select('battery_id,ts_ms,temp,dtdt').gte('ts_ms', now - 7 * 24 * H).order('ts_ms', { ascending: true }).limit(1000);
      history = {};
      (raw.data ?? []).forEach((r) => (history[r.battery_id] ??= []).push({ ts: Number(r.ts_ms), temp: r.temp, dtdt: r.dtdt }));
    }
    if (soh.error || !Object.keys(sohMap).length) {
      const raw = await sb.from('soh_history').select('battery_id,ts_ms,soh').order('ts_ms', { ascending: true }).limit(1000);
      sohMap = {};
      (raw.data ?? []).forEach((r) => (sohMap[r.battery_id] ??= []).push({ ts: Number(r.ts_ms), soh: r.soh }));
    }

    const alertRows = alerts.data ?? [];
    const snapshot: Snapshot = {
      batteries,
      vehicles: (veh.data ?? []).map((r) => r.payload as VehiclePos),
      segments: (seg.data ?? []).map((r) => ({ ...(r.payload as CustodySegment), end: r.end_ts ? new Date(r.end_ts as string).toISOString() : undefined })),
      harsh: (harsh.data ?? []).map((r) => ({ id: r.id, battery_id: r.battery_id, vehicle_id: r.vehicle_id, driver_id: r.driver_id, ts: Number(r.ts_ms), severity: r.severity }) as HarshEvent).reverse(),
      history,
      soh: sohMap,
      alerts: alertRows.map((r) => ({ ...(r.payload as ThermalAlert), acked: !!r.acked })),
      notes: (notes.data ?? []).map((r) => r.payload as VerdictNote),
      swaps: (swaps.data ?? []).map((r) => r.payload as SwapEvent).reverse(),
      pipeline: (pipe.data?.payload as PipelineStats | undefined) ?? { events_per_sec: 0, p95_latency_ms: 0, consumer_lag: 0, nodes: ['ingest', 'validate', 'join1', 'join2', 'cep', 'sinks'].map((id) => ({ id, eps: 0, lag: 0 })) },
      pinned: (op.data ?? []).filter((r) => r.pinned).map((r) => r.entity_id),
      flagged: (op.data ?? []).filter((r) => r.flagged).map((r) => r.entity_id),
      escalated: alertRows.filter((r) => r.escalated).map((r) => (r.payload as ThermalAlert).alert_id),
      latestEventId: Number(latest.data?.[0]?.id ?? 0),
    };
    return NextResponse.json(snapshot, { headers: { ...NO_STORE, 'X-PackTrace-Source': 'supabase', 'X-PackTrace-Reason': 'OK' } });
  } catch (e) {
    const d = diagnose({ message: (e as Error).message }, keyRole());
    console.error(`[snapshot] live read threw (${d.code}): ${(e as Error).message}`);
    return fallback('fallback-error', d.code);
  }
}

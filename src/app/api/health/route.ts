import { NextResponse } from 'next/server';
import { CONDENSE_TOPOLOGY, getServerSupabase, isMockMode } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const withTimeout = <T,>(p: PromiseLike<T>, ms = 3000) => Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** Always HTTP 200 while the API process is alive; Supabase / pipeline health is reported in the body. */
export async function GET() {
  const mock = isMockMode();
  const sb = getServerSupabase();
  const body: Record<string, unknown> = {
    ok: true,
    mode: mock ? 'mock' : 'live',
    supabase: { configured: !!sb, status: sb ? 'unknown' : 'unconfigured' },
    pipeline_stats_age_ms: null,
    active_batteries: null,
    latest_event_id: null,
    topology: CONDENSE_TOPOLOGY,
    ts: new Date().toISOString(),
  };
  if (!sb || mock) {
    if (mock) body.note = 'NEXT_PUBLIC_MOCK is not "0": the in-browser simulator is serving the dashboard.';
    return NextResponse.json(body);
  }
  try {
    const t0 = Date.now();
    const [ps, bp, ev] = await withTimeout(
      Promise.all([
        sb.from('pipeline_stats').select('updated_at').eq('id', 'latest').maybeSingle(),
        sb.from('battery_passports').select('battery_id', { count: 'exact', head: true }),
        sb.from('live_event_log').select('id').order('id', { ascending: false }).limit(1),
      ]),
    );
    const err = ps.error ?? bp.error ?? ev.error;
    body.supabase = { configured: true, status: err ? 'error' : 'connected', latency_ms: Date.now() - t0, ...(err ? { error: err.message } : {}) };
    body.pipeline_stats_age_ms = ps.data?.updated_at ? Date.now() - Date.parse(ps.data.updated_at as string) : null;
    body.active_batteries = bp.count ?? 0;
    body.latest_event_id = ev.data?.[0]?.id ?? null;
  } catch (e) {
    body.supabase = { configured: true, status: 'error', error: (e as Error).message };
  }
  return NextResponse.json(body);
}

import { NextResponse } from 'next/server';
import { CONDENSE_TOPOLOGY, diagnose, getServerSupabase, isMockMode, isPrivilegedKey, keyRole, urlCheck } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const withTimeout = <T,>(p: PromiseLike<T>, ms = 4000) => Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const FLOWING_MS = 30_000;

/**
 * Always HTTP 200 while the API process is alive (the platform probe must not flap);
 * Supabase / pipeline health is reported in the body so a wrong key, missing GRANTs or a stalled
 * Condense sink are visible in one request instead of presenting as a silently frozen dashboard.
 */
export async function GET() {
  const mock = isMockMode();
  const sb = getServerSupabase();
  const role = keyRole();
  const url = urlCheck();
  const body: Record<string, unknown> = {
    ok: true,
    mode: mock ? 'mock' : 'live',
    status: 'unknown',
    supabase: { configured: !!sb, status: sb ? 'unknown' : 'unconfigured' },
    key: { role, privileged: isPrivilegedKey(role), url_host: url.host || null, problems: url.problems },
    pipeline: 'unknown',
    pipeline_stats_age_ms: null,
    latest_event_age_ms: null,
    active_batteries: null,
    latest_event_id: null,
    topology: CONDENSE_TOPOLOGY,
    ts: new Date().toISOString(),
  };
  if (!sb || mock) {
    if (mock) body.note = 'NEXT_PUBLIC_MOCK is not "0": the in-browser simulator is serving the dashboard.';
    else body.diagnosis = diagnose(null, 'missing');
    body.status = mock ? 'mock' : 'degraded';
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    const t0 = Date.now();
    const [ps, bp, ev] = await withTimeout(
      Promise.all([
        sb.from('pipeline_stats').select('updated_at').eq('id', 'latest').maybeSingle(),
        sb.from('battery_passports').select('battery_id', { count: 'exact', head: true }),
        sb.from('live_event_log').select('id,created_at').order('id', { ascending: false }).limit(1),
      ]),
    );
    const err = ps.error ?? bp.error ?? ev.error;
    const diag = diagnose(err, role);
    body.supabase = { configured: true, status: err ? 'error' : 'connected', latency_ms: Date.now() - t0, ...(err ? { error: err.message, error_code: (err as { code?: string }).code ?? null } : {}) };
    body.pipeline_stats_age_ms = ps.data?.updated_at ? Date.now() - Date.parse(ps.data.updated_at as string) : null;
    body.active_batteries = bp.count ?? 0;
    const last = ev.data?.[0] as { id: number; created_at: string } | undefined;
    body.latest_event_id = last?.id ?? null;
    body.latest_event_age_ms = last?.created_at ? Date.now() - Date.parse(last.created_at) : null;

    // diagnosis: key / URL problems first (they explain everything else), then DB errors, then pipeline liveness
    if (!err && url.problems.length) body.diagnosis = { code: 'BAD_URL_OR_KEY', hint: url.problems.join('; ') };
    else if (err) body.diagnosis = diag;
    else if (!isPrivilegedKey(role)) body.diagnosis = { code: 'WRONG_KEY_ANON', hint: 'Reads succeed but the key is not a service key — writes from Condense would fail. Use the service_role/secret key.' };

    if (err) body.pipeline = 'unreachable';
    else if (!body.active_batteries) body.pipeline = 'empty'; // nobody has written (or seeded) yet
    else {
      const age = Math.min((body.latest_event_age_ms as number | null) ?? Infinity, (body.pipeline_stats_age_ms as number | null) ?? Infinity);
      body.pipeline = age <= FLOWING_MS ? 'flowing' : 'stalled';
      if (body.pipeline === 'stalled' && !body.diagnosis)
        body.diagnosis = { code: 'UNKNOWN', hint: `Supabase is readable but no new events for ${Math.round(age / 1000)}s — check Condense apps (packtracesinkbridge logs, consumer lag on swapstate_cg_sinkbridge, producer running).` };
    }
    if (!err && body.pipeline === 'empty' && !body.diagnosis)
      body.diagnosis = { code: 'UNKNOWN', hint: 'Supabase is readable but empty — packtracesinkbridge has not seeded/written yet (check its logs and that it has SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY).' };
    body.status = body.pipeline === 'flowing' && !body.diagnosis ? 'healthy' : 'degraded';
  } catch (e) {
    body.supabase = { configured: true, status: 'error', error: (e as Error).message };
    body.diagnosis = diagnose({ message: (e as Error).message }, role);
    body.pipeline = 'unreachable';
    body.status = 'degraded';
  }
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}

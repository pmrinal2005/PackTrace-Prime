import { getSupabase } from './supabase';
import { log } from './util';

export type KeyRole = 'service_role' | 'anon' | 'sb_secret' | 'sb_publishable' | 'unknown' | 'missing';

/** Role of the key in SUPABASE_SERVICE_ROLE_KEY (never logs the key itself). */
export function keyRole(key: string | undefined = process.env.SUPABASE_SERVICE_ROLE_KEY): KeyRole {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'sb_publishable';
  try {
    const role = (JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')) as { role?: string }).role;
    return role === 'service_role' ? 'service_role' : role === 'anon' ? 'anon' : 'unknown';
  } catch {
    return 'unknown';
  }
}

function hint(role: KeyRole, message: string, code?: string): string {
  const m = message.toLowerCase();
  if (role === 'anon' || role === 'sb_publishable') return 'SUPABASE_SERVICE_ROLE_KEY is the PUBLIC/anon key. Paste the service_role (secret) key from Supabase → Settings → API, then restart this app.';
  if (code === '42501' || m.includes('permission denied')) return 'service key is valid but tables lack GRANTs for service_role (Supabase stopped auto-granting new public tables on 2026-10-30). Run supabase/migrations/002_service_role_grants.sql in the SQL editor.';
  if (code === '42P01' || code === 'PGRST205' || m.includes('does not exist') || m.includes('schema cache')) return 'tables not found — run supabase/migrations/001_packtrace_schema.sql then 002_service_role_grants.sql.';
  if (m.includes('invalid api key') || m.includes('jwt')) return 'Supabase rejected the key (typo / truncated / other project).';
  if (m.includes('fetch failed') || m.includes('enotfound')) return 'cannot reach SUPABASE_URL — check the project URL and that the project is not paused.';
  return message;
}

/**
 * Startup self-test for services that talk to Supabase. Reads AND writes (a throw-away `operator_state` row) so a wrong key
 * or missing GRANTs are reported in the FIRST log lines with the exact fix, instead of surfacing later as silent data loss.
 * Never throws; returns true when Supabase is fully usable.
 */
export async function supabasePreflight(service: string): Promise<boolean> {
  const sb = getSupabase();
  const role = keyRole();
  if (!sb) {
    log(service, 'PREFLIGHT FAIL: SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY not set — events will NOT reach the dashboard');
    return false;
  }
  log(service, `preflight: supabase key role = ${role}`);
  if (role === 'anon' || role === 'sb_publishable') log(service, `PREFLIGHT FAIL: ${hint(role, '')}`);
  try {
    const probe = '__preflight__';
    const checks: [string, PromiseLike<{ error: { message: string; code?: string } | null }>][] = [
      ['read battery_passports', sb.from('battery_passports').select('battery_id', { head: true, count: 'exact' })],
      ['read live_event_log', sb.from('live_event_log').select('id').limit(1)],
      ['write operator_state', sb.from('operator_state').upsert({ entity_id: probe, pinned: false, flagged: false }, { onConflict: 'entity_id' })],
    ];
    let ok = true;
    for (const [label, q] of checks) {
      const { error } = await q;
      if (error) {
        ok = false;
        log(service, `PREFLIGHT FAIL (${label}): ${error.message} → ${hint(role, error.message, error.code)}`);
      }
    }
    if (ok) {
      await sb.from('operator_state').delete().eq('entity_id', probe);
      log(service, 'preflight OK: Supabase reachable, readable and writable');
    }
    return ok;
  } catch (e) {
    log(service, `PREFLIGHT FAIL: ${(e as Error).message} → ${hint(role, (e as Error).message)}`);
    return false;
  }
}

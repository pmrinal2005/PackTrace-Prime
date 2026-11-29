import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** true unless NEXT_PUBLIC_MOCK === '0' (mock simulator is the zero-risk default) */
export const isMockMode = () => process.env.NEXT_PUBLIC_MOCK !== '0';

let cached: SupabaseClient | null | undefined;

/**
 * Env resolution. Canonical names are SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Common alternates are accepted so a
 * slightly different name in the Vercel dashboard ("secret key", NEXT_PUBLIC_SUPABASE_URL) cannot silently disable the pipeline.
 * NEVER put the secret key under a NEXT_PUBLIC_* name — only the URL alias may be public.
 */
export const supabaseUrlEnv = () => process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || undefined;
export const supabaseKeyEnv = () => process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_KEY || undefined;

/**
 * Server-only Supabase client (service-role key — NEVER import from client components).
 * Returns null when env vars are absent so builds / static analysis never fail.
 */
export function getServerSupabase(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const url = supabaseUrlEnv();
  const key = supabaseKeyEnv();
  cached = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (i, init) => fetch(i, { ...init, cache: 'no-store' }) } }) : null;
  return cached;
}

/** live pipeline is usable only when mock mode is off AND Supabase is configured */
export function liveSupabase(): SupabaseClient | null {
  return isMockMode() ? null : getServerSupabase();
}

export type KeyRole = 'service_role' | 'anon' | 'sb_secret' | 'sb_publishable' | 'unknown' | 'missing';

function jwtPayload(key: string): Record<string, unknown> | null {
  const part = key.split('.')[1];
  if (!part) return null;
  try { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>; } catch { return null; }
}

/**
 * Which kind of Supabase key is in SUPABASE_SERVICE_ROLE_KEY? Only the ROLE is ever reported (never the key).
 * Legacy keys are JWTs (`role` claim); new-style keys are `sb_secret_…` (server) / `sb_publishable_…` (public).
 */
export function keyRole(key: string | undefined = supabaseKeyEnv()): KeyRole {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'sb_publishable';
  const role = jwtPayload(key)?.role;
  return role === 'service_role' ? 'service_role' : role === 'anon' ? 'anon' : 'unknown';
}

export const isPrivilegedKey = (r: KeyRole) => r === 'service_role' || r === 'sb_secret';

/** Sanity-check SUPABASE_URL and (for JWT keys) that the key was minted for the same project. */
export function urlCheck(url = supabaseUrlEnv(), key = supabaseKeyEnv()) {
  const problems: string[] = [];
  let host = '';
  try { host = new URL(url ?? '').host; } catch { problems.push('SUPABASE_URL is not a valid URL'); }
  if (url && /postgres(ql)?:\/\//i.test(url)) problems.push('SUPABASE_URL must be the https project URL, not a Postgres connection string');
  if (url && /\/(rest|auth)\/v1|\/dashboard/i.test(url)) problems.push('SUPABASE_URL must be the bare project URL (https://<ref>.supabase.co) without a path');
  const ref = key && !key.startsWith('sb_') ? jwtPayload(key)?.ref : undefined;
  if (typeof ref === 'string' && host.endsWith('.supabase.co') && !host.startsWith(`${ref}.`)) problems.push(`key was issued for project "${ref}" but SUPABASE_URL points at "${host.split('.')[0]}"`);
  return { host, problems };
}

export type DiagCode = 'OK' | 'MISSING_ENV' | 'WRONG_KEY_ANON' | 'BAD_URL_OR_KEY' | 'MISSING_GRANTS' | 'RLS_BLOCKED' | 'SCHEMA_MISSING' | 'INVALID_KEY' | 'NETWORK' | 'UNKNOWN';

/** Turn a PostgREST/supabase-js failure into an actionable diagnosis (shown by /api/health, the dashboard banner, logs). */
export function diagnose(err: { message?: string; code?: string } | null | undefined, role: KeyRole = keyRole()): { code: DiagCode; hint: string } {
  if (role === 'missing') return { code: 'MISSING_ENV', hint: 'SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY are not set in this environment.' };
  const msg = (err?.message ?? '').toLowerCase();
  const c = err?.code ?? '';
  if (!err) return { code: 'OK', hint: '' };
  if (role === 'anon' || role === 'sb_publishable')
    return { code: 'WRONG_KEY_ANON', hint: 'SUPABASE_SERVICE_ROLE_KEY holds the public/anon key. Paste the service_role (secret) key from Supabase → Settings → API (or API Keys), then redeploy.' };
  if (c === '42501' || msg.includes('permission denied'))
    return { code: 'MISSING_GRANTS', hint: 'Key is a service key, but the tables lack GRANTs for service_role (Supabase stopped auto-granting new public tables on 2026-10-30). Run supabase/migrations/002_service_role_grants.sql in the SQL editor.' };
  if (c === '42P01' || c === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache'))
    return { code: 'SCHEMA_MISSING', hint: 'Tables not found. Run supabase/migrations/001_packtrace_schema.sql then 002_service_role_grants.sql.' };
  if (msg.includes('invalid api key') || msg.includes('jwt') || c === 'PGRST301')
    return { code: 'INVALID_KEY', hint: 'Supabase rejected the key (typo, truncated paste, rotated, or from another project).' };
  if (msg.includes('fetch failed') || msg.includes('timeout') || msg.includes('enotfound') || msg.includes('network'))
    return { code: 'NETWORK', hint: 'Cannot reach SUPABASE_URL — check the project URL and that the project is not paused.' };
  return { code: 'UNKNOWN', hint: err.message ?? 'Unknown Supabase error — see server logs.' };
}

export const TOPIC_NAMES = ['passport', 'alert', 'note', 'swap', 'pos', 'pipeline', 'segment', 'harsh'] as const;

export const CONDENSE_TOPOLOGY = {
  topics: [
    'swapstate_raw_vehicle_gps', 'swapstate_raw_bms_telemetry', 'swapstate_raw_swap_events', 'swapstate_driver_kinematics', 'swapstate_custody_state',
    'swapstate_battery_health_passport', 'swapstate_thermal_risk_alerts', 'swapstate_attribution_verdict_notes', 'swapstate_ui_telemetry_events',
  ],
  apps: ['packtraceproducer', 'packtracekinematics', 'packtracecustody', 'packtraceattribution', 'packtracesinkbridge'],
  consumer_groups: ['swapstate_cg_kinematics', 'swapstate_cg_custody', 'swapstate_cg_attribution', 'swapstate_cg_sinkbridge'],
  partitions_per_topic: 2,
  retention: '30 minutes (Supabase holds long-term history)',
};

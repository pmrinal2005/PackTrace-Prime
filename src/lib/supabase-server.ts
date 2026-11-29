import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** true unless NEXT_PUBLIC_MOCK === '0' (mock simulator is the zero-risk default) */
export const isMockMode = () => process.env.NEXT_PUBLIC_MOCK !== '0';

let cached: SupabaseClient | null | undefined;

/**
 * Server-only Supabase client (service-role key — NEVER import from client components).
 * Returns null when env vars are absent so builds / static analysis never fail.
 */
export function getServerSupabase(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  cached = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (i, init) => fetch(i, { ...init, cache: 'no-store' }) } }) : null;
  return cached;
}

/** live pipeline is usable only when mock mode is off AND Supabase is configured */
export function liveSupabase(): SupabaseClient | null {
  return isMockMode() ? null : getServerSupabase();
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

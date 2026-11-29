-- PackTrace Prime — explicit Data-API grants (idempotent: safe to run repeatedly)
-- Run in Supabase Dashboard → SQL Editor → New query → paste → Run.
--
-- WHY THIS EXISTS
--   Since 2026-10-30 Supabase no longer auto-grants privileges on NEW tables in the `public`
--   schema to anon / authenticated / service_role. A role with no GRANT gets
--       42501  permission denied for table <name>
--   *before* RLS is even evaluated — even for the real service_role key (which only bypasses RLS,
--   not missing GRANTs). Migration 001 created the tables but granted nothing, so both the
--   Condense `packtracesinkbridge` (writer) and the Vercel /api/snapshot + /api/stream (readers)
--   were rejected → empty tables → mock fallback → frozen "Stale Ns" dashboard.
--
-- SECURITY POSTURE (unchanged): RLS stays ON with zero policies; ONLY service_role gets access.
--   anon / authenticated are explicitly revoked so the public key can never read these tables.

-- 1. schema access ----------------------------------------------------------------------------
grant usage on schema public to service_role;

-- 2. the 13 PackTrace tables ------------------------------------------------------------------
grant select, insert, update, delete on table
  public.battery_passports,
  public.vehicle_positions,
  public.custody_segments,
  public.thermal_history,
  public.soh_history,
  public.harsh_events,
  public.thermal_alerts,
  public.verdict_notes,
  public.swap_events,
  public.pipeline_stats,
  public.operator_state,
  public.live_event_log,
  public.demo_commands
to service_role;

-- 3. bigserial sequences (thermal_history, soh_history, live_event_log, demo_commands inserts) --
grant usage, select on sequence
  public.thermal_history_id_seq,
  public.soh_history_id_seq,
  public.live_event_log_id_seq,
  public.demo_commands_id_seq
to service_role;

-- 4. history RPCs used by /api/snapshot ---------------------------------------------------------
grant execute on function public.packtrace_thermal_history(bigint, bigint) to service_role;
grant execute on function public.packtrace_soh_history(bigint, bigint)     to service_role;

-- 5. keep the public keys locked out ------------------------------------------------------------
revoke all on table
  public.battery_passports,
  public.vehicle_positions,
  public.custody_segments,
  public.thermal_history,
  public.soh_history,
  public.harsh_events,
  public.thermal_alerts,
  public.verdict_notes,
  public.swap_events,
  public.pipeline_stats,
  public.operator_state,
  public.live_event_log,
  public.demo_commands
from anon, authenticated;

revoke execute on function public.packtrace_thermal_history(bigint, bigint) from anon, authenticated;
revoke execute on function public.packtrace_soh_history(bigint, bigint)     from anon, authenticated;

-- 6. make sure PostgREST picks up any change immediately ---------------------------------------
notify pgrst, 'reload schema';

-- 7. VERIFY (expect 13 rows, all `true`):
-- select c.relname, has_table_privilege('service_role', c.oid, 'select,insert,update,delete') as service_role_ok
-- from pg_class c join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname = 'public' and c.relname in ('battery_passports','vehicle_positions','custody_segments',
--   'thermal_history','soh_history','harsh_events','thermal_alerts','verdict_notes','swap_events',
--   'pipeline_stats','operator_state','live_event_log','demo_commands')
-- order by 1;

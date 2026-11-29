-- PackTrace Prime — Supabase schema (idempotent: safe to run repeatedly)
-- Run in Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Kafka retention on the Condense sandbox is 30 min; these tables hold everything older.

-- 1. Current battery passport per battery -------------------------------------------------
create table if not exists battery_passports (
  battery_id     text primary key,
  payload        jsonb       not null,           -- exact BatteryPassport
  verdict_status text        not null default 'NOMINAL',
  risk           text        not null default 'nominal',
  updated_at     timestamptz not null default now()
);

-- 2. Latest vehicle position --------------------------------------------------------------
create table if not exists vehicle_positions (
  vehicle_id text primary key,
  payload    jsonb       not null,               -- exact VehiclePos
  updated_at timestamptz not null default now()
);

-- 3. Custody segments (battery <-> vehicle/driver windows) ---------------------------------
create table if not exists custody_segments (
  segment_key text primary key,                  -- battery_id|start_iso
  battery_id  text        not null,
  vehicle_id  text        not null,
  driver_id   text        not null,
  start_ts    timestamptz not null,
  end_ts      timestamptz,
  payload     jsonb       not null               -- exact CustodySegment
);
create index if not exists custody_segments_battery_start_idx on custody_segments (battery_id, start_ts desc);

-- 4. Thermal history ----------------------------------------------------------------------
create table if not exists thermal_history (
  id         bigserial primary key,
  battery_id text             not null,
  ts_ms      bigint           not null,
  temp       double precision not null,
  dtdt       double precision not null
);
create index if not exists thermal_history_battery_ts_idx on thermal_history (battery_id, ts_ms desc);

-- 5. SoH history --------------------------------------------------------------------------
create table if not exists soh_history (
  id         bigserial primary key,
  battery_id text             not null,
  ts_ms      bigint           not null,
  soh        double precision not null
);
create index if not exists soh_history_battery_ts_idx on soh_history (battery_id, ts_ms desc);

-- 6. Harsh driving events -----------------------------------------------------------------
create table if not exists harsh_events (
  id         text primary key,
  battery_id text             not null,
  vehicle_id text             not null,
  driver_id  text             not null,
  ts_ms      bigint           not null,
  severity   double precision not null
);
create index if not exists harsh_events_ts_idx on harsh_events (ts_ms desc);

-- 7. Thermal alerts -----------------------------------------------------------------------
create table if not exists thermal_alerts (
  alert_id   text primary key,
  battery_id text        not null,
  severity   text        not null,
  type       text        not null,
  acked      boolean     not null default false,
  escalated  boolean     not null default false,
  ts         timestamptz not null,
  payload    jsonb       not null                -- exact ThermalAlert
);
create index if not exists thermal_alerts_ts_idx on thermal_alerts (ts desc);

-- 8. Attribution verdict notes ------------------------------------------------------------
create table if not exists verdict_notes (
  note_id    text primary key,
  battery_id text        not null,
  status     text        not null,
  ts         timestamptz not null,
  payload    jsonb       not null                -- exact VerdictNote
);
create index if not exists verdict_notes_ts_idx on verdict_notes (ts desc);

-- 9. Swap events --------------------------------------------------------------------------
create table if not exists swap_events (
  swap_key   text primary key,                   -- battery_inserted|vehicle_id|swap_ts
  swap_ts    timestamptz not null,
  late_by_ms integer     not null default 0,
  payload    jsonb       not null                -- exact SwapEvent
);
create index if not exists swap_events_ts_idx on swap_events (swap_ts desc);

-- 10. Pipeline stats singleton ------------------------------------------------------------
create table if not exists pipeline_stats (
  id         text primary key,                   -- always 'latest'
  payload    jsonb       not null,               -- exact PipelineStats
  updated_at timestamptz not null default now()
);

-- 11. Operator state (pin / flag) ---------------------------------------------------------
create table if not exists operator_state (
  entity_id  text primary key,
  pinned     boolean     not null default false,
  flagged    boolean     not null default false,
  updated_at timestamptz not null default now()
);

-- 12. Live event log (SSE bridge for Vercel) ----------------------------------------------
create table if not exists live_event_log (
  id         bigserial primary key,
  topic      text        not null,               -- passport|alert|note|swap|pos|pipeline|segment|harsh
  payload    jsonb       not null,               -- exact StreamEvent object
  created_at timestamptz not null default now()
);
create index if not exists live_event_log_created_idx on live_event_log (created_at);

-- 13. Demo director commands (Vercel -> packtraceproducer) ----------------------------------
create table if not exists demo_commands (
  id           bigserial primary key,
  scenario     text        not null check (scenario in ('aggressive','exonerated','swap','ooo','fastcharge','contagion','choreography')),
  battery_id   text,
  status       text        not null default 'pending' check (status in ('pending','processed','failed')),
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists demo_commands_status_idx on demo_commands (status, id);

-- Down-sampled history readers (avoid PostgREST 1000-row page limits on /api/snapshot) -------
create or replace function packtrace_thermal_history(p_since_ms bigint, p_bucket_ms bigint)
returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(battery_id, pts), '{}'::jsonb) from (
    select battery_id,
           jsonb_agg(jsonb_build_object('ts', b, 'temp', round(t::numeric, 1), 'dtdt', round(d::numeric, 2)) order by b) as pts
    from (
      select battery_id,
             (ts_ms / p_bucket_ms) * p_bucket_ms as b,
             avg(temp) as t, avg(dtdt) as d
      from thermal_history where ts_ms >= p_since_ms
      group by battery_id, (ts_ms / p_bucket_ms) * p_bucket_ms
    ) q group by battery_id
  ) z;
$$;

create or replace function packtrace_soh_history(p_since_ms bigint, p_bucket_ms bigint)
returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(battery_id, pts), '{}'::jsonb) from (
    select battery_id,
           jsonb_agg(jsonb_build_object('ts', b, 'soh', round(s::numeric, 2)) order by b) as pts
    from (
      select battery_id,
             (ts_ms / p_bucket_ms) * p_bucket_ms as b,
             avg(soh) as s
      from soh_history where ts_ms >= p_since_ms
      group by battery_id, (ts_ms / p_bucket_ms) * p_bucket_ms
    ) q group by battery_id
  ) z;
$$;

-- The service-role key bypasses RLS. Enable RLS (no policies) so the public anon key can never read these tables.
alter table battery_passports enable row level security;
alter table vehicle_positions enable row level security;
alter table custody_segments  enable row level security;
alter table thermal_history   enable row level security;
alter table soh_history       enable row level security;
alter table harsh_events      enable row level security;
alter table thermal_alerts    enable row level security;
alter table verdict_notes     enable row level security;
alter table swap_events       enable row level security;
alter table pipeline_stats    enable row level security;
alter table operator_state    enable row level security;
alter table live_event_log    enable row level security;
alter table demo_commands     enable row level security;

-- Fresh installs: the explicit service_role grants live in 002_service_role_grants.sql — run it right after this file
-- (required on projects created/updated after Supabase's 2026-10-30 "no auto-grants on new public tables" change).

# user.md — what YOU must do manually to bring PackTrace Prime live

> Code changes are already in this project. The config steps below can't be done from code. They need your Supabase, Vercel and Condense logins.
> Do them **in order** and stop at the first failing check.

---

## 0. What I verified, and one correction to the "anon key" theory

I opened the deployed site's APIs. I can't see your Supabase or Condense dashboards, so everything below comes from the public endpoints and the code.

| Check | Result |
|---|---|
| `GET /api/health` | `mode: live`, `supabase.status: "error"`, `permission denied for table pipeline_stats`, `active_batteries: 0` |
| `GET /api/snapshot` | `x-packtrace-source: fallback-sim`, `cache-control: no-store`, `x-vercel-cache: MISS` |
| Cause | **Not caching, not mock mode, not a timestamp bug.** Supabase rejects every table access, so Vercel serves the simulator snapshot and the SSE stream never gets a frame. `Stale 141s` is honest: no events arrived. |

**The correction:** `permission denied for table …` (Postgres error `42501`) means the role has **no GRANT** on the table. It is *not* what RLS does. With RLS on and no policies, the anon key gets an *empty* result instead. Since 30 Oct 2026, Supabase no longer auto-grants new `public` tables to `anon`, `authenticated` or `service_role`. Your migration `001` creates tables but grants nothing. So there are **two possible causes with identical symptoms**:

- **Cause A:** the anon/publishable key was pasted into `SUPABASE_SERVICE_ROLE_KEY`.
- **Cause B:** the key is correct, but `service_role` has no GRANTs on the 13 tables.

Cause B alone breaks everything, and fixing the key alone would not fix it. The project now handles both:

- **Migration `002_service_role_grants.sql`** fixes B.
- **`/api/health` now reports `key.role`** and a `diagnosis.code`. This tells you which cause you have, and you don't have to guess.

---

## 1. Get the new code onto GitHub / Vercel

The project files are the repo plus these changes. **`package.json` is unchanged**, and no new dependencies were added.

New or changed files:

```
supabase/migrations/002_service_role_grants.sql   NEW  (fixes cause B)
supabase/migrations/001_packtrace_schema.sql      note appended at the bottom only
src/lib/supabase-server.ts                        key-role detection, URL check, error diagnosis
src/app/api/health/route.ts                       key.role, diagnosis, pipeline: flowing | stalled | empty | unreachable
src/app/api/snapshot/route.ts                     errors no longer masked as "empty DB"; X-PackTrace-Reason header
src/app/api/stream/route.ts                       logs read errors, sends `source-error` SSE event
src/lib/store.ts, src/lib/stream.ts               data-source tracking; self-recovery without a hard refresh
src/components/shell/LiveStatusBanner.tsx         NEW  visible banner (live mode only)
src/App.tsx                                       mounts the banner
services/src/shared/preflight.ts                  NEW  sinkbridge startup self-test
services/src/sinkbridge/index.ts                  calls the preflight
scripts/verify-live.sh                            NEW  one-shot verification
.env.example, README.md                           docs
```

```bash
git add -A && git commit -m "fix: live pipeline diagnostics, service_role grants, visible fallback banner" && git push
```

Vercel auto-deploys from the push. `vercel.json` is valid and unchanged. It uses `npm install`, which matters because the repo's `package-lock.json` is slightly out of sync with `package.json`. `npm ci` would fail, but `npm install` works. Don't switch it to `npm ci`.

---

## 2. Supabase — run the grants migration (this is the key step)

1. Supabase Dashboard → **SQL Editor → New query**.
2. Paste the whole of `supabase/migrations/002_service_role_grants.sql` → **Run**. It is safe to run again.
3. Verify (expect 13 rows, all `true`):

```sql
select c.relname, has_table_privilege('service_role', c.oid, 'select,insert,update,delete') as service_role_ok
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('battery_passports','vehicle_positions','custody_segments',
  'thermal_history','soh_history','harsh_events','thermal_alerts','verdict_notes','swap_events',
  'pipeline_stats','operator_state','live_event_log','demo_commands')
order by 1;
```

If this returns **0 rows**, migration `001` was never applied. Run `001_packtrace_schema.sql` first, then `002`.

RLS stays **on** with no policies. Don't disable it and don't add permissive policies.

---

## 3. Make sure the key is really the service key (rules out cause A)

Supabase → **Settings → API** (or **API Keys**). Copy the **`service_role`** secret. It is either a long `eyJ…` JWT or an `sb_secret_…` key. It is **not** `anon` or `sb_publishable_…`.

You can tell without pasting anything anywhere: after step 4, open `https://packtraceprimebymrinal.vercel.app/api/health` and read `key.role`.

- `service_role` or `sb_secret` → correct.
- `anon` or `sb_publishable` → wrong key. Replace it.
- `key.problems` non-empty → `SUPABASE_URL` and the key belong to different projects, or the URL has a path.

---

## 4. Vercel environment variables — you need exactly these 3

**Project → Settings → Environment Variables** (tick Production, and Preview if you use it):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_MOCK` | `0` (exactly the string `0`) |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co`, the bare Project URL (no `/rest/v1`, not a `postgresql://` string) |
| `SUPABASE_SERVICE_ROLE_KEY` | the `service_role` / `sb_secret_…` key from step 3 |

**You do NOT need** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL`, or any Kafka variables on Vercel. Nothing reads them. The browser never talks to Supabase directly.

Then **Deployments → ⋯ → Redeploy**, and **untick "Use existing Build Cache"**. `NEXT_PUBLIC_MOCK` is baked into the client bundle at build time, so a redeploy is mandatory after changing it. The push in step 1 already triggers a deploy. Just make sure it happens *after* the variables are saved.

---

## 5. Condense — the 5 apps

You said the Kafka variables and the 5 apps are already set up. Only the Supabase half needs checking, and it must be set on **every** app. Without it, `packtracesinkbridge` silently drops everything, and `producer` and `custody` skip state restore.

For each of `packtraceproducer`, `packtracekinematics`, `packtracecustody`, `packtraceattribution`, `packtracesinkbridge`:

| Name | Value |
|---|---|
| `SUPABASE_URL` | same as Vercel |
| `SUPABASE_SERVICE_ROLE_KEY` | same service key as Vercel |

Then **restart the apps**: `packtracesinkbridge` first, then `packtraceproducer`, then the rest.

**Optional:** rebuild and redeploy the image so the new startup preflight is included. The first log lines of `packtracesinkbridge` will then read either `preflight OK: Supabase reachable, readable and writable` or `PREFLIGHT FAIL (…): … → <exact fix>`. The dashboard fix does **not** depend on this.

While you're there, confirm in the Condense UI that all 5 apps are green, and that consumer lag on `swapstate_cg_sinkbridge` trends toward 0. The topics keep only 30 minutes of data. If lag stays high after a restart, reset that group's offset to latest.

---

## 6. Verify

```bash
./scripts/verify-live.sh https://packtraceprimebymrinal.vercel.app
```

Expected: `mode=live`, `supabase connected`, `key role = service_role`, `pipeline flowing`, `snapshot served from Supabase`, and SSE data frames arriving. Or check by hand:

1. `/api/health` → `"status":"healthy"`, `"pipeline":"flowing"`, no `diagnosis`.
2. In DevTools → Network, `/api/snapshot` has `x-packtrace-source: supabase`.
3. In the dashboard, hard-refresh: the top bar shows **Live 0s–2s**, the `Fresh` badges reset every few seconds, and Pipeline Pulse ticks. Vehicles move on the map, the timeline progresses, and alerts and notes pop in.
4. The yellow banner does not appear. If it does, it names the problem and the fix.

You do **not** need to hard-refresh for recovery. If you fix Supabase while the page is open, the page re-polls every 10 s and switches to live data on its own.

### If it is still not live, read `/api/health` → `diagnosis.code`

| Code | Meaning | Fix |
|---|---|---|
| `WRONG_KEY_ANON` | anon/publishable key in the service slot | step 3, then redeploy Vercel and restart Condense |
| `MISSING_GRANTS` | service key is fine, tables have no GRANTs | step 2 |
| `SCHEMA_MISSING` | tables don't exist | run `001`, then `002` |
| `INVALID_KEY` | typo, truncated paste, or key from another project | re-copy the key |
| `NETWORK` | wrong URL, or the project is paused | check `SUPABASE_URL`, and un-pause the project |
| `pipeline: "empty"` | Supabase is OK but nothing was written | the sinkbridge isn't running or lacks Supabase env (step 5) |
| `pipeline: "stalled"` | data was written, then stopped | Condense side: producer stopped, sinkbridge crashed, or consumer lag. Check app logs |

---

## 7. Behaviour changes to know about

- In live mode, if Supabase is unreachable the page **still shows simulated fallback data**, as it did before. But it is now labelled with a banner, the failure is logged in Vercel function logs (`[snapshot]`, `[stream]`), and the page auto-recovers.
- To go back to the animated in-browser simulator at any time, **unset `NEXT_PUBLIC_MOCK` (or set it to anything but `0`) and redeploy**.

---

## 8. What I could not verify

- I have no access to your Supabase or Condense dashboards. I did not check the contents of your tables, the Condense app logs, or consumer lag. Steps 2, 3 and 5 are how you confirm those.
- The 30-minute topic retention and the 1 Hz producer mean that once the sink can write, data should appear within about 10–30 s.

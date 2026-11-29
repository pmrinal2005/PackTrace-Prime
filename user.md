# user.md — manual steps to take PackTrace Prime from "simulated" to truly live

> Everything that can be fixed in code is already in this repo. The steps below need your own logins (GitHub, Vercel, Condense, Supabase). Do them in order and stop at the first failing check.

---

## 0. What I found (from the repo + your live site)

I cloned the repo and probed the deployed site: `/api/health`, `/api/snapshot` and `/api/stream`.

| Probe | Result | Meaning |
|---|---|---|
| `/api/health` | `mode: live`, `supabase: connected`, `key.role: sb_secret`, `privileged: true`, `url problems: []` | Vercel env vars are correct and the key works. Grants (migration 002) are fine, because reads succeed. |
| `/api/health` | `pipeline: empty`, `active_batteries: 0`, `latest_event_id: null` | Nothing has **ever** been written to Supabase. Not even the 14-day baseline that `packtracesinkbridge` seeds on boot. |
| `/api/snapshot` | `x-packtrace-source: fallback-sim`, `x-packtrace-reason: EMPTY_DB`, `cache-control: no-store`, `x-vercel-cache: MISS` | Not a caching problem. Vercel is serving **one static simulator frame** because the DB is empty. |
| `/api/stream` | opens (`: connected`) and then sends no frames | The SSE bridge works. `live_event_log` is empty. |

### Root causes (in order of impact)

1. **Pipeline side — `packtracesinkbridge` never wrote anything.** It is the only component that writes to Supabase. The old startup order was `createKafka()` first, then the Supabase preflight and seed. If any `KAFKA_*` variable on that app was missing or misnamed, `createKafka()` threw. The retry loop restarted from the top and the seed was never reached. The only symptom was an empty Supabase. This is now fixed: it seeds first, verifies the write, and prints an `env check:` line. See section 3.
2. **Frontend side — the fallback froze the UI.** In live mode (`NEXT_PUBLIC_MOCK=0`) the in-browser simulator is not started. When Supabase is empty, the page hydrated that one static frame and nothing ever moved. That is why you saw `Stale 141s`, frozen Pipeline Pulse counters, and no map, timeline or alert movement. This is now fixed: in fallback the labelled simulator runs in the browser, and it hands over to real data automatically.
3. **Not the cause (ruled out):**
   - Next.js or Vercel caching: all routes are `force-dynamic` and `no-store`.
   - Timestamp or timezone dropping events: the client stamps arrival with `Date.now()` and never filters by Kafka event time.
   - Missing Supabase grants or RLS: reads work with your key.
   - Wrong key type: it is `sb_secret`, so it is correct.

I can't see your Condense logs or consumer lag, so I can't say which specific condition hit your `packtracesinkbridge` app. Section 3 tells you in about 30 seconds.

---

## 1. Push the code (Vercel redeploys automatically)

```bash
git add -A
git commit -m "fix: live fallback simulator + sinkbridge seeds before Kafka + health write probe"
git push
```

- `package.json` gained no new runtime dependencies compared with the repo.
- `vercel.json` is valid and unchanged. It uses `npm install`, so don't switch it to `npm ci`.
- `services/` is excluded from the Vercel build via `tsconfig.json`. It is only built by Condense.

---

## 2. Vercel environment variables

You only need these three, and you already have them. **No more are required.**

| Name | Value |
|---|---|
| `NEXT_PUBLIC_MOCK` | `0` (the exact string `0`; it is baked into the build) |
| `SUPABASE_URL` | `https://dlnrmdlurbezscvqjzud.supabase.co` (bare project URL) |
| `SUPABASE_SERVICE_ROLE_KEY` | your `sb_secret_…` key |

- You do **not** need `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The browser never talks to Supabase.
- You do **not** need `DATABASE_URL` or any `KAFKA_*` variable on Vercel.
- The server also accepts `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_KEY` as alternate names for the key, in case you named it differently.
- Optional: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` (agent answers), `DEMO_ADMIN_TOKEN` (leave empty during judging).
- Check: open `/api/health`. `env` shows which variables the deployment sees, and `key.role` should be `sb_secret`.
- If you change any variable, redeploy with **"Use existing Build Cache" unticked**.

---

## 3. Condense — the step that actually unblocks live data

Your 5 apps already exist. They must be **rebuilt from this commit**, because `packtracesinkbridge` was changed. Rebuild and redeploy the image (same Dockerfile, `SERVICE_NAME` per app). Do this for the other 4 apps too, so they print the new `env check:` line.

### 3a. Env vars each app needs

| App | `SERVICE_NAME` | Needs |
|---|---|---|
| `packtracesinkbridge` | `sinkbridge` | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, all `KAFKA_*` |
| `packtraceproducer` | `producer` | same as above (it polls `demo_commands` in Supabase) |
| `packtracekinematics` / `packtracecustody` / `packtraceattribution` | `kinematics` / `custody` / `attribution` | all `KAFKA_*`. Supabase vars are recommended (state restore) |

`KAFKA_*` means `KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD`, `KAFKA_SECURITY_PROTOCOL`, `KAFKA_SASL_MECHANISM`.

### 3b. Read the first log lines of `packtracesinkbridge`

You should see these, in this order:

```
[sinkbridge] env check: KAFKA_BROKERS=set KAFKA_PASSWORD=set … SUPABASE_URL=set SUPABASE_SERVICE_ROLE_KEY=set(sb_secret)
[sinkbridge] preflight OK: Supabase reachable, readable and writable
[sinkbridge] [seeder] empty database — seeding 14-day baseline…
[sinkbridge] [seeder] seeded: N passports, N segments, …
[sinkbridge] consuming swapstate_battery_health_passport, … as swapstate_cg_sinkbridge
[sinkbridge] ready
```

| What you see | What it means / fix |
|---|---|
| `ENV FAIL: Supabase env vars are missing` | Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to that Condense app, then restart. |
| `ENV FAIL: KAFKA_BROKERS / KAFKA_PASSWORD missing` | Fix the Kafka variables. Seeding still happens, but no live events flow. |
| `PREFLIGHT FAIL (…) → <fix>` | The line itself names the fix. |
| `consumer setup failed: …` or `restarting consumer` | Kafka credentials, ACL (topics and groups must start with `swapstate_`), or the topics don't exist. |
| `ready`, but the dashboard stays simulated | See 3c. |

Within about 10–30 seconds of the **seed line**, the dashboard banner disappears and `/api/health` shows `active_batteries > 0`.

### 3c. Live events (not just the seed)

For the "Live" badge to keep ticking, the whole chain must run: `producer → kinematics → custody → attribution → sinkbridge`.

- All 5 apps should be green in Condense.
- Restart order: `sinkbridge`, `producer`, `kinematics`, `custody`, `attribution`.
- Consumer lag on `swapstate_cg_sinkbridge` should trend to 0. Topics keep only 30 minutes.
- If lag is huge after a long pause, reset that group's offset to **latest**.
- Confirm `swapstate_raw_*` topics are receiving messages from the producer (Condense topic view). If they aren't, the producer is paused or erroring. Check its log.

---

## 4. Verify (checklist)

```bash
./scripts/verify-live.sh https://packtraceprimebymrinal.vercel.app
```

Or by hand in the browser:

1. `/api/health?probe=write`:
   - `write_probe.ok: true` proves the Vercel key can write. If `pipeline` is still `empty`, the cause is 100 % in Condense (section 3).
   - After section 3: `status: "healthy"`, `pipeline: "flowing"`, `latest_event_age_ms` under 30000, and no `diagnosis`.
2. DevTools → Network → `/api/snapshot` → header `x-packtrace-source: supabase`.
3. Dashboard (no hard refresh needed):
   - The top-bar chip reads **Live 0–2s** (not "Simulated" or "Stale").
   - The yellow banner is gone.
   - "Pipeline Pulse" numbers change every second.
   - Vehicles move on the Live Geofence Map, and the Custody Timeline's open segments grow.
   - New alerts and attribution notes appear. Use the Demo Director (press `D`) → "Aggressive driver" to force one end to end.
4. `/api/stream?topics=passport` (curl `-N`) prints `data:` frames every second.

---

## 5. What the dashboard does now, in each state

| Situation | UI | Top-bar chip | Banner |
|---|---|---|---|
| Supabase has data and events flow | Real data, SSE live | **Live** | none |
| Supabase empty or erroring (your current state) | **Labelled simulator keeps everything moving.** It swaps to real data within about 8 s of Supabase having data. | **Simulated** (blue) | yes, with the exact diagnosis |
| Real data, but the pipeline goes silent | Real data stays visible; counters stay honest | **Stale Ns** | "pipeline silent" |
| Silent for 45 s | The stream is reopened automatically from the current head of the log | — | — |

To go back to the pure in-browser simulator, set `NEXT_PUBLIC_MOCK` to anything but `0` and redeploy.

---

## 6. Troubleshooting map (`/api/health` → `diagnosis.code`)

| Code / state | Fix |
|---|---|
| `WRONG_KEY_ANON` | You pasted the anon / publishable key. Use the `service_role` / `sb_secret_…` key. |
| `MISSING_GRANTS` | Run `supabase/migrations/002_service_role_grants.sql`. |
| `SCHEMA_MISSING` | Run `001_packtrace_schema.sql`, then `002`. |
| `INVALID_KEY` / `NETWORK` | Re-copy the key. Check `SUPABASE_URL`. Un-pause the Supabase project. |
| `pipeline: empty` | `packtracesinkbridge` isn't running or lacks env. Section 3. |
| `pipeline: stalled` | Data was written, then stopped. The producer or sinkbridge crashed, or lag is high. Section 3c. |

---

## 7. What I could not verify

- I have no access to your Supabase tables or Condense logs and consumer lag, so the exact failure inside `packtracesinkbridge` is inferred. The evidence is an empty DB, a working key and a seed that never ran.
- I could not open a real browser session, so the browser behaviour was verified via the production build, type-check and the API probes above.

# PackTrace Prime

> Every battery gets a passport. Every passport gets a verdict.

Live Battery-Passport dashboard for an EV battery-swap fleet in Bengaluru (Configure 2026 Mobility Hackathon). The UI runs in two modes:

| Mode | Trigger | Data path |
|---|---|---|
| **Mock** (default, zero-risk fallback) | `NEXT_PUBLIC_MOCK` unset or ≠ `0` | in-browser simulator (`src/lib/mock.ts`) — identical to the original app |
| **Live** | `NEXT_PUBLIC_MOCK=0` | Condense Kafka (5 apps / 9 topics) → Supabase → Next.js API routes (SSE) |

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for the diagram, topic inventory, join logic, honest limitations and the demo choreography, and **[user.md](./user.md)** for the manual deployment steps.

## Repository layout

```
src/                     Next.js 15 dashboard (unchanged UI) + API routes (src/app/api/*)
services/                Condense microservices (own package.json — not part of the Vercel build)
  src/producer           synthetic 1 Hz fleet + Demo-Director command poller
  src/kinematics         stateless validator + harsh-driving derivation
  src/custody            Join #1 (atomic re-key, 120 s watermark)
  src/attribution        Join #2 + windows + CEP + Stretch Join #3
  src/sinkbridge         Supabase writer, baseline seeder, pruner
  src/shared             types / config / verdict mirrors, Kafka + Supabase clients, seeder
supabase/migrations/     001_packtrace_schema.sql (idempotent)
Dockerfile               one image for all 5 Condense apps (SERVICE_NAME dispatch)
.env.example             every environment variable, documented
```

## Quick start

```bash
# 1. dashboard (mock mode — works with zero configuration)
npm install
npm run dev                  # http://localhost:3000

# 2. backend services: type-check, test, build
cd services
npm install
npm test                     # 18 tests: validator, Join #1/#2/#3, CEP parity, full in-process pipeline
npm run build

# 3. run all 5 services locally against Condense Kafka (needs .env, see .env.example)
npm run dev:all
```

Go live: apply the SQL migration in Supabase, create the 9 topics in the Condense portal, deploy the 5 apps, then set `NEXT_PUBLIC_MOCK=0` on Vercel and **redeploy without build cache** (the flag is baked into the client bundle). The full checklist is in `user.md`.

## Guardrails

* Kafka topics **and** consumer groups must start with `swapstate_` (underscore). Auto-create is disabled; topics are pre-created in the portal. 9 topics, 5 Condense apps.
* Credentials only via environment variables (`KAFKA_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY`, …). `.env` and `.env*.local` are gitignored.
* Zero PII — all telemetry is synthetic.
* `services/` is excluded from the root `tsconfig.json`, so Vercel never compiles worker code.

## Scripts

| Where | Command | What |
|---|---|---|
| root | `npm run build` | Next.js production build |
| root | `npm run lint` | `tsc --noEmit` |
| `services/` | `npm test` | all unit + in-process integration tests |
| `services/` | `npm run build` / `typecheck` | compile to `dist/` / type-check |
| `services/` | `npm run dev:all` | 5 services locally |

## Honest limitations

Summarised from ARCHITECTURE.md §6: 30-minute shared-cluster retention (Supabase is the system of record), synthetic telemetry, 120 s bounded lateness, 52 s SSE rotation through a Supabase event log, and stretch contagion gated behind a Go/No-Go check.

## Troubleshooting a "frozen" live dashboard (`Stale Ns`)

1. `GET /api/health` → read `status`, `key.role`, `supabase.error`, `pipeline`, and `diagnosis.{code,hint}`.
2. `key.role` must be `service_role` (or `sb_secret`). `anon` / `sb_publishable` = wrong key pasted.
3. `diagnosis.code = MISSING_GRANTS` → run `supabase/migrations/002_service_role_grants.sql` (Supabase stopped auto-granting new `public` tables on 2026-10-30).
4. `pipeline = empty | stalled` → Supabase is fine; look at the Condense apps (`packtracesinkbridge` logs start with a `preflight` line).
5. `scripts/verify-live.sh https://<your-app>.vercel.app` runs all of the above plus the snapshot-source header and an SSE sample.

In live mode the dashboard shows a banner whenever it is displaying simulated fallback data or the stream is silent, and it recovers automatically (no hard refresh) once real data is available.

### Live mode with no data yet (update)

If `NEXT_PUBLIC_MOCK=0` but Supabase is empty/erroring, the dashboard now runs the **labelled in-browser simulator** (top-bar chip: *Simulated*, plus the yellow banner) instead of freezing on a static snapshot, and switches to real data automatically within ~8 s once Supabase serves it. `GET /api/health?probe=write` proves the Vercel key can write; `packtracesinkbridge` now seeds Supabase *before* creating the Kafka client and logs an `env check:` line at startup. See `user.md`.

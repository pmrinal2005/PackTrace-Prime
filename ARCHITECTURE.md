# PackTrace Prime — Architecture

PackTrace Prime turns every EV-swap battery into a **Battery Passport with a verdict**: *who* (driver / route / charging) is responsible for its thermal stress and SoH decline. The live path is a Condense-native Apache Kafka pipeline with a durable Supabase layer in front of a serverless Next.js dashboard.

## 1. End-to-end diagram

```mermaid
flowchart LR
  subgraph Condense["Condense Core — 5 custom apps (one image, SERVICE_NAME dispatch)"]
    P["packtraceproducer<br/>Custom Input Connector"]
    K["packtracekinematics<br/>Custom Transform"]
    C["packtracecustody<br/>Custom Transform · JOIN #1"]
    A["packtraceattribution<br/>Custom Transform · JOIN #2 + CEP + JOIN #3"]
    S["packtracesinkbridge<br/>Custom Output Connector"]
  end
  subgraph Kafka["Condense Kafka — 9 topics, 2 partitions, 30 min retention"]
    T1[(swapstate_raw_vehicle_gps)]
    T2[(swapstate_raw_bms_telemetry)]
    T3[(swapstate_raw_swap_events)]
    T4[(swapstate_driver_kinematics)]
    T5[(swapstate_custody_state)]
    T6[(swapstate_battery_health_passport)]
    T7[(swapstate_thermal_risk_alerts)]
    T8[(swapstate_attribution_verdict_notes)]
    T9[(swapstate_ui_telemetry_events)]
  end
  DB[("Supabase Postgres<br/>13 tables · 7–14 day history")]
  V["Vercel · Next.js 15<br/>/api/snapshot · /api/stream (SSE) · /api/actions<br/>/api/demo/scenario · /api/health · /api/agent"]
  UI["Dashboard (25+ components, unchanged)"]

  P --> T1 & T2 & T3
  T1 --> K --> T4
  K --> T9
  T2 & T3 & T4 --> C --> T5
  C --> T9
  T5 & T4 --> A --> T6 & T7 & T8 & T9
  T6 & T7 & T8 & T9 --> S --> DB
  DB -- "live_event_log (tail every 400 ms)" --> V --> UI
  UI -- "quick actions" --> V --> DB
  UI -- "Demo Director" --> V -- "demo_commands (poll 1 s)" --> P
  DB -. "restore on boot" .-> C
  DB -. "seed 14-day baseline if empty" .-> S
```

Because adjacent apps read/write matching `swapstate_*` topics, Condense Core materialises this exact directed graph on the Pipeline Canvas.

## 2. Topic inventory

| # | Topic | Key | Partitions | Retention | Producer | Consumer(s) |
|---|---|---|---|---|---|---|
| 1 | `swapstate_raw_vehicle_gps` | `vehicle_id` | 2 | 30 min | packtraceproducer | packtracekinematics |
| 2 | `swapstate_raw_bms_telemetry` | `battery_id` | 2 | 30 min | packtraceproducer | packtracecustody |
| 3 | `swapstate_raw_swap_events` | `vehicle_id` (`station_id` for bay snapshots) | 2 | 30 min | packtraceproducer | packtracecustody |
| 4 | `swapstate_driver_kinematics` | `vehicle_id` | 2 | 30 min | packtracekinematics | packtracecustody, packtraceattribution |
| 5 | `swapstate_custody_state` | `battery_id` | 2 | 30 min | packtracecustody | packtraceattribution |
| 6 | `swapstate_battery_health_passport` | `battery_id` | 2 | 30 min | packtraceattribution | packtracesinkbridge |
| 7 | `swapstate_thermal_risk_alerts` | `battery_id` | 2 | 30 min | packtraceattribution | packtracesinkbridge |
| 8 | `swapstate_attribution_verdict_notes` | `battery_id` | 2 | 30 min | packtraceattribution | packtracesinkbridge |
| 9 | `swapstate_ui_telemetry_events` | `entity_id` | 2 | 30 min | kinematics, custody, attribution | packtracesinkbridge |

Spare slot (10th, optional): `swapstate_station_contagion_alerts` (key `station_id`, enabled with `CONTAGION_DEDICATED_TOPIC`). `CONTAGION_RISK` alerts are **always** also emitted in `ThermalAlert` shape on topic 7 so `AlertFeed` / `SafetyRadar` need zero UI changes.

Consumer groups: `swapstate_cg_kinematics`, `swapstate_cg_custody`, `swapstate_cg_attribution`, `swapstate_cg_sinkbridge`. Topic **and** group prefix is `swapstate_` (underscore) — enforced in code by `assertPrefix()`; auto topic creation is disabled everywhere (the ACL has no `CREATE`).

## 3. The joins

### Join #1 — Custody re-keying (`packtracecustody`, `services/src/custody/logic.ts`)
Inputs: BMS × swap events × kinematics. State (restored from Supabase on boot, so a pod restart never wipes history): per-battery counters, a full custody-segment ledger, and per-station bay maps.

* **Atomic re-key on swap.** On `GEOFENCE_SWAP` at time `T`: close the removed battery's segment at `T`, dock it at the station, open a new segment for the inserted battery bound to `vehicle_id` / `driver_id` anchored at `T`. Counters (`cycles`, `thermal_minutes`) live on the *battery key*, never on the vehicle, so they are carried — not reset — and the swap event ships them (`carried_counters`).
* **Out-of-order swaps with a 120 s event-time watermark.** `watermark = max(event time seen on the BMS stream, ingest time)`; `lateness = watermark − swap_ts`. If `lateness > 5 s` (or the producer flagged `late_by_ms`) the swap is `reordered = true`; if `lateness > 120 000 ms` it is dropped for batch reconciliation. A late swap is **re-slotted chronologically**: segments are closed/opened at `swap_ts` (not arrival time), and any later segment already on the same vehicle/battery timeline bounds the new segment's `end`. Duplicate swaps are idempotent (`battery_inserted|vehicle_id|swap_ts`).
* Output: `swapstate_custody_state` (re-keyed, `battery_id`-keyed) + UI `swap` / `segment` events with `latency_ms`.

### Join #2 — Causal attribution (`packtraceattribution`, `services/src/attribution/logic.ts`)
Joins the re-keyed battery state with the kinematics of **the vehicle/driver that held the battery in the active custody window** (`custody_since → now`, harsh events counted over the trailing 10 min).

Windowed aggregations, keyed by `battery_id`:

| Window | Computation |
|---|---|
| Tumbling 60 s | avg pack temp, SoC delta, mean charge/discharge current (feeds `charge_current_a`) |
| Sliding 5 min buffer | `dT/dt` = OLS slope of the trailing 45 s, reported as the **peak over the trailing 90 s** (robust to coolant pulses) |
| Sliding 3 min | SoH slope (OLS, scaled to %/week) — falls back to the restored value for the first 20 s after a cold start |
| Sliding 10 min | harsh-event count & rate/hour (custody window) |
| Rolling 24 h | distinct `fast_charge_session_id`s → `fast_charge_count_24h` |

**CEP rules** use `services/src/shared/verdict.ts`, a verbatim copy of `src/lib/verdict.ts` (parity is unit-tested on a dense grid):

| Rule | Condition | Verdict | Alert |
|---|---|---|---|
| 1 Driving-induced stress | `corr ≥ 0.60` AND (`slope ≤ −0.35` OR `dT/dt > 0.80`) | `DRIVER_ATTRIBUTED` | `DRIVING_INDUCED_STRESS` (≤ 1 / 30 s / battery unless severity escalates) naming `vehicle_id` + `driver_id` |
| 2 Route/charging exoneration | `slope ≤ −0.35` AND `corr < 0.40` | `EXONERATED_ROUTE_CHARGING` | `ROUTE_CHARGING_DEGRADATION` |
| 3 Fast-charge clustering | `fast_charge_count_24h ≥ 3` AND `corr < 0.70` | `FAST_CHARGE_ACCELERATED` | `FAST_CHARGE_CLUSTER` |
| default | `corr ≥ 0.40` or `dT/dt > 0.56` | `MONITORING`, else `NOMINAL` | — |

`corr = 0.5·min(1, harsh/10) + 0.5·min(1, dT/dt / 1.2)`. A `VerdictNote` (rule evidence + plain-English narrative) is emitted on every verdict flip and every 25 s for non-nominal packs. With `LLM_API_KEY` set, the narrative is refined asynchronously under a strict 2 s timeout; otherwise (or on timeout) the deterministic text ships — the stream is never blocked.

`PipelineStats` every 2 s are **measured**: events/s from cumulative counters piggy-backed on upstream messages, `p95_latency_ms` from `ingested_at` → emit time, `consumer_lag` from KafkaJS `offsetLag`, per-node eps/lag for `ingest, validate, join1, join2, cep, sinks`.

### Join #3 (Stretch) — Station thermal contagion (`ENABLE_STRETCH_CONTAGION`)
Per station, docked batteries sorted by id fill bay slots `0..n−1` (the same canonical layout `SafetyRadar.tsx` draws). Bay `i` is adjacent to `i±1` in the same row of a 4-column grid and `i±4` across rows. When a docked bay has `dT/dt ≥ 0.8 °C/min` **and** an adjacent occupied bay has a correlated rise `≥ 0.3 °C/min`, a `critical` `CONTAGION_RISK` `ThermalAlert` (with `station_id`) is emitted to topic 7 plus an isolation-recommendation `VerdictNote`. Non-adjacent hot pairs are ignored. Rate-limited to 1 per 30 s per hot bay.

## 4. Supabase layer

`supabase/migrations/001_packtrace_schema.sql` creates 13 tables (`battery_passports`, `vehicle_positions`, `custody_segments`, `thermal_history`, `soh_history`, `harsh_events`, `thermal_alerts`, `verdict_notes`, `swap_events`, `pipeline_stats`, `operator_state`, `live_event_log`, `demo_commands`), their indexes, two history-downsampling RPCs and RLS (service-role only).

* `packtracesinkbridge` seeds a realistic 14-day baseline when `battery_passports` is empty, then flushes every 250 ms (alerts/swaps/harsh use `ON CONFLICT DO NOTHING`, preserving `acked` / `escalated`), and prunes every 60 s (`live_event_log` ≤ 2 000 rows / 5 min, `thermal_history` ≤ 7 d, `harsh_events` ≤ 1 500, `thermal_alerts` ≤ 100, `verdict_notes` ≤ 150, `swap_events` ≤ 80).
* `/api/snapshot` hydrates cold starts; `/api/stream` tails `live_event_log`.

## 5. Vercel API surface (all `force-dynamic`)

| Route | Purpose |
|---|---|
| `GET /api/snapshot` | Mock/unconfigured → `createSim().snapshot()` (header `X-PackTrace-Source: mock`). Live → Supabase `Snapshot` + `pinned/flagged/escalated/latestEventId`. Empty DB → sim fallback (`fallback-sim`). |
| `GET /api/stream` | SSE over `live_event_log`; `topics` + `lastEventId` / `Last-Event-ID`; 400 ms poll; heartbeat 12 s; `event: rotate` at 52 s. |
| `POST /api/actions` | `ackAlert · ackBattery · escalate · togglePin · flag` persisted to Supabase. |
| `POST /api/demo/scenario` | Validates scenario (+ optional `x-demo-token`), inserts `demo_commands` row, `202`. |
| `GET /api/health` | mode, Supabase status, pipeline heartbeat age, active batteries, latest event id, topology. Always 200 while the process is alive. |
| `POST /api/agent` | Optional LLM Q&A grounded in evidence; `{ fallback: true }` without a key. |

## 6. Honest limitations

1. **Shared-sandbox 30-minute retention.** The Condense hackathon cluster locks topics at RF 1 / 2 partitions / 30 min. Anything older lives only in Supabase; Kafka is the real-time bus, Supabase is the system of record.
2. **Synthetic telemetry.** The Bengaluru fleet (12 packs, 8 vehicles, 8 drivers, 4 stations) is simulated at 1 Hz with realistic Indian telematics ping cadence — not physical CAN hardware. SoH drift is deterministic per profile so slopes are measurable within a minute; real SoH moves far more slowly.
3. **Bounded 120 s lateness.** Swaps that arrive more than 120 s late are dropped from live processing and require batch reconciliation. Smaller delays are re-slotted correctly.
4. **Serverless SSE bridge.** Vercel functions cannot hold Kafka consumers, so the browser reads `live_event_log` through a 400 ms poll with 52 s rotation (`Last-Event-ID` resume). Latency is therefore ≈ pipeline latency + ≤ 0.4 s, and the log is pruned to ~2 000 rows (clients offline > ~2 min re-hydrate from `/api/snapshot`).
5. **Stretch contagion** is **built and unit-tested** (adjacent vs. non-adjacent bays), gated by `ENABLE_STRETCH_CONTAGION`. Run the Go/No-Go gate (see `user-instructions.md`) before enabling it live; set `false` to treat contagion as a designed future extension.
6. **Verification scope.** Join/CEP/validator logic and the whole producer → kinematics → custody → attribution chain are covered by in-process tests (`cd services && npm test`). Live Kafka, Supabase and Condense deployment require your credentials and were not exercised in the build sandbox.
7. Demo scenarios inject *real raw telemetry* (back-dated swaps, harsh GPS spikes, fast-charge session bursts, hot adjacent bays); the `exonerated` scenario additionally sends a `window_reset` marker that re-baselines the custody window so the verdict can flip in seconds rather than after the 10-minute harsh window expires.

## 7. 90–100 s live demo choreography (live UI entity IDs)

| Time | Action | Expect |
|---|---|---|
| 0–15 s | Open dashboard next to the Condense Pipeline Canvas | Green **Live** pill, calm passports, Pipeline Pulse eps/latency/lag from Condense |
| 15–30 s | Press **D** → **Swap + Re-key**, then **Out-of-order Swap** (target a docked pack, e.g. `PK-2049`) | Re-Key Moment animation; counters unchanged; late swap re-slots the Custody Timeline ("reordered") |
| 30–60 s | Select **`PK-2047`** (`EV-205` · `D-105` Vikram Rao) → **Aggressive Driver** | Raw harsh GPS spikes → harsh count, dT/dt and correlation climb → `DRIVER_ATTRIBUTED` |
| 60–75 s | Open the Verdict card + Evidence modal | Rule checklist, freshly drafted note naming `D-105` |
| 75–90 s | Select **`PK-2044`** (`EV-201` · `D-101` Arjun Mehta) → **Exonerated** | Negative SoH slope under calm driving → `EXONERATED_ROUTE_CHARGING` |
| 90–110 s | **Contagion** (if enabled) | Scroll to Station Safety Radar **`ST-01`**: red arcs between adjacent bays, critical `CONTAGION_RISK` alert recommending bay isolation |

The **Run 90s Choreography** button (live mode) triggers a scripted version of this sequence from the producer.

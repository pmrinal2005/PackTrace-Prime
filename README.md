<div align="center">

# ✦ PACKTRACE PRIME ✦

### *Every Battery Gets a Passport. Every Passport Gets a Verdict.*
**Real-time EV Battery Passport & Thermal Attribution Dashboard · powered by Condense Kafka**

<br/>

[![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript_5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Framer Motion](https://img.shields.io/badge/Framer_Motion-0055FF?style=for-the-badge&logo=framer&logoColor=white)](https://motion.dev)
[![Zustand](https://img.shields.io/badge/Zustand_5-433E38?style=for-the-badge&logoColor=white)](https://zustand-demo.pmnd.rs)
[![Apache Kafka](https://img.shields.io/badge/Apache_Kafka-231F20?style=for-the-badge&logo=apachekafka&logoColor=white)](https://kafka.apache.org)
[![Condense](https://img.shields.io/badge/Condense_Core-5_apps_·_9_topics-7C3AED?style=for-the-badge&logoColor=white)](https://zeliot.in)
[![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com)
[![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://vercel.com/)

<br/>

**🚀 LIVE PROJECT** · [`https://packtraceprimebymrinal.vercel.app/`](https://packtraceprimebymrinal.vercel.app/)

**🎥 Demo Video** · [`https://youtu.be/smMDg-j6vAI`](https://youtu.be/smMDg-j6vAI)

**📦 Repository** · [`github.com/pmrinal2005/PackTrace-Prime`](https://github.com/pmrinal2005/PackTrace-Prime)

---

*A live control room for an EV battery-swap fleet. When a battery overheats or ages faster than expected, PackTrace Prime answers the question that warranty teams, fleet operators and drivers all argue about: **whose fault is it?** It follows each battery across vehicles and swap stations, joins its thermal stream with the driving behaviour of whoever held it at that moment, and issues an explainable verdict (driver, route and charging, fast-charge clustering, or nominal) with the evidence attached.*

</div>

---

## 📖 Table of Contents

1. [The Name: PackTrace Prime](#-1-the-name-packtrace-prime)
2. [Project Overview](#-2-project-overview)
3. [Why PackTrace Prime Stands Apart](#-3-why-packtrace-prime-stands-apart)
4. [The Operator Journey: Dashboard Walkthrough](#-4-the-operator-journey-dashboard-walkthrough)
5. [Architecture: Five Condense Apps, Nine Topics, One Verdict](#-5-architecture-five-condense-apps-nine-topics-one-verdict)
6. [The Verdict Engine: Joins, Windows and CEP Rules](#-6-the-verdict-engine-joins-windows-and-cep-rules)
7. [Tech Stack](#-7-tech-stack)
8. [Feature Catalogue](#-8-feature-catalogue)
9. [Project Structure](#-9-project-structure)
10. [API Surface](#-10-api-surface)
11. [Data Model](#-11-data-model)
12. [Live Verification and Test Coverage](#-12-live-verification-and-test-coverage)
13. [User Guide](#-13-user-guide)
14. [Local Development](#-14-local-development)
15. [Deployment (Vercel, Condense, Supabase)](#-15-deployment-vercel-condense-supabase)
16. [Configuration Reference](#-16-configuration-reference)
17. [Guardrails Compliance Matrix](#-17-guardrails-compliance-matrix)
18. [Honest Limitations](#-18-honest-limitations)
19. [Roadmap](#-19-roadmap)

---

## ✦ 1. The Name: PackTrace Prime

> **Pack · Trace · Prime**

| Root | Meaning | Why it matters here |
|---|---|---|
| **Pack** | The battery pack, the most expensive and most safety-critical component of an EV. | Every pack is a first-class entity with its own identity, health, history and verdict. It is never reduced to a field on a vehicle row. |
| **Trace** | To follow something through every hand it passes through. | In a swap network a pack hops between vehicles, drivers and stations all day. PackTrace re-keys all telemetry to the *battery*, so its story never breaks at a swap. |
| **Prime** | First, primary, the authoritative record. | The Battery Passport is the single source of truth that finance, operations and safety teams can all point to when a warranty or incident question comes up. |

**PackTrace Prime** is the *authoritative passport of a battery's life*. It is built for the operator who needs to separate a driver who is abusing a pack from a route or a charger that is wearing it out.

---

## ✦ 2. Project Overview

Battery-swapping fleets (two- and three-wheelers, delivery vans, cabs) break the assumption that a battery belongs to a vehicle. A pack that overheats on Tuesday may have been charged fast at Station A, ridden hard by Driver X, swapped at Station B and handed to Driver Y, all within a day. Telematics platforms key everything on `vehicle_id`, so the moment the swap happens the history of the pack is orphaned. The result is guesswork:

- **Warranty disputes.** Is the SoH decline a manufacturing defect, a driver problem or a charging-policy problem?
- **Safety blind spots.** A thermal runaway risk at a charging bay is invisible when each pack is judged in isolation.
- **Unfair driver blame.** Without evidence, an operator can penalise the wrong person.

**PackTrace Prime** fixes this with a streaming pipeline and a dashboard:

> A synthetic Bengaluru fleet (**12 packs · 8 vehicles · 8 drivers · 4 swap stations**) emits 1 Hz GPS, BMS and swap telemetry into **Condense Kafka**. Five stream-processing apps validate the data, derive harsh-driving events, **atomically re-key a battery's counters at every swap** (tolerating out-of-order arrivals), attribute thermal stress to the vehicle and driver that held the pack inside the *custody window*, and run **Complex Event Processing (CEP)** rules to issue a verdict, an alert and a plain-English narrative. A sink bridge persists everything to **Supabase**, and a **serverless Next.js 16 dashboard on Vercel** streams it to the operator over SSE.

The UI runs in two interchangeable modes:

| Mode | Trigger | Data path |
|---|---|---|
| **Mock** (zero-risk default) | `NEXT_PUBLIC_MOCK` unset or not `0` | In-browser simulator (`src/lib/mock.ts`). The whole UI works with no backend at all. |
| **Live** | `NEXT_PUBLIC_MOCK=0` | Condense Kafka (5 apps, 9 topics) → Supabase → Next.js API routes (SSE) → dashboard |

If Live mode has no usable data yet, the dashboard falls back to a **clearly labelled in-browser simulator** (a *Simulated* chip plus a banner with the exact diagnosis) and **hands over to real data automatically** the moment Supabase serves it. It never freezes and it never silently pretends.

---

## ✦ 3. Why PackTrace Prime Stands Apart

1. **The battery is the primary key, not the vehicle.** Cycle counts and thermal minutes live on the *battery key* and are carried through every swap. They are never reset (see *Join #1*).
2. **Causal attribution, not just monitoring.** Thermal data is joined with the kinematics of the exact vehicle and driver in the active custody window. The output is a *verdict* (who or what is responsible), not just an alert.
3. **Three verdict classes plus two states, all explainable.** `DRIVER_ATTRIBUTED`, `EXONERATED_ROUTE_CHARGING`, `FAST_CHARGE_ACCELERATED`, `MONITORING`, `NOMINAL`. Each one ships with a rule-by-rule evidence checklist and a narrative.
4. **Fair to drivers by design.** An *exoneration* is a first-class outcome. A pack that is degrading under calm driving is attributed to route or charging, not to the person holding it.
5. **Out-of-order tolerant.** Swaps that arrive up to 120 s late are re-slotted chronologically into the custody ledger. Duplicate swaps are idempotent.
6. **Station thermal contagion (stretch join).** A hot bay next to a warming bay raises a `CONTAGION_RISK` critical alert with an isolation recommendation, using the same bay adjacency layout that the Safety Radar draws.
7. **Honest by construction.** Pipeline Pulse metrics (events/s, p95 latency, consumer lag) are *measured*, not animated. The UI tells you when it is simulated, stale or reconnecting.
8. **Deterministic first, LLM optional.** Every verdict and narrative is rule-driven. An OpenAI-compatible LLM can refine the prose under a strict 2 s timeout, but the stream is never blocked and the product works fully without a key.
9. **Operator-grade UX.** Command palette (`⌘/Ctrl + K`), keyboard shortcuts, light and dark themes, evidence export, a Demo Director for scripted scenarios, and a mobile verdict bar.
10. **Zero PII.** All telemetry is synthetic. Credentials only ever come from environment variables.

---

## ✦ 4. The Operator Journey: Dashboard Walkthrough

The app is a single-page command center. It loads dynamically on the client (`ssr: false`) with an *Initializing PackTrace Prime…* splash, then streams.

### Fold 1: *The selected battery at a glance*

| Panel | What the operator sees |
|---|---|
| **Hero Passport** | The selected pack's identity, chemistry, capacity, current vehicle and driver, SoC, SoH and a 3D battery-pack visual. |
| **Pack Anatomy** | Per-module temperature and cell-voltage spread. |
| **Health Gauge** | SoH with a **warranty floor notch at 80 %** and the weekly SoH slope. |
| **Pack Status** | Pack temperature, dT/dt, charge current, cycle count, fast-charge count and freshness. |
| **Attribution Agent** | Ask questions about the verdict (press `/`). Answers are instant and deterministic. With `LLM_API_KEY` set, `/api/agent` can enrich them. |
| **Verdict Card** | The verdict status, confidence and correlation score, plus a mobile sticky verdict bar. |
| **Quick Actions** | *Acknowledge*, *Flag Inspection*, *Pin Battery*, *Export Evidence*. All persisted to Supabase in Live mode. |
| **Custody Window** | Who held the pack, since when, and the harsh-event rate inside that window. |
| **Last Swap Handoff** | The most recent swap and the counters that were carried over. |
| **Why this Verdict? / Attribution Note** | The rule checklist (thermal derivative, harsh events, fast-charge cluster, SoH slope, correlation) and the narrative. |

### Fold 2: *Fleet-wide situational awareness*

| Panel | Purpose |
|---|---|
| **Custody Timeline** | The full ledger of segments per battery: vehicle, driver, start and end, SoH delta, average temperature, harsh events, verdict. Late swaps visibly re-slot (*reordered*). |
| **Live Geofence Map** | Vehicles over the Bengaluru bounding box, coloured by the verdict of the mounted battery, with the four stations. |
| **Thermal Risk Alert Feed** | Newest-first alerts with severity, acknowledgement and escalation. |
| **Fleet Passport Grid** | All 12 passports at once with risk colour, SoH, temperature and verdict. |
| **Driver × Battery Correlation Matrix** | Cell colour is the correlation of harsh-event rate with thermal rise for each driver and battery pair. |
| **Pipeline Pulse** | Measured eps, p95 latency and consumer lag for `ingest → validate → join #1 → join #2 → CEP → sinks`. |
| **Station Safety Radar** | Bay-level view of a station with adjacency arcs between hot neighbouring bays. |

### Overlays and power tools

- **Command Palette** (`⌘/Ctrl + K`): jump to any battery, vehicle, driver or station.
- **Passport Drawer** and **Evidence Modal**: deep dive plus a printable and exportable evidence trail.
- **Re-Key Moment**: an animated explanation of an atomic swap, showing the key moving from one vehicle to another while counters stay on the battery.
- **Demo Director** (`D`): fire scripted scenarios (`aggressive`, `exonerated`, `swap`, `ooo`, `fastcharge`, `contagion`, `choreography`) and a *Drop connection* resilience test.
- **Live Status Banner**: honest messaging when the UI is simulated, stale or reconnecting.
- **Settings Panel**: theme, depot scope (`All`, `South`, `East`) and sidebar pinning.

---

## ✦ 5. Architecture: Five Condense Apps, Nine Topics, One Verdict

```mermaid
flowchart LR
  subgraph Condense["Condense Core · 5 custom apps (one image, SERVICE_NAME dispatch)"]
    P["packtraceproducer<br/>Custom Input Connector"]
    K["packtracekinematics<br/>Custom Transform"]
    C["packtracecustody<br/>Custom Transform · JOIN #1"]
    A["packtraceattribution<br/>Custom Transform · JOIN #2 + CEP + JOIN #3"]
    S["packtracesinkbridge<br/>Custom Output Connector"]
  end
  subgraph Kafka["Condense Kafka · 9 topics · 2 partitions · 30 min retention"]
    T1[(raw_vehicle_gps)]
    T2[(raw_bms_telemetry)]
    T3[(raw_swap_events)]
    T4[(driver_kinematics)]
    T5[(custody_state)]
    T6[(battery_health_passport)]
    T7[(thermal_risk_alerts)]
    T8[(attribution_verdict_notes)]
    T9[(ui_telemetry_events)]
  end
  DB[("Supabase Postgres<br/>13 tables")]
  V["Vercel · Next.js 16<br/>/api/snapshot · /api/stream · /api/actions<br/>/api/demo/scenario · /api/health · /api/agent"]
  UI["Dashboard · 30+ components"]

  P --> T1 & T2 & T3
  T1 --> K --> T4
  K --> T9
  T2 & T3 & T4 --> C --> T5
  C --> T9
  T5 & T4 --> A --> T6 & T7 & T8 & T9
  T6 & T7 & T8 & T9 --> S --> DB
  DB -- "live_event_log tail · 400 ms" --> V --> UI
  UI -- "quick actions" --> V --> DB
  UI -- "Demo Director" --> V -- "demo_commands · poll 1 s" --> P
  DB -. "restore on boot" .-> C
  DB -. "seed 14-day baseline if empty" .-> S
```

> All topic names carry the `swapstate_` prefix (omitted in the diagram for readability). Because adjacent apps read and write matching topics, Condense Core materialises this exact directed graph on its Pipeline Canvas.

### Data flow in plain words

```
 Synthetic fleet (1 Hz)  ─►  swapstate_raw_vehicle_gps / raw_bms_telemetry / raw_swap_events
        │
        ▼
 KINEMATICS   validate schema · bounds-check · derive accel / braking / cornering → harsh flags
        │
        ▼
 CUSTODY      JOIN #1: BMS × swaps × kinematics → atomic battery re-key, custody ledger,
        │                120 s event-time watermark, idempotent swaps
        ▼
 ATTRIBUTION  JOIN #2: custody × kinematics in the active custody window
        │     windows: 60 s tumbling · 90 s peak dT/dt · 3 min SoH slope · 10 min harsh · 24 h fast-charge
        │     CEP rules → verdict · alert · narrative (LLM optional, 2 s timeout)
        │     JOIN #3 (stretch): station thermal contagion between adjacent bays
        ▼
 SINKBRIDGE   batched 250 ms upserts into Supabase · baseline seeder · pruner
        ▼
 Supabase  ─►  /api/snapshot (cold-start hydrate)  +  /api/stream (SSE tail of live_event_log)  ─►  Dashboard
```

### Topic inventory

| # | Topic | Key | Producer | Consumer(s) |
|:-:|---|---|---|---|
| 1 | `swapstate_raw_vehicle_gps` | `vehicle_id` | packtraceproducer | packtracekinematics |
| 2 | `swapstate_raw_bms_telemetry` | `battery_id` | packtraceproducer | packtracecustody |
| 3 | `swapstate_raw_swap_events` | `vehicle_id` (`station_id` for bay snapshots) | packtraceproducer | packtracecustody |
| 4 | `swapstate_driver_kinematics` | `vehicle_id` | packtracekinematics | packtracecustody, packtraceattribution |
| 5 | `swapstate_custody_state` | `battery_id` | packtracecustody | packtraceattribution |
| 6 | `swapstate_battery_health_passport` | `battery_id` | packtraceattribution | packtracesinkbridge |
| 7 | `swapstate_thermal_risk_alerts` | `battery_id` | packtraceattribution | packtracesinkbridge |
| 8 | `swapstate_attribution_verdict_notes` | `battery_id` | packtraceattribution | packtracesinkbridge |
| 9 | `swapstate_ui_telemetry_events` | `entity_id` | kinematics, custody, attribution | packtracesinkbridge |

All topics: **2 partitions, 30 minute retention**. Consumer groups: `swapstate_cg_kinematics`, `swapstate_cg_custody`, `swapstate_cg_attribution`, `swapstate_cg_sinkbridge`. A spare 10th slot, `swapstate_station_contagion_alerts`, can be enabled with `CONTAGION_DEDICATED_TOPIC`. Contagion alerts are *always* also emitted in `ThermalAlert` shape on topic 7, so the existing alert UI needs no changes.

### Why Supabase sits in the middle

Vercel functions cannot hold long-lived Kafka consumers, and the shared Condense cluster retains only 30 minutes. Supabase therefore plays two roles: it is the **system of record** (7 to 14 days of history, operator state) and the **bridge** between a Kafka world and a serverless UI. The browser reads a pruned `live_event_log` through a 400 ms poll with SSE rotation and `Last-Event-ID` resume.

---

## ✦ 6. The Verdict Engine: Joins, Windows and CEP Rules

### Join #1: Custody re-keying (`services/src/custody/logic.ts`)

Inputs are BMS, swap events and kinematics. State (restored from Supabase on boot, so a pod restart never wipes history) is per-battery counters, a full custody-segment ledger and per-station bay maps.

- **Atomic re-key on swap.** On `GEOFENCE_SWAP` at time `T`: close the removed battery's segment at `T`, dock it at the station, then open a segment for the inserted battery, bound to its `vehicle_id` and `driver_id` and anchored at `T`. Counters (`cycles`, `thermal_minutes`) live on the *battery key* and are **carried, never reset**. The swap event ships them as `carried_counters`.
- **Out-of-order swaps with a 120 s watermark.** `watermark = max(event time seen on BMS, ingest time)` and `lateness = watermark − swap_ts`. If `lateness > 5 s` (or the producer flagged `late_by_ms`) the swap is marked `reordered`. If `lateness > 120 000 ms` it is dropped for batch reconciliation. A late swap is **re-slotted chronologically**, with segments closed and opened at `swap_ts` rather than arrival time. Duplicate swaps are idempotent via the key `battery_inserted | vehicle_id | swap_ts`.

### Kinematics: harsh-driving derivation (`services/src/kinematics/logic.ts`)

A stateless validator rejects malformed records (missing ids, unknown vehicle, coordinates outside the Bengaluru bounds, speed outside 0 to 160 km/h, bad heading or timestamp). Valid consecutive 1 Hz pings produce derivatives:

| Event | Threshold |
|---|---|
| `harsh_accel` | acceleration ≥ **9 km/h per s** |
| `harsh_brake` | acceleration ≤ **−11 km/h per s** |
| `harsh_corner` | heading rate ≥ **30 °/s**, only above **15 km/h** |
| Staleness guard | previous ping older than **10 s** produces no derivatives |

Severity is normalised to **0.40 – 1.00**. The producer can inject roughly 1 malformed record per 200 events (`INJECT_MALFORMED_TEST`) to demonstrate live schema validation.

### Join #2: Causal attribution (`services/src/attribution/logic.ts`)

The re-keyed battery state is joined with the kinematics of **the vehicle and driver that held the battery in the active custody window** (`custody_since → now`; harsh events are counted over the trailing 10 min).

| Window | Computation |
|---|---|
| **Tumbling 60 s** | Average pack temperature, SoC delta, mean charge and discharge current (feeds `charge_current_a`). |
| **Sliding 5 min buffer** | `dT/dt` as the OLS slope of the trailing 45 s, reported as the **peak over the trailing 90 s** (robust to coolant pulses). |
| **Sliding 3 min** | SoH slope (OLS, scaled to %/week). Falls back to the restored value for the first 20 s after a cold start. |
| **Sliding 10 min** | Harsh-event count and rate per hour inside the custody window. |
| **Rolling 24 h** | Distinct `fast_charge_session_id`s give `fast_charge_count_24h`. |

### CEP rules and thresholds (`src/lib/verdict.ts` mirrored in `services/src/shared/verdict.ts`)

```
corr = 0.5 · min(1, harsh / 10)  +  0.5 · min(1, max(0, dT/dt) / 1.2)
```

| Threshold | Value |
|---|---|
| Thermal derivative (`dtdt`) | **0.8 °C/min** |
| Harsh events in window | **5** |
| Fast charges in 24 h | **3** |
| SoH slope | **−0.35 %/week** |
| Correlation | **0.60** |
| Warranty SoH floor (gauge notch) | **80 %** |

Rules are evaluated in this precedence order (first match wins):

| # | Condition | Verdict | Alert type |
|:-:|---|---|---|
| 1 | `fast_charge_count_24h ≥ 3` **and** `corr < 0.70` | `FAST_CHARGE_ACCELERATED` | `FAST_CHARGE_CLUSTER` |
| 2 | `corr ≥ 0.60` **and** (`slope ≤ −0.35` **or** `dT/dt > 0.80`) | `DRIVER_ATTRIBUTED` | `DRIVING_INDUCED_STRESS` (names `vehicle_id` and `driver_id`, at most 1 per 30 s per battery unless severity escalates) |
| 3 | `slope ≤ −0.35` **and** `corr < 0.40` | `EXONERATED_ROUTE_CHARGING` | `ROUTE_CHARGING_DEGRADATION` |
| 4 | `corr ≥ 0.40` **or** `dT/dt > 0.56` | `MONITORING` | none |
| 5 | otherwise | `NOMINAL` | none |

**Confidence** is computed per class from the correlation, slope and fast-charge excess, then clamped to `[0.30, 0.99]`. **Risk level** is a separate thermal scale: `critical` at ≥ 50 °C or dT/dt ≥ 1.5, `risk` at ≥ 43 °C or ≥ 1.0, `watch` at ≥ 37 °C or ≥ 0.6, otherwise `nominal`.

Every verdict flip, and every 25 s for non-nominal packs, produces a **`VerdictNote`** holding the evidence array and a plain-English narrative. With `LLM_API_KEY` set, the narrative is refined asynchronously under a strict **2 s** timeout. On timeout, or without a key, the deterministic text ships.

`PipelineStats` every 2 s are **measured**: events/s from cumulative counters piggy-backed on upstream messages, `p95_latency_ms` from `ingested_at` to emit time, and `consumer_lag` from KafkaJS `offsetLag`, with per-node eps and lag for `ingest, validate, join1, join2, cep, sinks`.

### Join #3 (stretch): Station thermal contagion

Per station, docked batteries sorted by id fill bay slots `0..n−1`, the same canonical layout the Safety Radar draws. Bay `i` is adjacent to `i±1` in the same row of a 4-column grid and `i±4` across rows. When a docked bay has `dT/dt ≥ 0.8 °C/min` **and** an adjacent occupied bay shows a correlated rise `≥ 0.3 °C/min`, a `critical` `CONTAGION_RISK` alert (with `station_id`) is emitted, together with an isolation-recommendation note. Non-adjacent hot pairs are ignored, and alerts are rate-limited to 1 per 30 s per hot bay. Toggle with `ENABLE_STRETCH_CONTAGION`.

---

## ✦ 7. Tech Stack

<div align="center">

| Layer | Technology | Why |
|---|---|---|
| **Framework** | Next.js 16 (App Router), React 19 | One project hosts the dashboard and every serverless API route (REST + SSE) |
| **Language** | TypeScript 5.9 (strict) | Shared, typed contracts (`BatteryPassport`, `ThermalAlert`, `VerdictNote`, …) across UI and services |
| **UI state** | Zustand 5 | Cards talk only to the store, so swapping data adapters (mock, live, fallback) needs zero UI changes |
| **Styling and motion** | Tailwind CSS 4 (`@tailwindcss/postcss`), Framer Motion, `lucide-react`, `clsx`, `tailwind-merge` | Dark and light themes, container queries, spring-physics overlays |
| **Fonts** | Inter, Sora, Geist Mono | Readable UI plus tabular numerals for telemetry |
| **Stream processing** | **Condense Core** (Apache Kafka), `kafkajs` 2 | 5 custom apps (input connector, 3 transforms, output connector) with a visible Pipeline Canvas |
| **Persistence** | **Supabase** Postgres via `@supabase/supabase-js` | System of record, RLS locked to the service role, bridge for serverless |
| **Optional AI** | Any OpenAI-compatible chat-completions API | Narrative and Q&A refinement. Never required, never blocking |
| **Container** | Docker (multi-stage, Node 20 build, Node 22 runtime) | One image runs all five Condense apps through `SERVICE_NAME` |
| **Testing** | Node's built-in test runner via `tsx --test` | 18 tests across validator, joins, CEP parity and an in-process end-to-end pipeline |
| **Hosting** | Vercel (dashboard and API) | Services are excluded from the Vercel build |

</div>

> The root `package.json` also lists `drizzle-orm`, `pg` and `drizzle-kit` from the starter template. The running app does not use them: all persistence goes through `@supabase/supabase-js`.

---

## ✦ 8. Feature Catalogue

### Streaming and attribution

| Area | Highlights |
|---|---|
| **Battery Passport** | Chemistry, capacity, SoC, SoH, SoH slope, pack temperature, dT/dt, cell voltage spread, per-module readings, charge current, cycle count, fast-charge flag and count, current vehicle, driver and station, custody start, carried counters, risk and verdict. |
| **Atomic re-keying** | Battery-keyed counters, custody ledger, idempotent swaps, 120 s lateness tolerance with chronological re-slotting. |
| **Driver kinematics** | Schema validation plus derived harsh acceleration, braking and cornering from raw GPS. |
| **Verdict engine** | Five verdict states, confidence scoring, rule-by-rule evidence, narratives, alert de-duplication. |
| **Contagion detection** | Adjacent-bay thermal propagation with isolation recommendation (stretch). |
| **Measured pipeline telemetry** | Real eps, p95 latency and consumer lag per node. |

### Dashboard and operations

| Area | Highlights |
|---|---|
| **Resilience** | Auto-reconnect with `Last-Event-ID`, a stream reopened after 45 s of silence, and a *Drop connection* demo control. |
| **Honest status** | Top-bar chip (`Live 0–2s`, `Simulated`, `Stale Ns`) and a banner naming the exact diagnosis. |
| **Operator actions** | Acknowledge, escalate, pin, flag for inspection and export evidence. Persisted in Live mode. |
| **Navigation** | Collapsible sidebar (Overview, Batteries, Custody, Alerts, Verdicts, Stations, Pipeline, Settings), command palette, keyboard shortcuts. |
| **Scopes** | `Bengaluru · All depots`, `South` (ST-01, ST-04), `East` (ST-02, ST-03). |
| **Demo tooling** | Seven server-side scenarios that inject *real raw telemetry*, and a scripted 90 s choreography. |
| **Diagnostics** | `/api/health` with key-role detection, grant diagnosis, pipeline heartbeat and an optional write probe. `scripts/verify-live.sh` automates the checks. |

### The simulated fleet

| Entity | Count | Notes |
|---|:-:|---|
| Battery packs | 12 | Ids such as `PK-2044`, `PK-2047`, `PK-2049` |
| Vehicles | 8 | `EV-201` … `EV-208` |
| Drivers | 8 | `D-101` … `D-108` with hidden aggression profiles used only by the simulator |
| Stations | 4 | Koramangala (8 bays), Indiranagar (6), Whitefield (6), HSR Layout (6) |

---

## ✦ 9. Project Structure

```
PackTrace-Prime/
├── src/                              # Next.js dashboard (deployed to Vercel)
│   ├── app/
│   │   ├── layout.tsx                #   fonts, metadata, global CSS
│   │   ├── page.tsx                  #   client-only dynamic load of <App/>
│   │   └── api/
│   │       ├── snapshot/route.ts     #   cold-start hydrate (Supabase or simulator)
│   │       ├── stream/route.ts       #   SSE over live_event_log
│   │       ├── actions/route.ts      #   ack · escalate · pin · flag
│   │       ├── demo/scenario/route.ts#   Demo Director → demo_commands
│   │       ├── agent/route.ts        #   optional LLM Q&A (fallback-safe)
│   │       └── health/route.ts       #   mode, Supabase, pipeline, diagnosis
│   ├── App.tsx                       #   layout, shortcuts, overlays
│   ├── components/
│   │   ├── shell/                    #   Sidebar · TopBar · ThemeToggle · LiveStatusBanner
│   │   ├── hero/                     #   HeroPassport · BatteryPack (3D)
│   │   ├── cards/                    #   PackAnatomy · HealthGauge · PackStatus · VerdictCard …
│   │   ├── fold2/                    #   CustodyTimeline · LiveMap · AlertFeed · FleetGrid …
│   │   └── overlays/                 #   CommandPalette · DemoDirector · PassportDrawer · EvidenceModal
│   ├── lib/                          #   types · store · stream · mock · verdict · selectors · config · evidence
│   └── db/                           #   starter-template Drizzle files (unused by the app)
├── services/                         # Condense microservices (own package.json, not in the Vercel build)
│   └── src/
│       ├── producer/                 #   1 Hz synthetic fleet + Demo-Director command poller
│       ├── kinematics/               #   validator + harsh-driving derivation
│       ├── custody/                  #   Join #1 (atomic re-key, 120 s watermark)
│       ├── attribution/              #   Join #2 + windows + CEP + stretch Join #3 (+ llm.ts)
│       ├── sinkbridge/               #   Supabase writer, baseline seeder, pruner
│       ├── shared/                   #   types · config · verdict mirror · kafka · supabase · preflight · seeder
│       ├── __tests__/                #   pipeline.test.ts · e2e-sim.test.ts (18 tests)
│       ├── dev-all.ts                #   run all 5 services locally
│       └── index.ts                  #   SERVICE_NAME dispatcher + /health probe
├── supabase/migrations/              # 001_packtrace_schema.sql · 002_service_role_grants.sql
├── scripts/verify-live.sh            # one-shot live-pipeline verification
├── Dockerfile                        # one image for all 5 Condense apps
├── vercel.json · next.config.ts · tsconfig.json · eslint.config.mjs · postcss.config.mjs
├── ARCHITECTURE.md                   # deep dive: topics, joins, limitations, demo choreography
├── user.md                           # manual go-live checklist and root-cause notes
└── .env.example                      # every environment variable, documented
```

`services/` is excluded from the root `tsconfig.json`, so Vercel never compiles worker code.

---

## ✦ 10. API Surface

All routes are `force-dynamic` and `no-store`.

| Route | Method | Purpose |
|---|:-:|---|
| `/api/snapshot` | GET | Mock or unconfigured returns `createSim().snapshot()` (header `X-PackTrace-Source: mock`). Live returns the Supabase `Snapshot` plus `pinned`, `flagged`, `escalated` and `latestEventId` (`supabase`). An empty or erroring DB returns the simulator frame (`fallback-sim`, with `X-PackTrace-Reason`). |
| `/api/stream` | GET (SSE) | Tails `live_event_log`. Query `topics` and `lastEventId` (or the `Last-Event-ID` header). 400 ms poll, 12 s heartbeat, `event: rotate` at 52 s for serverless-safe resume. |
| `/api/actions` | POST | `ackAlert`, `ackBattery`, `escalate`, `togglePin`, `flag`, persisted in Supabase. |
| `/api/demo/scenario` | POST | Validates `scenario` (`aggressive`, `exonerated`, `swap`, `ooo`, `fastcharge`, `contagion`, `choreography`) and an optional `x-demo-token`, inserts a `demo_commands` row, returns `202`. |
| `/api/health` | GET | Mode, Supabase status and latency, key role, pipeline heartbeat age, active batteries, latest event id, topology. `?probe=write` also proves the key can write. Always 200 while the process is alive. |
| `/api/agent` | POST | Optional LLM Q&A grounded strictly in the evidence context. Returns `{ fallback: true }` without a key, on a bad body or on timeout (4 s). |

The stream carries eight event topics: `passport`, `alert`, `note`, `swap`, `pos`, `pipeline`, `segment`, `harsh`.

---

## ✦ 11. Data Model

### Supabase (13 tables, RLS on, service-role only)

| Table | Holds |
|---|---|
| `battery_passports` | Current passport per battery |
| `vehicle_positions` | Latest position, speed and heading per vehicle |
| `custody_segments` | Ledger of who held which battery and when |
| `thermal_history` | Temperature and dT/dt time series (kept 7 days) |
| `soh_history` | SoH series (feeds the downsampled history RPCs) |
| `harsh_events` | Derived harsh acceleration, braking and cornering (latest 1 500) |
| `thermal_alerts` | Alerts with `acked` and `escalated` state (latest 100) |
| `verdict_notes` | Evidence-backed narratives (latest 150) |
| `swap_events` | Swap handoffs and carried counters (latest 80) |
| `pipeline_stats` | Measured eps, latency and lag |
| `operator_state` | Pins and inspection flags |
| `live_event_log` | Ordered event tail for SSE (≤ 2 000 rows, 5 min) |
| `demo_commands` | Queue read by the producer to trigger scenarios |

Migration `001` creates the tables, indexes, two history-downsampling RPCs and RLS. Migration `002` adds explicit `GRANT`s for `service_role` and revokes `anon` and `authenticated`, because Supabase stopped auto-granting privileges on new `public` tables on 2026-10-30. `packtracesinkbridge` flushes every 250 ms (alerts, swaps and harsh events use `ON CONFLICT DO NOTHING`, preserving `acked` and `escalated`) and prunes every 60 s. When `battery_passports` is empty it seeds a realistic **14-day baseline**.

### Core TypeScript contracts (`src/lib/types.ts`)

```ts
type VerdictStatus =
  | 'DRIVER_ATTRIBUTED' | 'EXONERATED_ROUTE_CHARGING'
  | 'FAST_CHARGE_ACCELERATED' | 'MONITORING' | 'NOMINAL';

type Risk = 'nominal' | 'watch' | 'risk' | 'critical';

interface BatteryPassport { battery_id; chemistry; capacity_kwh; soc; soh; soh_slope_per_week;
  pack_temp_c; thermal_derivative_c_per_min; cell_voltage_spread_mv; charge_current_a;
  cycle_count; fast_charge_count_24h; modules[]; current_vehicle_id; current_driver_id;
  docked_station_id; custody_since; carried_counters; risk; verdict; … }

interface ThermalAlert { alert_id; battery_id; severity; type; thermal_derivative; threshold;
  vehicle_id?; driver_id?; station_id?; acked; … }

interface VerdictNote { note_id; battery_id; status; correlation_score; confidence;
  narrative; evidence: Evidence[]; window: { vehicle_id; driver_id; start; end } }
```

---

## ✦ 12. Live Verification and Test Coverage

### Live deployment probe

Snapshot of `GET /api/health` on the production deployment (2026-11-29):

<div align="center">

| Field | Value |
|---|---|
| `mode` | `live` |
| `status` | `healthy` |
| `supabase.status` | `connected` |
| `key.role` / `privileged` | `sb_secret` / `true` |
| `pipeline` | `flowing` |
| `latest_event_age_ms` | ~1 400 (events arriving every second) |
| `active_batteries` | `12` |
| `topology` | 9 topics · 5 apps · 4 consumer groups · 2 partitions · 30 min retention |

</div>

### Automated tests (`cd services && npm test`, 18 tests)

| Suite | What it proves |
|---|---|
| `pipeline.test.ts` (13) | The validator accepts good pings and drops malformed ones. Harsh flags are derived with severity in 0.40 – 1.00. Producer raw GPS always passes validation. Join #1, Join #2 and Join #3 behave as specified. **CEP parity**: the services' verdict copy matches the UI's `verdict.ts` on a dense grid of inputs. |
| `e2e-sim.test.ts` (5) | The whole in-process chain (producer → kinematics → custody → attribution) reproduces the fleet story. The steady state is as intended. `aggressive` flips a nominal pack to `DRIVER_ATTRIBUTED` within ~90 s. `exonerated` flips an attributed pack back within ~2.5 min. Swap and out-of-order swap keep counters and re-key. `fastcharge` gives `FAST_CHARGE_ACCELERATED`. `contagion` gives `CONTAGION_RISK` at `ST-01`. |

### One-shot live check

```bash
./scripts/verify-live.sh https://packtraceprimebymrinal.vercel.app
```

It checks mode, Supabase connectivity, key role, pipeline state, the `x-packtrace-source` header of `/api/snapshot`, and samples the SSE stream. It exits non-zero on the first failing check.

---

## ✦ 13. User Guide

1. Open the dashboard. The top-bar chip shows **Live** when the Condense pipeline is feeding real data, or **Simulated** when it is running the labelled in-browser simulator.
2. Pick a battery from the **Fleet Passport Grid**, the **Live Geofence Map** or the command palette. The whole of fold 1 re-centres on it.
3. Read the **Verdict Card**, then open **Why this Verdict?** to see which rules passed and which did not, with the actual numbers against their baselines.
4. Ask the **Attribution Agent** a question (press `/`), for example *"Why is this pack attributed to the driver?"*
5. Scrub the **Custody Timeline** to see which vehicle and driver held the pack, and where swaps were re-slotted.
6. Act: **Acknowledge** an alert, **Flag Inspection**, **Pin** a pack you want to watch, or **Export Evidence** for a warranty file.
7. Watch **Station Safety Radar** for adjacent hot bays and **Pipeline Pulse** to see the health of the data path itself.

### Keyboard shortcuts

| Keys | Action |
|---|---|
| `⌘ / Ctrl + K` | Command palette (batteries, vehicles, drivers, stations) |
| `/` | Focus the Attribution Agent input |
| `D` | Toggle the Demo Director |
| `G` then `A` | Jump to the Alert Feed |
| `Esc` | Close any overlay |

---

## ✦ 14. Local Development

```bash
git clone https://github.com/pmrinal2005/PackTrace-Prime && cd PackTrace-Prime

# 1. Dashboard in mock mode: works with zero configuration
npm install
npm run dev                 # http://localhost:3000

# 2. Quality gates for the dashboard
npm run typecheck           # tsc --noEmit
npm run lint
npm run build

# 3. Backend services: type-check, test, build
cd services
npm install
npm test                    # 18 tests: validator, Join #1/#2/#3, CEP parity, in-process pipeline
npm run build

# 4. Run all five services locally against Condense Kafka (needs .env, see .env.example)
npm run dev:all
```

To run the dashboard in Live mode locally, copy `.env.example` to `.env`, set `NEXT_PUBLIC_MOCK=0`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then restart. `NEXT_PUBLIC_MOCK` is baked into the client bundle at build time.

| Where | Command | What |
|---|---|---|
| root | `npm run dev` / `build` / `start` | Next.js dev, production build, production server |
| root | `npm run lint` | ESLint |
| root | `npm run typecheck` | `tsc --noEmit` |
| `services/` | `npm test` | All unit and in-process integration tests |
| `services/` | `npm run build` / `typecheck` | Compile to `dist/` or type-check only |
| `services/` | `npm run dev:all` | The five services locally |

---

## ✦ 15. Deployment (Vercel, Condense, Supabase)

### 1. Supabase
1. Create a project.
2. In the SQL editor run `supabase/migrations/001_packtrace_schema.sql`, then `002_service_role_grants.sql`.
3. Copy the bare project URL and the **service-role secret** (`sb_secret_…`, or the legacy `eyJ…` JWT with `role=service_role`). The anon or publishable key is the wrong key.

### 2. Vercel (dashboard and API)
- **Framework**: Next.js. **Install**: `npm install` (pinned in `vercel.json`, so do not switch it to `npm ci`). **Build**: `npm run build`.
- **Environment variables** (only three are required):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_MOCK` | `0` (the exact string; it is baked in at build time) |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | your service-role secret |

- Optional: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` (agent answers) and `DEMO_ADMIN_TOKEN` (protects the scenario endpoint).
- After changing any variable, redeploy with **"Use existing Build Cache" unticked**.
- The browser never talks to Supabase. `NEXT_PUBLIC_SUPABASE_*`, `DATABASE_URL` and `KAFKA_*` are not needed on Vercel.

### 3. Condense (the stream processors)
1. Create the **9 topics** (names above, 2 partitions, 30 min retention). Auto-create is disabled by the ACL.
2. Build the **same Docker image** once and deploy it **5 times**, setting `SERVICE_NAME` to `producer`, `kinematics`, `custody`, `attribution` and `sinkbridge` respectively.
3. Give every app the `KAFKA_*` variables. Give `sinkbridge` and `producer` the Supabase variables (they write and poll). Supabase variables are recommended on the others for state restore.
4. Restart in this order: `sinkbridge`, `producer`, `kinematics`, `custody`, `attribution`.
5. Read the first lines of the `packtracesinkbridge` log. A healthy start looks like:

```
[sinkbridge] env check: KAFKA_BROKERS=set KAFKA_PASSWORD=set … SUPABASE_URL=set SUPABASE_SERVICE_ROLE_KEY=set(sb_secret)
[sinkbridge] preflight OK: Supabase reachable, readable and writable
[sinkbridge] [seeder] empty database — seeding 14-day baseline…
[sinkbridge] consuming swapstate_battery_health_passport, … as swapstate_cg_sinkbridge
[sinkbridge] ready
```

6. Verify with `scripts/verify-live.sh https://<your-app>.vercel.app`.

The Dockerfile uses a Node 20 build stage and a **Node 22 runtime** (native WebSocket), runs as the non-root `node` user, and exposes a `/health` probe on port 8080 that starts *before* Kafka connects, so a slow broker never fails liveness.

---

## ✦ 16. Configuration Reference

| Variable | Used by | Purpose |
|---|---|---|
| `NEXT_PUBLIC_MOCK` | Dashboard (build time) | `0` for Live mode, anything else for the in-browser simulator |
| `SUPABASE_URL` | Vercel and services | Bare project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel and services | Service-role secret. `SUPABASE_SECRET_KEY` and `SUPABASE_SERVICE_KEY` are accepted aliases |
| `KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD` | Services | Condense Kafka connection |
| `KAFKA_SECURITY_PROTOCOL`, `KAFKA_SASL_MECHANISM` | Services | e.g. `SASL_PLAINTEXT` and `SCRAM-SHA-512` |
| `SERVICE_NAME` | Services | `producer`, `kinematics`, `custody`, `attribution` or `sinkbridge` |
| `PORT` | Services | Health probe port (default `8080`) |
| `INJECT_MALFORMED_TEST` | Producer | Emit about 1 bad GPS record per 200 to demo validation |
| `ENABLE_STRETCH_CONTAGION` | Attribution | Toggle Join #3 |
| `CONTAGION_DEDICATED_TOPIC` | Attribution | Optional 10th topic for contagion alerts |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Attribution and `/api/agent` | Optional OpenAI-compatible enrichment (default model `gpt-4o-mini`) |
| `DEMO_ADMIN_TOKEN` | `/api/demo/scenario` | Optional token required in `x-demo-token` |

Secrets are only ever read from the environment. `.env` and `.env*.local` are gitignored.

---

## ✦ 17. Guardrails Compliance Matrix

<div align="center">

| Guardrail | Status | Evidence |
|---|:-:|---|
| Topics **and** consumer groups start with `swapstate_` | ✅ | Enforced in code by `assertPrefix()` |
| 9 topics, 5 Condense apps | ✅ | `services/src/shared/topics.ts`, `/api/health` topology |
| No topic auto-creation | ✅ | Topics pre-created in the portal, ACL has no `CREATE` |
| Credentials only via environment variables | ✅ | `.env.example`, `.gitignore` |
| Zero PII | ✅ | All telemetry is synthetic |
| `services/` never compiled by Vercel | ✅ | Excluded in root `tsconfig.json`, own `package.json` |
| UI works with no backend | ✅ | Mock mode default, labelled fallback simulator |
| Live and mock verdict logic identical | ✅ | `src/lib/verdict.ts` mirrored, parity unit-tested |
| RLS locked down | ✅ | RLS on with zero policies, only `service_role` granted |
| Stream never blocked by an LLM | ✅ | 2 s (pipeline) and 4 s (agent) timeouts, deterministic fallback |

</div>

---

## ✦ 18. Honest Limitations

1. **30 minute Kafka retention.** The shared Condense cluster locks topics at RF 1, 2 partitions and 30 min. Kafka is the real-time bus, and Supabase is the system of record.
2. **Synthetic telemetry.** The Bengaluru fleet is simulated at 1 Hz with realistic Indian telematics ping cadence, not physical CAN hardware. SoH drift is deterministic per profile so slopes are measurable within a minute, while real SoH moves far more slowly.
3. **Bounded 120 s lateness.** Swaps more than 120 s late are dropped from live processing and need batch reconciliation.
4. **Serverless SSE bridge.** Vercel functions cannot hold Kafka consumers, so the browser reads `live_event_log` through a 400 ms poll with 52 s rotation. End-to-end latency is the pipeline latency plus up to 0.4 s. Clients offline for more than about 2 minutes re-hydrate from `/api/snapshot`.
5. **Stretch contagion** is built and unit-tested but gated by `ENABLE_STRETCH_CONTAGION`. Run a go/no-go check before enabling it live, or treat it as a designed future extension.
6. **Verification scope.** Join, CEP and validator logic and the full in-process chain are covered by automated tests. Live Kafka, Supabase and Condense deployment require your own credentials.

---

## ✦ 19. Roadmap

- Real BMS and CAN-bus ingestion in place of the synthetic producer
- Longer-horizon batch reconciliation for swaps later than 120 s
- Per-driver coaching reports built from the custody ledger and exoneration history
- Warranty-claim packet generation (signed evidence PDF) from *Export Evidence*
- Cross-station contagion models using real bay geometry and ambient temperature
- Role-based access for operators, finance and drivers
- Calibrated, per-chemistry thresholds learned from fleet history instead of fixed constants

---

<div align="center">

**PackTrace Prime** · *the authoritative passport of a battery's life*
Every battery gets a passport. Every passport gets a verdict.

</div>

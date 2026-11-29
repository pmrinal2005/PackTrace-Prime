export type Risk = 'nominal' | 'watch' | 'risk' | 'critical';
export type VerdictStatus =
  | 'DRIVER_ATTRIBUTED'
  | 'EXONERATED_ROUTE_CHARGING'
  | 'FAST_CHARGE_ACCELERATED'
  | 'MONITORING'
  | 'NOMINAL';

export interface ModuleReading {
  id: string;
  temp_c: number;
  voltage_spread_mv: number;
}

export interface Evidence {
  rule: string;
  passed: boolean;
  metric: string;
  value: number;
  baseline?: number;
}

// topic: battery.health.passport
export interface BatteryPassport {
  battery_id: string;
  chemistry: string;
  capacity_kwh: number;
  soc: number;
  soh: number;
  soh_slope_per_week: number;
  pack_temp_c: number;
  thermal_derivative_c_per_min: number;
  cell_voltage_spread_mv: number;
  charge_current_a: number;
  cycle_count: number;
  fast_charge_count_24h: number;
  fast_charge_flag: boolean;
  modules: ModuleReading[];
  current_vehicle_id: string | null;
  current_driver_id: string | null;
  docked_station_id: string | null;
  custody_since: string;
  carried_counters: { cycles: number; thermal_minutes: number };
  risk: Risk;
  verdict: { status: VerdictStatus; confidence: number; correlation_score: number };
  first_seen: string;
  ts: string;
}

// topic: thermal.risk.alerts
export interface ThermalAlert {
  alert_id: string;
  battery_id: string;
  severity: 'info' | 'warn' | 'critical';
  type: 'DRIVING_INDUCED_STRESS' | 'FAST_CHARGE_CLUSTER' | 'ROUTE_CHARGING_DEGRADATION' | 'CONTAGION_RISK';
  thermal_derivative: number;
  threshold: number;
  vehicle_id?: string;
  driver_id?: string;
  station_id?: string;
  ts: string;
  acked: boolean;
}

// topic: attribution.verdict.notes
export interface VerdictNote {
  note_id: string;
  battery_id: string;
  status: VerdictStatus;
  correlation_score: number;
  confidence: number;
  narrative: string;
  evidence: Evidence[];
  window: { vehicle_id: string; driver_id: string; start: string; end: string };
  ts: string;
}

export interface SwapEvent {
  station_id: string;
  battery_removed: string;
  battery_inserted: string;
  vehicle_id: string;
  swap_ts: string;
  late_by_ms: number;
  carried_counters?: { cycles: number; thermal_minutes: number };
  previous_vehicle_id?: string;
  latency_ms?: number;
}

export interface VehiclePos {
  vehicle_id: string;
  lat: number;
  lon: number;
  speed: number;
  heading: number;
  battery_id: string;
  driver_id: string;
}

export interface CustodySegment {
  battery_id: string;
  vehicle_id: string;
  driver_id: string;
  start: string;
  end?: string;
  station_in?: string;
  soh_delta: number;
  avg_temp: number;
  harsh_events: number;
  verdict: VerdictStatus;
}

export interface PipelineStats {
  events_per_sec: number;
  p95_latency_ms: number;
  consumer_lag: number;
  nodes: { id: string; eps: number; lag: number }[];
}

export interface HarshEvent {
  id: string;
  battery_id: string;
  vehicle_id: string;
  driver_id: string;
  ts: number;
  severity: number;
}
export interface HistoryPoint {
  ts: number;
  temp: number;
  dtdt: number;
}
export interface SohPoint {
  ts: number;
  soh: number;
}

export type Topic = 'passport' | 'alert' | 'note' | 'swap' | 'pos' | 'pipeline' | 'segment' | 'harsh';

export type StreamEvent =
  | { topic: 'passport'; data: BatteryPassport }
  | { topic: 'alert'; data: ThermalAlert }
  | { topic: 'note'; data: VerdictNote }
  | { topic: 'swap'; data: SwapEvent }
  | { topic: 'pos'; data: VehiclePos }
  | { topic: 'pipeline'; data: PipelineStats }
  | { topic: 'segment'; data: CustodySegment }
  | { topic: 'harsh'; data: HarshEvent };

export interface Snapshot {
  batteries: BatteryPassport[];
  vehicles: VehiclePos[];
  segments: CustodySegment[];
  harsh: HarshEvent[];
  history: Record<string, HistoryPoint[]>;
  soh: Record<string, SohPoint[]>;
  alerts: ThermalAlert[];
  notes: VerdictNote[];
  swaps: SwapEvent[];
  pipeline: PipelineStats;
}

export type Lens = 'all' | 'risk' | 'disputed' | 'transit' | 'docked';

// ════════════════════════════════════════════════════════════════════════════════════════════
// Kafka envelope interfaces for the 9 `swapstate_*` topics (backend-only; the UI never sees these)
// ════════════════════════════════════════════════════════════════════════════════════════════

/** swapstate_raw_vehicle_gps — key: vehicle_id */
export interface RawVehicleGps {
  vehicle_id: string;
  driver_id: string;
  battery_id: string;
  lat: number;
  lon: number;
  speed_kmh: number;
  heading_deg: number;
  ambient_temp_c: number;
  event_ts: string; // ISO-8601
  ingested_at: number; // epoch ms, stamped by the producer
}

/** swapstate_raw_bms_telemetry — key: battery_id */
export interface RawBmsTelemetry {
  battery_id: string;
  chemistry: string;
  capacity_kwh: number;
  soc: number;
  soh: number;
  pack_temp_c: number;
  modules: ModuleReading[];
  cell_voltage_spread_mv: number;
  charge_current_a: number;
  cycle_count: number;
  fast_charge_flag: boolean;
  fast_charge_session_id: string | null;
  docked_station_id: string | null;
  bay_id: string | null;
  ambient_temp_c: number;
  event_ts: string;
  ingested_at: number;
}

/** One bay of a station's 4-column grid. `slot` is the 0-based index used for adjacency (±1 same row, ±4 across rows). */
export interface BayCell {
  bay_id: string; // e.g. "B1"
  slot: number;
  battery_id: string | null;
}
export const BAY_COLUMNS = 4;

/** swapstate_raw_swap_events — key: vehicle_id (BAY_ADJACENCY_UPDATE uses station_id as key) */
export interface RawSwapEvent {
  station_id: string;
  event_type: 'GEOFENCE_SWAP' | 'BAY_ADJACENCY_UPDATE';
  battery_removed: string | null;
  battery_inserted: string | null;
  vehicle_id: string | null;
  driver_id: string | null;
  swap_ts: string;
  late_by_ms: number;
  bays: BayCell[];
  bay_columns: number;
  ingested_at: number;
}

export type HarshKind = 'harsh_accel' | 'harsh_brake' | 'harsh_corner';
export interface HarshFlag {
  id: string;
  kind: HarshKind;
  severity: number; // 0.40 – 1.00
}

/** pipeline counters piggy-backed on every message so downstream can compute real PipelineStats */
export interface KinStats {
  raw_total: number;
  validated_total: number;
  dropped_total: number;
}
export interface CustodyStats {
  bms_in_total: number;
  swap_in_total: number;
  kin_in_total: number;
  out_total: number;
  late_total: number;
}

/** swapstate_driver_kinematics — key: vehicle_id */
export interface DriverKinematics {
  vehicle_id: string;
  driver_id: string;
  battery_id: string;
  lat: number;
  lon: number;
  speed: number;
  heading: number;
  accel_kmh_s: number;
  heading_rate_dps: number;
  speed_spike_score: number;
  harsh_event: HarshFlag | null;
  event_ts: string;
  ingested_at: number;
  pipeline_stage_ts: number;
  stats: KinStats;
}

export interface CustodyBinding {
  vehicle_id: string | null;
  driver_id: string | null;
  docked_station_id: string | null;
  bay_id: string | null;
  custody_since: string;
  first_seen: string;
}
/** hints restored from Supabase by `custody` so `attribution` never flaps on a cold start */
export interface PriorHints {
  soh_slope_per_week: number;
  thermal_derivative_c_per_min: number;
  fast_charge_count_24h: number;
  status: VerdictStatus;
}
/** swapstate_custody_state — key: battery_id (output of Join #1) */
export interface CustodyState {
  battery_id: string;
  bms: RawBmsTelemetry;
  custody: CustodyBinding;
  carried_counters: { cycles: number; thermal_minutes: number };
  segment: { start: string; avg_temp: number; harsh_events: number; soh_delta: number } | null;
  station_bays: BayCell[] | null;
  prior: PriorHints | null;
  event_ts: string;
  ingested_at: number;
  custody_ts: number;
  stats: CustodyStats;
}

/** partial custody-segment update (merged by the sink bridge) */
export type SegmentUpdate = Partial<CustodySegment> & Pick<CustodySegment, 'battery_id' | 'start'>;

/** swapstate_ui_telemetry_events — key: entity_id.  `segment` carries partial updates. */
export type UiEnvelope =
  | { topic: 'pos'; entity_id: string; data: VehiclePos }
  | { topic: 'harsh'; entity_id: string; data: HarshEvent }
  | { topic: 'swap'; entity_id: string; data: SwapEvent }
  | { topic: 'segment'; entity_id: string; data: SegmentUpdate }
  | { topic: 'pipeline'; entity_id: string; data: PipelineStats };

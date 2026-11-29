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
  /** live mode only: operator state persisted in Supabase + SSE cursor */
  pinned?: string[];
  flagged?: string[];
  escalated?: string[];
  latestEventId?: number;
}

export type Lens = 'all' | 'risk' | 'disputed' | 'transit' | 'docked';

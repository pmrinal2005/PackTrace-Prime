/** The 9-topic Condense topology. Every topic and consumer group MUST start with `swapstate_` (ACL prefix, underscore). */
export const TOPICS = {
  rawGps: 'swapstate_raw_vehicle_gps',
  rawBms: 'swapstate_raw_bms_telemetry',
  rawSwaps: 'swapstate_raw_swap_events',
  kinematics: 'swapstate_driver_kinematics',
  custody: 'swapstate_custody_state',
  passport: 'swapstate_battery_health_passport',
  alerts: 'swapstate_thermal_risk_alerts',
  notes: 'swapstate_attribution_verdict_notes',
  ui: 'swapstate_ui_telemetry_events',
} as const;

export const GROUPS = {
  kinematics: 'swapstate_cg_kinematics',
  custody: 'swapstate_cg_custody',
  attribution: 'swapstate_cg_attribution',
  sinkbridge: 'swapstate_cg_sinkbridge',
} as const;

export const TOPIC_PREFIX = 'swapstate_';
export const ALL_TOPICS = Object.values(TOPICS);

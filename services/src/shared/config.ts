export const THRESHOLDS = {
  dtdt: 0.8, // °C/min
  harsh: 5, // events in custody window
  fastCharge: 3, // fast-charges in 24h
  sohSlope: -0.35, // %/wk
  correlation: 0.6,
  warrantySoh: 80, // % - warranty SoH threshold shown as notch on the gauge
};

export interface StationMeta {
  id: string;
  name: string;
  area: string;
  lat: number;
  lon: number;
  bays: number;
}

export const STATIONS: StationMeta[] = [
  { id: 'ST-01', name: 'Koramangala Hub', area: '4th Block, Koramangala', lat: 12.935, lon: 77.624, bays: 8 },
  { id: 'ST-02', name: 'Indiranagar Hub', area: '100 Feet Road, Indiranagar', lat: 12.978, lon: 77.64, bays: 6 },
  { id: 'ST-03', name: 'Whitefield Hub', area: 'ITPL Main Road, Whitefield', lat: 12.985, lon: 77.735, bays: 6 },
  { id: 'ST-04', name: 'HSR Layout Hub', area: 'Sector 2, HSR Layout', lat: 12.912, lon: 77.665, bays: 6 },
];

export interface DriverMeta {
  id: string;
  name: string;
  aggr: number; // hidden behavioural tendency used only by the simulator
}

export const DRIVERS: DriverMeta[] = [
  { id: 'D-101', name: 'Arjun Mehta', aggr: 0.12 },
  { id: 'D-102', name: 'Kavya Nair', aggr: 0.08 },
  { id: 'D-103', name: 'Rohan Das', aggr: 0.82 },
  { id: 'D-104', name: 'Sana Iqbal', aggr: 0.15 },
  { id: 'D-105', name: 'Vikram Rao', aggr: 0.95 },
  { id: 'D-106', name: 'Meera Pillai', aggr: 0.1 },
  { id: 'D-107', name: 'Imran Sheikh', aggr: 0.25 },
  { id: 'D-108', name: 'Lakshmi Iyer', aggr: 0.1 },
];

export const VEHICLES = ['EV-201', 'EV-202', 'EV-203', 'EV-204', 'EV-205', 'EV-206', 'EV-207', 'EV-208'];

export const MAP_BOUNDS = { lat0: 12.895, lat1: 13.02, lon0: 77.585, lon1: 77.765 };

export const USER = { name: 'Priya Raman', firstName: 'Priya', role: 'Ops / Finance Lead' };

export const SCOPES = [
  { id: 'all', label: 'Bengaluru · All depots', stations: STATIONS.map((s) => s.id) },
  { id: 'south', label: 'Bengaluru South', stations: ['ST-01', 'ST-04'] },
  { id: 'east', label: 'Bengaluru East', stations: ['ST-02', 'ST-03'] },
];

export const PIPELINE_NODES = [
  { id: 'ingest', label: 'Ingest', topic: 'swapstate_raw_*' },
  { id: 'validate', label: 'Validate', topic: 'swapstate_driver_kinematics' },
  { id: 'join1', label: 'Join #1', topic: 'swapstate_custody_state' },
  { id: 'join2', label: 'Join #2', topic: 'custody × kinematics' },
  { id: 'cep', label: 'CEP', topic: 'swapstate_thermal_risk_alerts' },
  { id: 'sinks', label: 'Sinks', topic: 'swapstate_* → Supabase' },
];

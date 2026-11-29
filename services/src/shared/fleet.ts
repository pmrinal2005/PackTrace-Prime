import { DRIVERS, STATIONS, VEHICLES } from './config';

export type Profile = 'nominal' | 'aggressive' | 'route' | 'fast';

export interface BatterySpec {
  id: string;
  chemistry: 'NMC' | 'LFP';
  cap: number;
  profile: Profile;
  slopeBase: number; // %/wk baseline SoH slope for the battery's life conditions (route, charging)
  vehicle: string | null; // INITIAL placement (before the three bootstrap swaps below)
  station: string | null;
}

// Same 12 batteries / profiles as src/lib/mock.ts
export const BATTERY_SPECS: BatterySpec[] = [
  { id: 'PK-2041', chemistry: 'NMC', cap: 75, profile: 'nominal', slopeBase: -0.08, vehicle: 'EV-204', station: null },
  { id: 'PK-2042', chemistry: 'NMC', cap: 75, profile: 'aggressive', slopeBase: -0.3, vehicle: 'EV-203', station: null },
  { id: 'PK-2043', chemistry: 'LFP', cap: 60, profile: 'nominal', slopeBase: -0.06, vehicle: 'EV-206', station: null },
  { id: 'PK-2044', chemistry: 'NMC', cap: 75, profile: 'route', slopeBase: -0.52, vehicle: 'EV-201', station: null },
  { id: 'PK-2045', chemistry: 'LFP', cap: 60, profile: 'fast', slopeBase: -0.46, vehicle: null, station: 'ST-01' },
  { id: 'PK-2046', chemistry: 'NMC', cap: 75, profile: 'nominal', slopeBase: -0.1, vehicle: 'EV-207', station: null },
  { id: 'PK-2047', chemistry: 'NMC', cap: 75, profile: 'aggressive', slopeBase: -0.62, vehicle: 'EV-205', station: null },
  { id: 'PK-2048', chemistry: 'LFP', cap: 60, profile: 'route', slopeBase: -0.48, vehicle: 'EV-202', station: null },
  { id: 'PK-2049', chemistry: 'NMC', cap: 75, profile: 'nominal', slopeBase: -0.07, vehicle: null, station: 'ST-02' },
  { id: 'PK-2050', chemistry: 'NMC', cap: 75, profile: 'fast', slopeBase: -0.44, vehicle: 'EV-208', station: null },
  { id: 'PK-2051', chemistry: 'LFP', cap: 60, profile: 'nominal', slopeBase: -0.05, vehicle: null, station: 'ST-04' },
  { id: 'PK-2052', chemistry: 'NMC', cap: 75, profile: 'nominal', slopeBase: -0.09, vehicle: null, station: 'ST-03' },
];

export const BATTERY_IDS = BATTERY_SPECS.map((b) => b.id);
export const VEH_DRIVER: Record<string, string> = Object.fromEntries(VEHICLES.map((v, i) => [v, DRIVERS[i].id]));
export const aggrOfDriver = (id: string | null | undefined) => DRIVERS.find((d) => d.id === id)?.aggr ?? 0;
export const stIdx = (id: string) => STATIONS.findIndex((s) => s.id === id);
export const stationBays = (id: string) => STATIONS.find((s) => s.id === id)?.bays ?? 6;
export const specOf = (id: string) => BATTERY_SPECS.find((b) => b.id === id);

/** three bootstrap swaps (same as the mock) → the fleet's initial live placement */
export const BOOTSTRAP_SWAPS = [
  { vehicle: 'EV-204', inserted: 'PK-2049', station: 'ST-02', minutesAgo: 41 },
  { vehicle: 'EV-206', inserted: 'PK-2051', station: 'ST-04', minutesAgo: 23 },
  { vehicle: 'EV-208', inserted: 'PK-2052', station: 'ST-03', minutesAgo: 9 },
] as const;

export interface Placement {
  vehicle: string | null;
  station: string | null;
}
/** battery_id -> placement after the bootstrap swaps */
export function initialPlacement(): Record<string, Placement> {
  const p: Record<string, Placement> = Object.fromEntries(BATTERY_SPECS.map((b) => [b.id, { vehicle: b.vehicle, station: b.station }]));
  for (const s of BOOTSTRAP_SWAPS) {
    const removed = Object.entries(p).find(([, v]) => v.vehicle === s.vehicle)![0];
    p[removed] = { vehicle: null, station: s.station };
    p[s.inserted] = { vehicle: s.vehicle, station: null };
  }
  return p;
}

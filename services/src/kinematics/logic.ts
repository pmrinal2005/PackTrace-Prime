import { MAP_BOUNDS, VEHICLES } from '../shared/config';
import type { HarshFlag, HarshKind, RawVehicleGps } from '../shared/types';
import { clamp } from '../shared/util';

/** harsh-driving thresholds (derived from consecutive 1 Hz GPS pings) */
export const KIN = {
  accelKmhS: 9, // longitudinal acceleration (km/h per s)
  brakeKmhS: -11, // braking
  cornerDps: 30, // heading change per second
  cornerMinSpeed: 15, // km/h — no cornering score while crawling
  maxGapS: 10, // beyond this the previous ping is stale: no derivatives
};

export interface ValidGps extends RawVehicleGps {
  scenario_marker?: string;
  _ts: number;
}

/** Stateless schema validation + normalisation. Returns null for any invalid record. */
export function validateGps(v: unknown): ValidGps | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === 'string' && (r[k] as string).length > 0 ? (r[k] as string) : null);
  const num = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : null);
  const vehicle_id = str('vehicle_id');
  const driver_id = str('driver_id');
  const battery_id = str('battery_id');
  const lat = num('lat');
  const lon = num('lon');
  const speed = num('speed_kmh');
  const heading = num('heading_deg');
  const event_ts = str('event_ts');
  if (!vehicle_id || !driver_id || !battery_id || lat === null || lon === null || speed === null || heading === null || !event_ts) return null;
  if (!VEHICLES.includes(vehicle_id)) return null;
  if (lat < MAP_BOUNDS.lat0 || lat > MAP_BOUNDS.lat1 || lon < MAP_BOUNDS.lon0 || lon > MAP_BOUNDS.lon1) return null;
  if (speed < 0 || speed > 160) return null;
  if (heading < 0 || heading > 360) return null;
  const ts = Date.parse(event_ts);
  if (!Number.isFinite(ts)) return null;
  return {
    vehicle_id, driver_id, battery_id, lat, lon,
    speed_kmh: speed,
    heading_deg: heading % 360,
    ambient_temp_c: num('ambient_temp_c') ?? 27,
    event_ts: new Date(ts).toISOString(),
    ingested_at: num('ingested_at') ?? ts,
    scenario_marker: typeof r.scenario_marker === 'string' ? r.scenario_marker : undefined,
    _ts: ts,
  };
}

const angDiff = (a: number, b: number) => {
  const d = ((a - b + 540) % 360) - 180;
  return d;
};

export interface Derived {
  accel_kmh_s: number;
  heading_rate_dps: number;
  speed_spike_score: number;
  harsh: HarshFlag | null;
}

export class KinematicsTracker {
  private prev = new Map<string, { speed: number; heading: number; ts: number }>();

  step(g: ValidGps): Derived {
    const p = this.prev.get(g.vehicle_id);
    this.prev.set(g.vehicle_id, { speed: g.speed_kmh, heading: g.heading_deg, ts: g._ts });
    if (!p) return { accel_kmh_s: 0, heading_rate_dps: 0, speed_spike_score: 0, harsh: null };
    const dt = (g._ts - p.ts) / 1000;
    if (dt <= 0 || dt > KIN.maxGapS) return { accel_kmh_s: 0, heading_rate_dps: 0, speed_spike_score: 0, harsh: null };
    const accel = (g.speed_kmh - p.speed) / dt;
    const hr = angDiff(g.heading_deg, p.heading) / dt;
    const cands: { kind: HarshKind; ratio: number }[] = [];
    if (accel >= KIN.accelKmhS) cands.push({ kind: 'harsh_accel', ratio: accel / KIN.accelKmhS });
    if (accel <= KIN.brakeKmhS) cands.push({ kind: 'harsh_brake', ratio: accel / KIN.brakeKmhS });
    if (Math.abs(hr) >= KIN.cornerDps && g.speed_kmh >= KIN.cornerMinSpeed) cands.push({ kind: 'harsh_corner', ratio: Math.abs(hr) / KIN.cornerDps });
    const spike = Math.max(Math.abs(accel) / KIN.accelKmhS, Math.abs(hr) / KIN.cornerDps);
    let harsh: HarshFlag | null = null;
    if (cands.length) {
      const best = cands.sort((a, b) => b.ratio - a.ratio)[0];
      harsh = {
        id: `H-${g.vehicle_id}-${g._ts}`,
        kind: best.kind,
        severity: +clamp(0.4 + 0.6 * (best.ratio - 1), 0.4, 1).toFixed(2),
      };
    }
    return { accel_kmh_s: +accel.toFixed(2), heading_rate_dps: +hr.toFixed(2), speed_spike_score: +spike.toFixed(2), harsh };
  }
}

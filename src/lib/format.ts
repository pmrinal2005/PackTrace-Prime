import type { BatteryPassport, Risk, VerdictNote, VerdictStatus } from './types';
import { DRIVERS } from './config';

export const t = (s: string | undefined) => (s ? Date.parse(s) : NaN);

export function relTime(ts: number | string, now = Date.now()) {
  const ms = typeof ts === 'string' ? Date.parse(ts) : ts;
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const fmtClock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const fmtStamp = (ms: number) => `${fmtDay(ms)}, ${fmtClock(ms)}`;
export const fmtRange = (a: number, b: number) => `${fmtStamp(a)} – ${fmtStamp(b)}`;

export const RISK_RANK: Record<Risk, number> = { nominal: 0, watch: 1, risk: 2, critical: 3 };
export const RISK_COLOR: Record<Risk, string> = {
  nominal: '#4ADE80',
  watch: '#FACC15',
  risk: '#FB923C',
  critical: '#EF4444',
};
export const RISK_LABEL: Record<Risk, string> = { nominal: 'Nominal', watch: 'Watch', risk: 'At risk', critical: 'Critical' };

export interface VerdictMeta {
  label: string;
  short: string;
  color: string;
  icon: 'user' | 'shield' | 'bolt' | 'pulse' | 'check';
}
export const VERDICT: Record<VerdictStatus, VerdictMeta> = {
  DRIVER_ATTRIBUTED: { label: 'Driver attributed', short: 'Driver', color: '#FF6B6B', icon: 'user' },
  EXONERATED_ROUTE_CHARGING: { label: 'Exonerated · route/charging', short: 'Exonerated', color: '#10B981', icon: 'shield' },
  FAST_CHARGE_ACCELERATED: { label: 'Fast-charge accelerated', short: 'Fast-charge', color: '#F59E0B', icon: 'bolt' },
  MONITORING: { label: 'Monitoring', short: 'Monitoring', color: '#7C93B5', icon: 'pulse' },
  NOMINAL: { label: 'Nominal', short: 'Nominal', color: '#4ADE80', icon: 'check' },
};

export const stars = (confidence: number) => Math.round(confidence * 5 * 2) / 2; // 0–5 in halves

export const slopeText = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;

export function heatColor(temp: number, alpha = 1) {
  const stops: [number, [number, number, number]][] = [
    [26, [45, 212, 191]],
    [34, [74, 222, 128]],
    [42, [250, 204, 21]],
    [48, [251, 146, 60]],
    [55, [239, 68, 68]],
  ];
  if (temp <= stops[0][0]) return rgba(stops[0][1], alpha);
  for (let i = 1; i < stops.length; i++) {
    if (temp <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const k = (temp - t0) / (t1 - t0);
      return rgba(c0.map((v, j) => Math.round(v + (c1[j] - v) * k)) as [number, number, number], alpha);
    }
  }
  return rgba(stops[stops.length - 1][1], alpha);
}
const rgba = (c: [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export const socColor = (soc: number) => (soc < 20 ? '#EF4444' : soc < 40 ? '#FB923C' : soc < 55 ? '#FACC15' : '#4ADE80');

export function greeting(hour: number) {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const driverName = (id?: string | null) => DRIVERS.find((d) => d.id === id)?.name ?? id ?? '';
export const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);

export const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

export function heroSubtitle(b: BatteryPassport, fleetMedianSlope: number, windowsCount: number) {
  switch (b.verdict.status) {
    case 'DRIVER_ATTRIBUTED': {
      const base = Math.abs(fleetMedianSlope) || 0.1;
      const x = Math.max(1, Math.round(((Math.abs(b.soh_slope_per_week) - base) / base) * 100));
      return `Degrading ${x}% faster under Driver ${b.current_driver_id ?? 'on record'}'s shift.`;
    }
    case 'EXONERATED_ROUTE_CHARGING':
      return 'Decline is route/charging-driven, so no harsh driving correlated.';
    case 'FAST_CHARGE_ACCELERATED':
      return `${b.fast_charge_count_24h} fast-charges in 24h are accelerating wear.`;
    case 'MONITORING':
      return `Correlation ${b.verdict.correlation_score.toFixed(2)} and rising. Evidence is being gathered.`;
    default:
      return `Healthy across ${windowsCount} custody windows.`;
  }
}

export function noteExcerpt(n: VerdictNote) {
  return n.narrative;
}

export function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

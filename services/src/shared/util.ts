import { DRIVERS } from './config';

export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const H = 3600_000;
export const iso = (ms: number) => new Date(ms).toISOString();
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const round = (v: number, d = 2) => {
  const k = 10 ** d;
  return Math.round(v * k) / k;
};

let uidN = 0;
export const uid = (p: string) => `${p}-${Date.now().toString(36)}${(uidN++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const driverName = (id: string | null | undefined) => DRIVERS.find((d) => d.id === id)?.name ?? id ?? 'unknown driver';

export function log(service: string, msg: string, extra?: unknown) {
  const line = `[${new Date().toISOString()}] [${service}] ${msg}`;
  if (extra !== undefined) console.log(line, extra);
  else console.log(line);
}

/** ordinary-least-squares slope of y over x. returns 0 for <2 points. */
export function olsSlope(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den === 0 ? 0 : num / den;
}

/** sliding-rate helper: counts events and reports events/sec over a trailing window */
export class RateMeter {
  private marks: [number, number][] = [];
  constructor(private windowMs = 10_000) {}
  add(n = 1, now = Date.now()) {
    this.marks.push([now, n]);
    this.trim(now);
  }
  perSec(now = Date.now()) {
    this.trim(now);
    if (!this.marks.length) return 0;
    const span = Math.max(1000, now - this.marks[0][0]);
    return this.marks.reduce((a, m) => a + m[1], 0) / (span / 1000);
  }
  private trim(now: number) {
    while (this.marks.length && now - this.marks[0][0] > this.windowMs) this.marks.shift();
  }
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

/** sliding-window value store for latency samples */
export class SampleWindow {
  private s: [number, number][] = [];
  constructor(private windowMs = 10_000) {}
  add(v: number, now = Date.now()) {
    this.s.push([now, v]);
    while (this.s.length && now - this.s[0][0] > this.windowMs) this.s.shift();
  }
  p(pct: number, now = Date.now()) {
    while (this.s.length && now - this.s[0][0] > this.windowMs) this.s.shift();
    return percentile(this.s.map((x) => x[1]), pct);
  }
}

/** canonical bay slot layout used by SafetyRadar: docked batteries sorted by battery_id fill bays 0..n-1 */
export function slotLayout(stationBays: number, docked: string[]) {
  const sorted = [...docked].sort((a, b) => a.localeCompare(b));
  return Array.from({ length: stationBays }, (_, i) => ({ bay_id: `B${i + 1}`, slot: i, battery_id: sorted[i] ?? null }));
}

/** SafetyRadar adjacency: ±1 in the same row, ±COLS across rows */
export function adjacentSlots(i: number, bays: number, cols = 4): number[] {
  return [i + 1, i - 1, i + cols, i - cols].filter(
    (j) => j >= 0 && j < bays && !(Math.abs(j - i) === 1 && Math.floor(j / cols) !== Math.floor(i / cols)),
  );
}

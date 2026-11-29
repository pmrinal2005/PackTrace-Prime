import { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { SCOPES, STATIONS } from './config';
import { RISK_RANK, median, t } from './format';
import { classify, evaluateRules } from './verdict';
import type { BatteryPassport, Lens, Topic, VerdictNote, VerdictStatus } from './types';

export function useNow(ms = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return n;
}

export const useSelected = (): BatteryPassport | undefined =>
  useStore((s) => (s.selectedBatteryId ? s.batteries[s.selectedBatteryId] : undefined));

export function nearestStation(lat: number, lon: number) {
  let best = STATIONS[0];
  let d = Infinity;
  for (const s of STATIONS) {
    const x = (s.lat - lat) ** 2 + (s.lon - lon) ** 2;
    if (x < d) {
      d = x;
      best = s;
    }
  }
  return best;
}

export function useScoped() {
  const batteries = useStore((s) => s.batteries);
  const vehicles = useStore((s) => s.vehicles);
  const scopeId = useStore((s) => s.scopeId);
  return useMemo(() => {
    const scope = SCOPES.find((x) => x.id === scopeId) ?? SCOPES[0];
    const stations = STATIONS.filter((s) => scope.stations.includes(s.id));
    const list = Object.values(batteries)
      .filter((b) => {
        if (b.docked_station_id) return scope.stations.includes(b.docked_station_id);
        const v = b.current_vehicle_id ? vehicles[b.current_vehicle_id] : undefined;
        return v ? scope.stations.includes(nearestStation(v.lat, v.lon).id) : true;
      })
      .sort((a, b) => a.battery_id.localeCompare(b.battery_id));
    return { list, stations };
  }, [batteries, vehicles, scopeId]);
}

export const lensTest = (lens: Lens, b: BatteryPassport) =>
  lens === 'all'
    ? true
    : lens === 'risk'
      ? RISK_RANK[b.risk] >= RISK_RANK.risk
      : lens === 'disputed'
        ? b.verdict.status === 'DRIVER_ATTRIBUTED'
        : lens === 'transit'
          ? !!b.current_vehicle_id
          : !!b.docked_station_id;

export function useCounts() {
  const { list, stations } = useScoped();
  const alerts = useStore((s) => s.alerts);
  const swaps = useStore((s) => s.swaps);
  const pipeline = useStore((s) => s.pipeline);
  const now = useNow(5000);
  return useMemo(() => {
    const lens: Record<Lens, number> = {
      all: list.length,
      risk: list.filter((b) => lensTest('risk', b)).length,
      disputed: list.filter((b) => lensTest('disputed', b)).length,
      transit: list.filter((b) => lensTest('transit', b)).length,
      docked: list.filter((b) => lensTest('docked', b)).length,
    };
    return {
      lens,
      atRisk: lens.risk,
      disputes: lens.disputed,
      unacked: alerts.filter((a) => !a.acked).length,
      swaps60: swaps.filter((s) => now - Date.parse(s.swap_ts) < 3600_000).length,
      stations: stations.length,
      pipelineOk: !!pipeline && pipeline.consumer_lag < 80 && pipeline.p95_latency_ms < 300,
    };
  }, [list, stations, alerts, swaps, pipeline, now]);
}

/** top-N flagged batteries for the hero carousel (dots) */
export function useCarousel(n = 5) {
  const { list } = useScoped();
  const lens = useStore((s) => s.lens);
  const sel = useStore((s) => s.selectedBatteryId);
  return useMemo(() => {
    const ranked = list
      .filter((b) => lensTest(lens, b))
      .sort((a, b) => RISK_RANK[b.risk] - RISK_RANK[a.risk] || b.thermal_derivative_c_per_min - a.thermal_derivative_c_per_min);
    let top = ranked.slice(0, n).map((b) => b.battery_id);
    if (sel && !top.includes(sel) && list.some((b) => b.battery_id === sel)) top = [...top.slice(0, n - 1), sel];
    return top;
  }, [list, lens, sel, n]);
}

export const useNotesFor = (id?: string | null) => {
  const notes = useStore((s) => s.notes);
  return useMemo(() => (id ? notes.filter((n) => n.battery_id === id) : []), [notes, id]);
};

export function useFleetMedianSlope() {
  const batteries = useStore((s) => s.batteries);
  return useMemo(() => median(Object.values(batteries).map((b) => b.soh_slope_per_week)), [batteries]);
}

export interface WindowVerdict {
  status: VerdictStatus;
  confidence: number;
  score: number;
  start: number;
  end: number;
  vehicle: string;
  driver: string;
  harsh: number;
  evidence: ReturnType<typeof evaluateRules>;
  custom: boolean;
  note?: VerdictNote;
}

/** live join of battery state × driver kinematics, for the default or a user-selected custody window */
export function useWindowVerdict(): WindowVerdict | null {
  const b = useSelected();
  const win = useStore((s) => s.window);
  const segments = useStore((s) => s.segments);
  const history = useStore((s) => (b ? s.history[b.battery_id] : undefined));
  const notes = useNotesFor(b?.battery_id);
  return useMemo(() => {
    if (!b) return null;
    const mine = segments.filter((g) => g.battery_id === b.battery_id);
    const open = mine.find((g) => !g.end);
    const note = notes[0];
    if (!win) {
      const harsh = open?.harsh_events ?? note?.evidence.find((e) => e.rule === 'harsh_events')?.value ?? 0;
      const inp = { dtdt: b.thermal_derivative_c_per_min, harsh, fc: b.fast_charge_count_24h, slope: b.soh_slope_per_week };
      const ev = evaluateRules(inp, b.verdict.correlation_score);
      const start = b.current_vehicle_id ? t(b.custody_since) : t(note?.window.start) || t(b.custody_since);
      const end = b.current_vehicle_id ? t(b.ts) : t(note?.window.end) || t(b.ts);
      return {
        status: b.verdict.status,
        confidence: b.verdict.confidence,
        score: b.verdict.correlation_score,
        start,
        end,
        vehicle: b.current_vehicle_id ?? note?.window.vehicle_id ?? '',
        driver: b.current_driver_id ?? note?.window.driver_id ?? '',
        harsh,
        evidence: ev,
        custom: false,
        note,
      };
    }
    const overlap = mine
      .map((g) => ({ g, o: Math.min(win.end, g.end ? t(g.end) : Date.now()) - Math.max(win.start, t(g.start)) }))
      .filter((x) => x.o > 0);
    const hrs = Math.max(0.25, (win.end - win.start) / 3600_000);
    const harsh = overlap.reduce((a, x) => a + x.g.harsh_events * Math.min(1, x.o / Math.max(1, (x.g.end ? t(x.g.end) : Date.now()) - t(x.g.start))), 0);
    const pts = (history ?? []).filter((p) => p.ts >= win.start && p.ts <= win.end);
    const dtdt = pts.length ? pts.reduce((a, p) => a + p.dtdt, 0) / pts.length : 0;
    const delta = overlap.reduce((a, x) => a + x.g.soh_delta * Math.min(1, x.o / Math.max(1, (x.g.end ? t(x.g.end) : Date.now()) - t(x.g.start))), 0);
    const slope = (delta / hrs) * 168;
    const fc = win.end > Date.now() - 24 * 3600_000 ? b.fast_charge_count_24h : 0;
    const inp = { dtdt, harsh: Math.round(harsh), fc, slope: Math.max(-1.5, slope) };
    const v = classify(inp);
    const best = overlap.sort((x, y) => y.o - x.o)[0]?.g;
    return {
      status: v.status,
      confidence: v.confidence,
      score: v.score,
      start: win.start,
      end: win.end,
      vehicle: best?.vehicle_id ?? '',
      driver: best?.driver_id ?? '',
      harsh: Math.round(harsh),
      evidence: evaluateRules(inp, v.score),
      custom: true,
      note,
    };
  }, [b, win, segments, history, notes]);
}

export function useFresh(topic: Topic) {
  return useStore((s) => s.fresh[topic]);
}

import { create } from 'zustand';
import { SCOPES } from './config';
import { RISK_RANK } from './format';
import type {
  BatteryPassport,
  CustodySegment,
  HarshEvent,
  HistoryPoint,
  Lens,
  PipelineStats,
  Snapshot,
  SohPoint,
  StreamEvent,
  SwapEvent,
  ThermalAlert,
  Topic,
  VehiclePos,
  VerdictNote,
} from './types';

export interface VehicleState extends VehiclePos {
  trail: { lat: number; lon: number; ts: number }[];
}
export interface SwapRec extends SwapEvent {
  id: string;
  received: number;
  reordered: boolean;
  old_vehicle?: string;
}
export interface Toast {
  id: string;
  severity: 'info' | 'warn' | 'critical' | 'ok';
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
}
export interface RekeyState {
  id: string;
  battery_id: string;
  from_vehicle?: string;
  to_vehicle: string;
  station_id: string;
  carried: { cycles: number; thermal_minutes: number };
  reordered: boolean;
}

const uid = () => Math.random().toString(36).slice(2, 9);
const api = (ms = 450) =>
  new Promise<void>((res, rej) =>
    setTimeout(() => (useStore.getState().connection === 'live' ? res() : rej(new Error('offline'))), ms),
  );
const LIVE = process.env.NEXT_PUBLIC_MOCK === '0';
/** quick actions: persisted via POST /api/actions in live mode (optimistic UI + rollback on failure); unchanged mock latency otherwise */
const act = (action: 'ackAlert' | 'ackBattery' | 'escalate' | 'togglePin' | 'flag', id: string, value?: boolean, ms = 450) =>
  LIVE
    ? fetch('/api/actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, id, value }) }).then((r) => {
        if (!r.ok) throw new Error(`actions ${r.status}`);
      })
    : api(ms);

export type DataSource = 'mock' | 'supabase' | 'fallback-sim' | 'fallback-error';

interface State {
  ready: boolean;
  batteries: Record<string, BatteryPassport>;
  vehicles: Record<string, VehicleState>;
  alerts: ThermalAlert[];
  notes: VerdictNote[];
  swaps: SwapRec[];
  segments: CustodySegment[];
  harsh: HarshEvent[];
  history: Record<string, HistoryPoint[]>;
  soh: Record<string, SohPoint[]>;
  pipeline: PipelineStats | null;
  epsHistory: number[];
  fresh: Partial<Record<Topic, number>>;
  connection: 'live' | 'reconnecting';
  lastEventAt: number;
  /** where the current snapshot came from: simulator (mock mode) | real Supabase | labelled simulator fallback (live mode, no live data) */
  dataSource: DataSource;
  dataReason: string | null;
  /** last server-reported stream problem (e.g. live_event_log unreadable); cleared when events flow again */
  streamIssue: { code: string; message: string } | null;
  newNoteAt: number;
  bellAt: number;
  edgeFlashAt: number;
  announce: string;

  selectedBatteryId: string | null;
  lens: Lens;
  theme: 'light' | 'dark';
  sidebarPinned: boolean | null;
  sidebarHovered: boolean;
  mobileNavOpen: boolean;
  pinned: string[];
  flagged: string[];
  escalated: string[];
  window: { start: number; end: number } | null;
  recomputedAt: number;
  scopeId: string;
  drawer: boolean;
  evidence: boolean;
  palette: boolean;
  director: boolean;
  settings: boolean;
  toasts: Toast[];
  rekey: RekeyState | null;
  stretchRadar: boolean;
  timelineMode: 'vehicle' | 'driver';
  layers: { vehicles: boolean; stations: boolean; alerts: boolean };

  hydrate(s: Snapshot): void;
  applyBatch(e: StreamEvent[]): void;
  setConnection(c: 'live' | 'reconnecting'): void;
  setDataSource(source: DataSource, reason?: string | null): void;
  setStreamIssue(issue: { code: string; message: string } | null): void;
  select(id: string): void;
  set(p: Partial<State>): void;
  toast(t: Omit<Toast, 'id'>): void;
  dismissToast(id: string): void;
  ackBattery(id: string): void;
  ackAlert(id: string): void;
  escalate(id: string): void;
  togglePin(id: string): void;
  flag(id: string): void;
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  batteries: {},
  vehicles: {},
  alerts: [],
  notes: [],
  swaps: [],
  segments: [],
  harsh: [],
  history: {},
  soh: {},
  pipeline: null,
  epsHistory: [],
  fresh: {},
  connection: 'live',
  lastEventAt: Date.now(),
  dataSource: 'mock',
  dataReason: null,
  streamIssue: null,
  newNoteAt: 0,
  bellAt: 0,
  edgeFlashAt: 0,
  announce: '',

  selectedBatteryId: null,
  lens: 'all',
  theme: (typeof window !== 'undefined' && (localStorage.getItem('pt-theme') as 'light' | 'dark')) || 'light',
  sidebarPinned: null,
  sidebarHovered: false,
  mobileNavOpen: false,
  pinned: [],
  flagged: [],
  escalated: [],
  window: null,
  recomputedAt: 0,
  scopeId: 'all',
  drawer: false,
  evidence: false,
  palette: false,
  director: false,
  settings: false,
  toasts: [],
  rekey: null,
  stretchRadar: true,
  timelineMode: 'vehicle',
  layers: { vehicles: true, stations: true, alerts: true },

  hydrate(s) {
    const batteries = Object.fromEntries(s.batteries.map((b) => [b.battery_id, b]));
    const vehicles = Object.fromEntries(s.vehicles.map((v) => [v.vehicle_id, { ...v, trail: [{ lat: v.lat, lon: v.lon, ts: Date.now() }] }]));
    const top = [...s.batteries].sort((a, b) => RISK_RANK[b.risk] - RISK_RANK[a.risk] || b.thermal_derivative_c_per_min - a.thermal_derivative_c_per_min)[0];
    const swaps: SwapRec[] = s.swaps.map((w) => ({ ...w, id: uid(), received: Date.parse(w.swap_ts), reordered: w.late_by_ms > 0, old_vehicle: w.previous_vehicle_id }));
    set({
      ready: true,
      batteries,
      vehicles,
      alerts: s.alerts,
      notes: s.notes,
      swaps,
      segments: s.segments,
      harsh: s.harsh,
      history: s.history,
      soh: s.soh,
      pipeline: s.pipeline,
      epsHistory: [s.pipeline.events_per_sec],
      pinned: s.pinned ?? [],
      flagged: s.flagged ?? [],
      escalated: s.escalated ?? [],
      selectedBatteryId: top?.battery_id ?? null,
      fresh: Object.fromEntries(['passport', 'alert', 'note', 'swap', 'pos', 'pipeline', 'segment', 'harsh'].map((k) => [k, Date.now()])),
      lastEventAt: Date.now(),
    });
  },

  applyBatch(events) {
    if (!events.length) return;
    const s = get();
    const nowMs = Date.now();
    const batteries = { ...s.batteries };
    const vehicles = { ...s.vehicles };
    let alerts = s.alerts;
    let notes = s.notes;
    let swaps = s.swaps;
    let segments = s.segments;
    let harsh = s.harsh;
    let history = s.history;
    let pipeline = s.pipeline;
    let epsHistory = s.epsHistory;
    let rekey = s.rekey;
    let recomputedAt = s.recomputedAt;
    let bellAt = s.bellAt;
    let edgeFlashAt = s.edgeFlashAt;
    let newNoteAt = s.newNoteAt;
    let announce = s.announce;
    const toasts: Omit<Toast, 'id'>[] = [];
    const fresh = { ...s.fresh };
    const histTouched: Record<string, boolean> = {};

    for (const ev of events) {
      fresh[ev.topic] = nowMs;
      switch (ev.topic) {
        case 'passport': {
          const p = ev.data;
          const prev = batteries[p.battery_id];
          batteries[p.battery_id] = p;
          const h = (histTouched[p.battery_id] ? history[p.battery_id] : s.history[p.battery_id]) ?? [];
          const last = h[h.length - 1];
          if (!last || nowMs - last.ts > 4500) {
            if (!histTouched[p.battery_id]) {
              if (history === s.history) history = { ...history };
              histTouched[p.battery_id] = true;
            }
            const arr = h.length > 1100 ? h.slice(-1000) : h.slice();
            arr.push({ ts: nowMs, temp: p.pack_temp_c, dtdt: p.thermal_derivative_c_per_min });
            history[p.battery_id] = arr;
          }
          if (prev && prev.verdict.status !== p.verdict.status) announce = `${p.battery_id} verdict changed to ${p.verdict.status.replace(/_/g, ' ').toLowerCase()}`;
          break;
        }
        case 'pos': {
          const v = ev.data;
          const old = vehicles[v.vehicle_id];
          const trail = (old?.trail ?? []).filter((t) => nowMs - t.ts < 60_000);
          trail.push({ lat: v.lat, lon: v.lon, ts: nowMs });
          vehicles[v.vehicle_id] = { ...v, trail };
          break;
        }
        case 'alert': {
          if (alerts.some((a) => a.alert_id === ev.data.alert_id)) break; // SSE replay safe
          if (alerts === s.alerts) alerts = [...alerts];
          alerts.unshift(ev.data);
          if (alerts.length > 80) alerts.length = 80;
          bellAt = nowMs;
          announce = `${ev.data.severity} thermal alert on ${ev.data.battery_id}`;
          if (ev.data.severity === 'critical') edgeFlashAt = nowMs;
          if (ev.data.severity !== 'info')
            toasts.push({
              severity: ev.data.severity === 'critical' ? 'critical' : 'warn',
              title: `${ev.data.battery_id} · ${ev.data.type.replace(/_/g, ' ').toLowerCase()}`,
              body: `dT/dt ${ev.data.thermal_derivative} °C/min vs ${ev.data.threshold} limit`,
              action: { label: 'Acknowledge', run: () => get().ackAlert(ev.data.alert_id) },
            });
          break;
        }
        case 'note': {
          const n = ev.data;
          if (notes.some((x) => x.note_id === n.note_id)) break; // SSE replay safe
          const prevNote = notes.find((x) => x.battery_id === n.battery_id);
          if (notes === s.notes) notes = [...notes];
          notes.unshift(n);
          if (notes.length > 140) notes.length = 140;
          newNoteAt = nowMs;
          if (prevNote && prevNote.status !== n.status)
            toasts.push({
              severity: n.status === 'DRIVER_ATTRIBUTED' ? 'critical' : 'info',
              title: `Verdict flipped · ${n.battery_id}`,
              body: `${prevNote.status.replace(/_/g, ' ').toLowerCase()} → ${n.status.replace(/_/g, ' ').toLowerCase()} (corr ${n.correlation_score.toFixed(2)})`,
              action: { label: 'View', run: () => get().select(n.battery_id) },
            });
          break;
        }
        case 'harsh': {
          if (harsh.some((h) => h.id === ev.data.id)) break; // SSE replay safe
          if (harsh === s.harsh) harsh = [...harsh];
          harsh.push(ev.data);
          if (harsh.length > 1500) harsh = harsh.slice(-1200);
          break;
        }
        case 'segment': {
          const g = ev.data;
          if (segments === s.segments) segments = [...segments];
          const i = segments.findIndex((x) => x.battery_id === g.battery_id && x.start === g.start);
          if (i >= 0) segments[i] = { ...segments[i], ...g, end: g.end ?? segments[i].end, station_in: g.station_in ?? segments[i].station_in };
          else {
            // live Kafka `segment` events may arrive before their `swap`: insert instead of dropping, keep chronological order
            segments.push({ vehicle_id: '', driver_id: '', soh_delta: 0, avg_temp: 0, harsh_events: 0, verdict: 'NOMINAL', ...(g as Partial<CustodySegment>) } as CustodySegment);
            segments.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
          }
          break;
        }
        case 'swap': {
          const w = ev.data;
          if (swaps.some((x) => x.battery_inserted === w.battery_inserted && x.vehicle_id === w.vehicle_id && x.swap_ts === w.swap_ts)) break; // SSE replay safe
          segments = [...segments];
          const oi = segments.findIndex((x) => x.battery_id === w.battery_removed && !x.end);
          if (oi >= 0) segments[oi] = { ...segments[oi], end: w.swap_ts };
          const veh = vehicles[w.vehicle_id];
          if (!segments.some((x) => x.battery_id === w.battery_inserted && x.start === w.swap_ts))
          segments.push({
            battery_id: w.battery_inserted,
            vehicle_id: w.vehicle_id,
            driver_id: veh?.driver_id ?? '',
            start: w.swap_ts,
            station_in: w.station_id,
            soh_delta: 0,
            avg_temp: batteries[w.battery_inserted]?.pack_temp_c ?? 0,
            harsh_events: 0,
            verdict: 'NOMINAL',
          });
          segments.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
          const old = w.previous_vehicle_id ?? [...segments].reverse().find((x) => x.battery_id === w.battery_inserted && x.end)?.vehicle_id;
          const rec: SwapRec = { ...w, id: uid(), received: nowMs, reordered: w.late_by_ms > 0, old_vehicle: old };
          swaps = [...swaps, rec].sort((a, b) => Date.parse(a.swap_ts) - Date.parse(b.swap_ts));
          if (swaps.length > 60) swaps = swaps.slice(-60);
          rekey = {
            id: rec.id,
            battery_id: w.battery_inserted,
            from_vehicle: old,
            to_vehicle: w.vehicle_id,
            station_id: w.station_id,
            carried: w.carried_counters ?? { cycles: batteries[w.battery_inserted]?.cycle_count ?? 0, thermal_minutes: 0 },
            reordered: rec.reordered,
          };
          if (rec.reordered) recomputedAt = nowMs;
          toasts.push({
            severity: 'info',
            title: `Swap · ${w.battery_inserted} → ${w.vehicle_id}`,
            body: `${w.station_id}${rec.reordered ? ` · arrived ${Math.round(w.late_by_ms / 1000)}s late, reordered` : ' · counters carried over'}`,
            action: { label: 'View', run: () => get().select(w.battery_inserted) },
          });
          break;
        }
        case 'pipeline': {
          pipeline = ev.data;
          epsHistory = [...epsHistory.slice(-39), ev.data.events_per_sec];
          break;
        }
      }
    }
    set({
      batteries,
      vehicles,
      alerts,
      notes,
      swaps,
      segments,
      harsh,
      history,
      pipeline,
      epsHistory,
      rekey,
      recomputedAt,
      bellAt,
      edgeFlashAt,
      newNoteAt,
      announce,
      fresh,
      lastEventAt: nowMs,
    });
    toasts.slice(0, 3).forEach((t) => get().toast(t));
  },

  setConnection: (connection) => set({ connection }),
  setDataSource: (dataSource, dataReason = null) => set({ dataSource, dataReason }),
  setStreamIssue: (streamIssue) => set({ streamIssue }),
  select: (id) => set({ selectedBatteryId: id, window: null }),
  set: (p) => set(p as never),
  toast(t) {
    const id = uid();
    set((s) => ({ toasts: [{ ...t, id }, ...s.toasts].slice(0, 4) }));
    setTimeout(() => get().dismissToast(id), 6000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  ackAlert(id) {
    const before = get().alerts;
    set({ alerts: before.map((a) => (a.alert_id === id ? { ...a, acked: true } : a)) });
    act('ackAlert', id).then(
      () => get().toast({ severity: 'ok', title: 'Alert acknowledged' }),
      () => {
        set({ alerts: before });
        get().toast({ severity: 'warn', title: 'Acknowledge rolled back', body: 'Connection is down. Will retry when live.' });
      },
    );
  },
  ackBattery(id) {
    const before = get().alerts;
    const n = before.filter((a) => a.battery_id === id && !a.acked).length;
    if (!n) return;
    set({ alerts: before.map((a) => (a.battery_id === id ? { ...a, acked: true } : a)) });
    act('ackBattery', id).then(
      () => get().toast({ severity: 'ok', title: `${n} alert${n > 1 ? 's' : ''} acknowledged`, body: id }),
      () => {
        set({ alerts: before });
        get().toast({ severity: 'warn', title: 'Acknowledge rolled back', body: 'Connection is down.' });
      },
    );
  },
  escalate(id) {
    const before = get().escalated;
    set({ escalated: [...before, id] });
    act('escalate', id).then(
      () => get().toast({ severity: 'warn', title: 'Escalated to Station Safety', body: id }),
      () => {
        set({ escalated: before });
        get().toast({ severity: 'warn', title: 'Escalation rolled back', body: 'Connection is down.' });
      },
    );
  },
  togglePin(id) {
    const before = get().pinned;
    const on = !before.includes(id);
    set({ pinned: on ? [...before, id] : before.filter((x) => x !== id) });
    act('togglePin', id, on, 250).then(
      () => get().toast({ severity: 'ok', title: on ? 'Battery pinned' : 'Battery unpinned', body: id }),
      () => {
        set({ pinned: before });
        get().toast({ severity: 'warn', title: 'Pin rolled back', body: 'Connection is down.' });
      },
    );
  },
  flag(id) {
    const before = get().flagged;
    if (before.includes(id)) return;
    set({ flagged: [...before, id] });
    act('flag', id, true).then(
      () => get().toast({ severity: 'ok', title: 'Inspection flagged', body: `${id} queued for the next station visit` }),
      () => {
        set({ flagged: before });
        get().toast({ severity: 'warn', title: 'Flag rolled back', body: 'Connection is down.' });
      },
    );
  },
}));

export const scopeOf = (id: string) => SCOPES.find((s) => s.id === id) ?? SCOPES[0];

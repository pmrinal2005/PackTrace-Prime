import { createSim } from './mock';
import { useStore, type DataSource } from './store';
import type { Snapshot, StreamEvent } from './types';

/**
 * Stream adapter. Mock mode (default) runs the local simulator; set NEXT_PUBLIC_MOCK=0 to
 * consume `/api/snapshot` + `/api/stream` (SSE) instead. Cards only talk to the store,
 * so swapping adapters needs no UI changes.
 */
const MOCK = process.env.NEXT_PUBLIC_MOCK !== '0';

export let sim: ReturnType<typeof createSim> | null = null;

/** Live mode only: in-browser simulator that keeps the UI moving (clearly bannered as SIMULATED) while Supabase has no usable data. */
let fbSim: ReturnType<typeof createSim> | null = null;

function ensureSim() {
  if (!MOCK) return null;
  if (!sim) {
    sim = createSim();
    useStore.getState().hydrate(sim.snapshot());
  }
  return sim;
}

let queue: StreamEvent[] = [];
const push = (e: StreamEvent) => queue.push(e);

/** live-mode hook so Demo Director's "Drop connection" works against the real EventSource too */
let liveDrop: ((ms: number) => void) | null = null;

export const streamControl = {
  disconnect(ms = 12000) {
    useStore.getState().setConnection('reconnecting');
    if (liveDrop) {
      liveDrop(ms); // live mode: close the EventSource, auto-resume with Last-Event-ID after `ms`
      return;
    }
    sim?.setPaused(true);
    setTimeout(() => {
      sim?.setPaused(false);
      useStore.getState().setConnection('live');
    }, ms);
  },
};

export function startStream() {
  const activeSim = ensureSim();
  // flush batched events at ~4 Hz
  const flush = setInterval(() => {
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    const st = useStore.getState();
    st.applyBatch(batch);
    if (st.streamIssue) st.setStreamIssue(null); // events are flowing again
  }, 250);

  let stopAdapter = () => {};
  if (activeSim) {
    activeSim.start(push);
    stopAdapter = () => activeSim.stop();
  } else {
    let es: EventSource | null = null;
    let attempt = 0;
    let lastId = '';
    let closed = false;
    let dropped = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let recoverTimer: ReturnType<typeof setInterval> | null = null;
    let watchdog: ReturnType<typeof setInterval> | null = null;
    const topics = 'passport,alert,note,swap,pos,pipeline,segment,harsh';
    const connect = () => {
      if (closed) return;
      es?.close();
      es = new EventSource(`/api/stream?topics=${topics}${lastId ? `&lastEventId=${lastId}` : ''}`);
      es.onopen = () => {
        attempt = 0;
        dropped = false;
        useStore.getState().setConnection('live');
      };
      es.onmessage = (m) => {
        lastId = m.lastEventId || lastId;
        try {
          push(JSON.parse(m.data) as StreamEvent);
        } catch {
          /* ignore malformed frame */
        }
      };
      // server could not read live_event_log (wrong key / missing GRANTs / schema): surface it instead of a silent freeze
      es.addEventListener('source-error', (e) => {
        try {
          useStore.getState().setStreamIssue(JSON.parse((e as MessageEvent).data) as { code: string; message: string });
        } catch {
          /* ignore malformed frame */
        }
      });
      // server rotates the stream at ~52 s (Vercel 60 s limit): reopen seamlessly, no "Reconnecting" flash
      es.addEventListener('rotate', (e) => {
        const me = e as MessageEvent;
        lastId = me.lastEventId || lastId;
        es?.close();
        setTimeout(connect, 50);
      });
      es.onerror = () => {
        es?.close();
        if (closed || dropped) return;
        useStore.getState().setConnection('reconnecting');
        reconnectTimer = setTimeout(connect, Math.min(15000, 500 * 2 ** attempt++));
      };
    };
    liveDrop = (ms) => {
      if (fbSim) {
        // simulated-fallback mode has no EventSource: pause/resume the local simulator instead
        const f = fbSim;
        f.setPaused(true);
        setTimeout(() => {
          f.setPaused(false);
          useStore.getState().setConnection('live');
        }, ms);
        return;
      }
      dropped = true;
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      setTimeout(() => {
        if (!closed) connect();
      }, ms);
    };

    /** fetch /api/snapshot and record WHICH source served it (supabase vs labelled simulator fallback) */
    const fetchSnapshot = async () => {
      const r = await fetch('/api/snapshot', { cache: 'no-store' });
      if (!r.ok) throw new Error(`snapshot ${r.status}`);
      const s = (await r.json()) as Snapshot;
      const source = (r.headers.get('X-PackTrace-Source') ?? 'supabase') as DataSource;
      return { s, source, reason: r.headers.get('X-PackTrace-Reason') };
    };
    /**
     * Live mode but Supabase has no usable data (empty DB / error): the server's fallback snapshot is ONE static frame, which is
     * exactly what used to freeze the whole UI ("Stale 141s", counters stuck). Instead run the labelled in-browser simulator so
     * every card keeps moving, and hand over to the real stream the moment Supabase serves real data.
     */
    const startFallbackSim = () => {
      if (fbSim || closed) return;
      const f = createSim();
      fbSim = f;
      sim = f; // Demo Director scenarios work against the simulator while we are in fallback
      useStore.getState().hydrate(f.snapshot());
      useStore.getState().setConnection('live');
      f.start(push);
    };
    const stopFallbackSim = () => {
      if (!fbSim) return;
      fbSim.stop();
      fbSim = null;
      sim = null;
      queue = []; // drop any simulated events still waiting for the next flush so they never mix with real data
    };
    /** hydrate the REAL snapshot and (re)open the SSE from its cursor */
    const goLive = (s: Snapshot, reason: string | null) => {
      stopFallbackSim();
      useStore.getState().hydrate(s);
      useStore.getState().setDataSource('supabase', reason);
      useStore.getState().setStreamIssue(null);
      lastId = s.latestEventId ? String(s.latestEventId) : '';
      connect();
    };
    const loadSnapshot = async () => {
      for (let i = 0; !closed; i++) {
        try {
          const { s, source, reason } = await fetchSnapshot();
          if (closed) return;
          useStore.getState().setDataSource(source, reason);
          if (source === 'supabase') {
            goLive(s, reason);
          } else {
            startFallbackSim();
            startRecovery();
          }
          return;
        } catch {
          useStore.getState().setConnection('reconnecting');
          await new Promise((res) => setTimeout(res, Math.min(8000, 600 * 2 ** i)));
        }
      }
    };
    /**
     * Fallback → live handover: re-poll /api/snapshot every 8 s. As soon as the real snapshot is served (sink seeded/started,
     * key or grants fixed), swap simulated data for real data and open the SSE — no hard refresh needed.
     */
    const startRecovery = () => {
      if (recoverTimer || closed) return;
      recoverTimer = setInterval(async () => {
        try {
          const { s, source, reason } = await fetchSnapshot();
          if (closed) return;
          if (source !== 'supabase') {
            useStore.getState().setDataSource(source, reason);
            return;
          }
          if (recoverTimer) clearInterval(recoverTimer);
          recoverTimer = null;
          goLive(s, reason);
        } catch {
          /* keep trying */
        }
      }, 8_000);
    };
    /**
     * Real-data watchdog: if the SSE has been silent for 45 s while we show real Supabase data (dead socket, or the cursor is ahead of
     * a truncated/reset live_event_log), reopen it with NO cursor so the server restarts at the current head of the log. Data and
     * "Xs ago" labels are left untouched, so staleness stays honest — it never fakes freshness. Quiet while events flow.
     */
    let lastReopen = 0;
    watchdog = setInterval(() => {
      const st = useStore.getState();
      if (closed || fbSim || dropped || st.dataSource !== 'supabase') return;
      const silent = Date.now() - st.lastEventAt;
      if (silent < 45_000 || Date.now() - lastReopen < 45_000) return;
      lastReopen = Date.now();
      lastId = '';
      connect();
    }, 15_000);
    void loadSnapshot();
    stopAdapter = () => {
      closed = true;
      liveDrop = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (recoverTimer) clearInterval(recoverTimer);
      if (watchdog) clearInterval(watchdog);
      fbSim?.stop();
      fbSim = null;
      sim = null;
      es?.close();
    };
  }
  return () => {
    clearInterval(flush);
    stopAdapter();
  };
}

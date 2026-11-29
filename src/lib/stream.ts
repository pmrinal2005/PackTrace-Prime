import { createSim } from './mock';
import { useStore } from './store';
import type { Snapshot, StreamEvent } from './types';

/**
 * Stream adapter. Mock mode (default) runs the local simulator; set VITE_MOCK=0 to
 * consume `/api/snapshot` + `/api/stream` (SSE) instead. Cards only talk to the store,
 * so swapping adapters needs no UI changes.
 */
const MOCK = (import.meta as unknown as { env: Record<string, string> }).env.VITE_MOCK !== '0';

export const sim = MOCK ? createSim() : null;
if (sim) useStore.getState().hydrate(sim.snapshot());

let queue: StreamEvent[] = [];
const push = (e: StreamEvent) => queue.push(e);

export const streamControl = {
  disconnect(ms = 12000) {
    useStore.getState().setConnection('reconnecting');
    sim?.setPaused(true);
    setTimeout(() => {
      sim?.setPaused(false);
      useStore.getState().setConnection('live');
    }, ms);
  },
};

export function startStream() {
  // flush batched events at ~4 Hz
  const flush = setInterval(() => {
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    useStore.getState().applyBatch(batch);
  }, 250);

  let stopAdapter = () => {};
  if (sim) {
    sim.start(push);
    stopAdapter = () => sim.stop();
  } else {
    let es: EventSource | null = null;
    let attempt = 0;
    let lastId = '';
    let closed = false;
    const topics = 'passport,alert,note,swap,pos,pipeline,segment,harsh';
    const connect = () => {
      es = new EventSource(`/api/stream?topics=${topics}${lastId ? `&lastEventId=${lastId}` : ''}`);
      es.onopen = () => {
        attempt = 0;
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
      es.onerror = () => {
        es?.close();
        useStore.getState().setConnection('reconnecting');
        if (!closed) setTimeout(connect, Math.min(15000, 500 * 2 ** attempt++));
      };
    };
    fetch('/api/snapshot')
      .then((r) => r.json() as Promise<Snapshot>)
      .then((s) => useStore.getState().hydrate(s))
      .finally(connect);
    stopAdapter = () => {
      closed = true;
      es?.close();
    };
  }
  return () => {
    clearInterval(flush);
    stopAdapter();
  };
}

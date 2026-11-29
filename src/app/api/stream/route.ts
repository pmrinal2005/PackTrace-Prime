import type { NextRequest } from 'next/server';
import { diagnose, keyRole, liveSupabase, TOPIC_NAMES } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const POLL_MS = 400;
const HEARTBEAT_MS = 12_000;
const ROTATE_MS = 52_000; // before Vercel's 60 s function limit

/**
 * Server-Sent Events bridge: tails Supabase `live_event_log` (written by packtracesinkbridge).
 * Stateless & serverless-safe — no long-lived Kafka consumers inside Vercel functions.
 */
export async function GET(req: NextRequest) {
  const sb = liveSupabase();
  if (!sb) return new Response(JSON.stringify({ error: 'live stream unavailable (mock mode or Supabase not configured)' }), { status: 503, headers: { 'content-type': 'application/json' } });

  const url = new URL(req.url);
  const wanted = (url.searchParams.get('topics') ?? '').split(',').map((s) => s.trim()).filter((s) => (TOPIC_NAMES as readonly string[]).includes(s));
  const topics = wanted.length ? wanted : [...TOPIC_NAMES];
  const raw = url.searchParams.get('lastEventId') || req.headers.get('last-event-id') || '';
  let cursor: number | null = /^\d+$/.test(raw) ? Number(raw) : null;
  const enc = new TextEncoder();
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => { if (!closed) { try { controller.enqueue(enc.encode(s)); } catch { closed = true; } } };
      const close = () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        try { controller.close(); } catch { /* already closed */ }
      };
      req.signal.addEventListener('abort', close);

      let lastWarn = 0;
      // errors are never swallowed silently: log server-side + tell the client (throttled to once / 15 s)
      const warn = (msg: string) => {
        const d = diagnose({ message: msg }, keyRole());
        if (Date.now() - lastWarn < 15_000) return;
        lastWarn = Date.now();
        console.error(`[stream] live_event_log read failed (${d.code}): ${msg}`);
        send(`event: source-error\ndata: ${JSON.stringify({ code: d.code, message: d.hint || msg })}\n\n`);
      };

      if (cursor === null) {
        const { data, error } = await sb.from('live_event_log').select('id').order('id', { ascending: false }).limit(1);
        if (error) warn(error.message);
        cursor = Number(data?.[0]?.id ?? 0);
      }
      send(`retry: 400\n: connected\n\n`);
      const started = Date.now();
      let lastBeat = Date.now();

      const tick = async () => {
        if (closed) return;
        try {
          const { data, error } = await sb.from('live_event_log').select('id,payload').gt('id', cursor!).in('topic', topics).order('id', { ascending: true }).limit(500);
          if (error) warn(error.message);
          else if (data?.length) {
            for (const r of data) {
              send(`id: ${r.id}\ndata: ${JSON.stringify(r.payload)}\n\n`);
              cursor = Number(r.id);
            }
            lastBeat = Date.now();
          }
        } catch (e) { warn((e as Error).message); /* transient — next tick retries */ }
        const now = Date.now();
        if (now - started >= ROTATE_MS) {
          // graceful rotation: client reopens with the same lastEventId, zero lost events
          send(`id: ${cursor}\nevent: rotate\ndata: ${JSON.stringify({ lastEventId: cursor })}\n\n`);
          close();
          return;
        }
        if (now - lastBeat >= HEARTBEAT_MS) { send(`: heartbeat\n\n`); lastBeat = now; }
        timer = setTimeout(tick, POLL_MS);
      };
      void tick();
    },
    cancel() {
      closed = true;
      if (timer) clearTimeout(timer);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

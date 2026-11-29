'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, DatabaseZap, WifiOff } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useNow } from '@/lib/selectors';

interface Health {
  status?: string;
  pipeline?: string;
  key?: { role?: string };
  diagnosis?: { code: string; hint: string };
  supabase?: { status?: string; error?: string };
  latest_event_age_ms?: number | null;
}

const TITLES: Record<string, string> = {
  WRONG_KEY_ANON: 'Wrong Supabase key (public/anon key in the service-role slot)',
  MISSING_GRANTS: 'Supabase tables are missing service_role GRANTs',
  SCHEMA_MISSING: 'Supabase schema not applied',
  INVALID_KEY: 'Supabase rejected the API key',
  NETWORK: 'Cannot reach Supabase',
  MISSING_ENV: 'Supabase environment variables missing',
  BAD_URL_OR_KEY: 'SUPABASE_URL / key mismatch',
  EMPTY_DB: 'Supabase is connected but empty — waiting for the Condense sink to write',
};

/**
 * Live-mode only. Makes the previously-silent failure modes visible:
 *  - the snapshot fell back to simulator data (wrong key / missing GRANTs / empty DB),
 *  - the SSE bridge cannot read live_event_log,
 *  - the connection is open but no events have arrived (pipeline stalled).
 * Details are pulled from /api/health (which never exposes secrets). Auto-hides once real data flows.
 */
export function LiveStatusBanner() {
  const source = useStore((s) => s.dataSource);
  const reason = useStore((s) => s.dataReason);
  const issue = useStore((s) => s.streamIssue);
  const conn = useStore((s) => s.connection);
  const last = useStore((s) => s.lastEventAt);
  const now = useNow(1000);
  const [health, setHealth] = useState<Health | null>(null);

  const fallback = source === 'fallback-sim' || source === 'fallback-error';
  const staleFor = conn === 'live' ? now - last : 0;
  const stalled = source === 'supabase' && staleFor > 20_000;
  const visible = source !== 'mock' && (fallback || !!issue || stalled);

  useEffect(() => {
    if (!visible) return;
    let off = false;
    const load = async () => {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        if (!off) setHealth((await r.json()) as Health);
      } catch {
        /* health is best-effort */
      }
    };
    void load();
    const t = setInterval(load, 15_000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [visible]);

  if (!visible) return null;

  const code = issue?.code ?? (fallback ? reason : null) ?? health?.diagnosis?.code ?? null;
  const Icon = fallback ? DatabaseZap : conn === 'reconnecting' ? WifiOff : AlertTriangle;
  const title = fallback
    ? `Showing SIMULATED fallback data — ${TITLES[code ?? ''] ?? 'live pipeline unavailable'}`
    : issue
      ? `Live stream error — ${TITLES[issue.code] ?? issue.code}`
      : `Live pipeline silent for ${Math.round(staleFor / 1000)}s`;
  const detail =
    health?.diagnosis?.hint ??
    issue?.message ??
    (stalled ? 'Supabase is reachable but nothing new has been written. Check the Condense apps (sinkbridge logs, producer running, consumer lag).' : 'Checking /api/health …');

  return (
    <div role="alert" data-testid="live-status-banner" className="pointer-events-none fixed inset-x-0 top-2 z-[60] flex justify-center px-3">
      <div className="pointer-events-auto flex max-w-[860px] items-start gap-3 rounded-2xl border border-[#FACC15]/50 bg-[#1a1608]/92 px-4 py-2.5 text-[#FDE68A] shadow-lg backdrop-blur">
        <Icon size={16} className="mt-0.5 shrink-0" />
        <div className="min-w-0 text-[12px] leading-snug">
          <div className="font-semibold">{title}</div>
          <div className="mt-0.5 text-[11.5px] opacity-85">{detail}</div>
          <div className="num mt-1 text-[10.5px] opacity-65">
            {health?.key?.role ? `key: ${health.key.role} · ` : ''}
            {health?.pipeline ? `pipeline: ${health.pipeline} · ` : ''}
            diagnostics: <a href="/api/health" target="_blank" rel="noreferrer" className="underline">/api/health</a>
          </div>
        </div>
      </div>
    </div>
  );
}

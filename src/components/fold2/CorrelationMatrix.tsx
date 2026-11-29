import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useScoped } from '@/lib/selectors';
import { DRIVERS } from '@/lib/config';
import { t } from '@/lib/format';
import { correlation } from '@/lib/verdict';
import { Card, CardHead, Fresh } from '../ui';

interface Cell { score: number; hrs: number; harsh: number; temp: number; n: number; last?: { start: number; end: number } }

export function CorrelationMatrix() {
  const { list } = useScoped();
  const segments = useStore((s) => s.segments);
  const sel = useStore((s) => s.selectedBatteryId);
  const [tip, setTip] = useState<{ d: string; b: string; c: Cell; x: number; y: number } | null>(null);
  const cols = list;

  const cells = useMemo(() => {
    const m = new Map<string, Cell>();
    segments.forEach((g) => {
      const k = `${g.driver_id}|${g.battery_id}`;
      const end = g.end ? t(g.end) : Date.now();
      const hrs = Math.max(0.1, (end - t(g.start)) / 3600_000);
      const c = m.get(k) ?? { score: 0, hrs: 0, harsh: 0, temp: 0, n: 0 };
      c.hrs += hrs; c.harsh += g.harsh_events; c.temp += g.avg_temp; c.n++;
      if (!c.last || t(g.start) > c.last.start) c.last = { start: t(g.start), end };
      m.set(k, c);
    });
    m.forEach((c) => {
      const rate = c.harsh / c.hrs;
      c.score = correlation({ dtdt: 0.1 + rate * 0.9, harsh: rate * 8, fc: 0, slope: 0 });
      c.temp = c.temp / c.n;
    });
    return m;
  }, [segments]);

  return (
    <Card id="correlation" i={0} className="p-5" lift={false}>
      <CardHead title="Driver × Battery Correlation Matrix" sub="Cell colour = correlation score of harsh-event rate with thermal derivative" right={<Fresh topic="segment" />} />
      <div className="scroll-thin relative mt-4 overflow-x-auto pb-2">
        <table className="w-full border-separate border-spacing-1 text-[10.5px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[104px] bg-transparent" />
              {cols.map((b) => (
                <th key={b.battery_id} className={cn('num px-1 pb-1 font-semibold', sel === b.battery_id ? 'text-ink' : 'text-muted')}>{b.battery_id.slice(3)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DRIVERS.map((d) => (
              <tr key={d.id}>
                <th className="sticky left-0 z-10 whitespace-nowrap pr-2 text-left text-[11px] font-medium" style={{ background: 'var(--card)' }}>
                  {d.name}
                  <span className="num block text-[9.5px] font-normal text-muted">{d.id}</span>
                </th>
                {cols.map((b) => {
                  const c = cells.get(`${d.id}|${b.battery_id}`);
                  const guilty = b.current_driver_id === d.id && b.verdict.status === 'DRIVER_ATTRIBUTED';
                  const cleared = c && c.score < 0.3 && b.verdict.status === 'EXONERATED_ROUTE_CHARGING';
                  return (
                    <td key={b.battery_id} className="p-0">
                      <button
                        disabled={!c}
                        onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); c && setTip({ d: d.name, b: b.battery_id, c, x: r.left + r.width / 2, y: r.top }); }}
                        onMouseLeave={() => setTip(null)}
                        onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); c && setTip({ d: d.name, b: b.battery_id, c, x: r.left + r.width / 2, y: r.top }); }}
                        onBlur={() => setTip(null)}
                        onClick={() => { if (c?.last) { useStore.setState({ selectedBatteryId: b.battery_id, window: { start: c.last.start, end: c.last.end }, recomputedAt: Date.now() }); window.scrollTo({ top: 0, behavior: 'smooth' }); } }}
                        className={cn('relative grid h-9 w-full min-w-[30px] place-items-center rounded-lg transition hover:scale-110', guilty && 'ring-2 ring-[#ff6b6b]')}
                        style={{ background: c ? `rgba(255,107,107,${0.07 + c.score * 0.85})` : 'var(--tile)', boxShadow: guilty ? '0 0 16px rgba(255,107,107,.65)' : undefined, animation: guilty ? 'hot-pulse 2.2s ease-in-out infinite' : undefined }}
                        aria-label={c ? `${d.name} on ${b.battery_id}: correlation ${c.score.toFixed(2)}` : `${d.name} has no custody of ${b.battery_id}`}
                      >
                        {c ? (cleared ? <ShieldCheck size={13} className="text-[#10b981]" /> : <span className={cn('num font-semibold', c.score > 0.55 ? 'text-white' : 'text-ink')}>{c.score.toFixed(2).slice(1)}</span>) : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[10.5px] text-muted">
        <span className="flex items-center gap-1.5">low <span className="h-2 w-24 rounded-full" style={{ background: 'linear-gradient(90deg, rgba(255,107,107,.1), rgba(255,107,107,.95))' }} /> high</span>
        <span className="flex items-center gap-1"><ShieldCheck size={12} className="text-[#10b981]" /> exonerated</span>
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded ring-2 ring-[#ff6b6b]" /> current driver attributed</span>
      </div>
      {tip && (
        <div className="pointer-events-none fixed z-[70] -translate-x-1/2 -translate-y-full rounded-xl bg-[#0a0a0a] px-3 py-2 text-[11px] text-white shadow-2xl dark:bg-white dark:text-black" style={{ left: tip.x, top: tip.y - 8 }}>
          <b>{tip.d}</b> × <span className="num">{tip.b}</span>
          <div className="num mt-0.5 opacity-80">corr {tip.c.score.toFixed(2)} · {tip.c.harsh} harsh / {tip.c.hrs.toFixed(0)}h · {tip.c.temp.toFixed(1)}°C · {tip.c.n} windows</div>
        </div>
      )}
    </Card>
  );
}

import { useStore } from '@/lib/store';
import { PIPELINE_NODES } from '@/lib/config';
import { Card, CardHead, Fresh, Num, Skel, Sparkline } from '../ui';

const NX = (i: number) => 70 + i * 172;
const NY = 100;

export function PipelinePulse() {
  const p = useStore((s) => s.pipeline);
  const hist = useStore((s) => s.epsHistory);
  const swaps = useStore((s) => s.swaps);
  return (
    <Card id="pipeline" i={0} className="p-5" lift={false}>
      <CardHead title="Pipeline Pulse" sub="ingest → validate → join #1 → join #2 → CEP → sinks" right={<Fresh topic="pipeline" />} />
      {!p ? <Skel className="mt-4 h-52 w-full" /> : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="tile p-3.5"><p className="text-[11px] text-muted">Events / sec</p><p className="mt-1 text-[24px] font-semibold leading-none"><Num value={p.events_per_sec} better="none" /></p><Sparkline data={hist} w={110} h={22} className="mt-1" /></div>
            <div className="tile p-3.5"><p className="text-[11px] text-muted">p95 end-to-end latency</p><p className="mt-1 text-[24px] font-semibold leading-none"><Num value={p.p95_latency_ms} better="down" /><span className="text-[12px] text-muted"> ms</span></p></div>
            <div className="tile p-3.5"><p className="text-[11px] text-muted">Consumer lag</p><p className="mt-1 text-[24px] font-semibold leading-none"><Num value={p.consumer_lag} better="down" /><span className="text-[12px] text-muted"> msgs</span></p></div>
            <div className="tile p-3.5"><p className="text-[11px] text-muted">Atomic re-keys</p><p className="mt-1 text-[24px] font-semibold leading-none"><Num value={swaps.length} better="none" /></p><p className="mt-1 text-[10.5px] text-muted">{swaps.filter((s) => s.reordered).length} reordered</p></div>
          </div>
          <div className="scroll-thin mt-3 overflow-x-auto">
            <svg viewBox="0 44 1030 112" className="h-auto min-w-[760px] w-full" role="img" aria-label="Condense topic flow">
              {PIPELINE_NODES.slice(0, -1).map((_, i) => {
                const a = NX(i) + 62;
                const z = NX(i + 1) - 62;
                const eps = p.nodes[i]?.eps ?? 0;
                const n = Math.max(1, Math.min(9, Math.round(eps / 140)));
                const dur = Math.max(0.9, 3.2 - eps / 600);
                return (
                  <g key={i}>
                    <path id={`edge${i}`} d={`M${a} ${NY} C ${a + 28} ${NY}, ${z - 28} ${NY}, ${z} ${NY}`} fill="none" stroke="var(--hair)" strokeWidth="2.5" />
                    <path d={`M${a} ${NY} L${z} ${NY}`} className="dash-flow" stroke="#4ade80" strokeOpacity=".5" strokeWidth="1.5" fill="none" />
                    {Array.from({ length: n }, (_, k) => (
                      <circle key={k} r="3.2" fill="#4ade80" style={{ filter: 'drop-shadow(0 0 4px #4ade80)' }}>
                        <animateMotion dur={`${dur}s`} begin={`${(k * dur) / n}s`} repeatCount="indefinite"><mpath href={`#edge${i}`} /></animateMotion>
                      </circle>
                    ))}
                  </g>
                );
              })}
              {PIPELINE_NODES.map((n, i) => {
                const node = p.nodes.find((x) => x.id === n.id);
                const lag = node?.lag ?? 0;
                const col = lag < 20 ? '#4ade80' : lag < 60 ? '#facc15' : '#ef4444';
                return (
                  <g key={n.id}>
                    <rect x={NX(i) - 62} y={NY - 46} width="124" height="92" rx="18" fill="var(--tile)" stroke={col} strokeOpacity=".7" strokeWidth="1.4" />
                    <circle cx={NX(i) + 48} cy={NY - 32} r="4" fill={col} className="hot-pulse" />
                    <text x={NX(i)} y={NY - 22} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--text)">{n.label}</text>
                    <text x={NX(i)} y={NY - 8} textAnchor="middle" fontSize="8.5" fill="var(--muted)">{n.topic}</text>
                    <text x={NX(i)} y={NY + 15} textAnchor="middle" fontSize="15" fontWeight="600" className="num" fill="var(--text)">{node?.eps ?? '…'}<tspan fontSize="9" fill="var(--muted)"> ev/s</tspan></text>
                    <text x={NX(i)} y={NY + 33} textAnchor="middle" fontSize="10" className="num" fill={col}>lag {lag}</text>
                  </g>
                );
              })}
            </svg>
          </div>
        </>
      )}
    </Card>
  );
}

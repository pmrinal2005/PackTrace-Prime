import { useStore } from './store';
import { fmtRange, VERDICT, download, t } from './format';
import { ruleText } from './verdict';
import type { WindowVerdict } from './selectors';

export function buildEvidencePack(batteryId: string, wv: WindowVerdict) {
  const s = useStore.getState();
  const b = s.batteries[batteryId];
  return {
    generated_at: new Date().toISOString(),
    battery_id: batteryId,
    chemistry: b?.chemistry,
    capacity_kwh: b?.capacity_kwh,
    verdict: { status: wv.status, label: VERDICT[wv.status].label, confidence: wv.confidence, correlation_score: wv.score },
    window: { vehicle_id: wv.vehicle, driver_id: wv.driver, start: new Date(wv.start).toISOString(), end: new Date(wv.end).toISOString(), human: fmtRange(wv.start, wv.end) },
    rules: wv.evidence.map((e) => ({ ...e, text: ruleText(e) })),
    harsh_events: s.harsh.filter((h) => h.battery_id === batteryId && h.ts >= wv.start && h.ts <= wv.end),
    custody_ledger: s.segments.filter((g) => g.battery_id === batteryId),
    notes: s.notes.filter((n) => n.battery_id === batteryId).slice(0, 5),
  };
}

export function exportEvidence(batteryId: string, wv: WindowVerdict) {
  const pack = buildEvidencePack(batteryId, wv);
  download(`dispute-pack-${batteryId}.json`, pack);
  useStore.getState().toast({ severity: 'ok', title: 'Evidence exported', body: `${pack.rules.length} rules · ${pack.harsh_events.length} harsh events · ${pack.custody_ledger.length} custody windows` });
}

export function disputeText(batteryId: string, wv: WindowVerdict) {
  const m = VERDICT[wv.status];
  const passed = wv.evidence.filter((e) => e.passed).map(ruleText);
  const failed = wv.evidence.filter((e) => !e.passed).map(ruleText);
  return `DISPUTE NOTE · ${batteryId}\nWindow: ${fmtRange(wv.start, wv.end)} on ${wv.vehicle || 'n/a'} (driver ${wv.driver || 'n/a'})\nFinding: ${m.label} at ${Math.round(wv.confidence * 100)}% confidence, correlation ${wv.score.toFixed(2)}.\nSupporting: ${passed.join('; ') || 'none'}.\nNot supported: ${failed.join('; ') || 'none'}.\nRecommendation: ${wv.status === 'DRIVER_ATTRIBUTED' ? 'route to driver coaching and hold charge dispute' : wv.status === 'EXONERATED_ROUTE_CHARGING' ? 'close driver dispute; review route and charging profile' : wv.status === 'FAST_CHARGE_ACCELERATED' ? 'throttle fast-charge cadence at the docking station' : 'continue monitoring'}.`;
}

export const inWindow = (ts: number, wv: WindowVerdict) => ts >= wv.start && ts <= wv.end;
export { t };

import { THRESHOLDS as T } from './config';
import type { Evidence, Risk, VerdictStatus } from './types';

export interface RuleInput {
  dtdt: number;
  harsh: number;
  fc: number;
  slope: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function correlation(i: RuleInput) {
  return clamp(0.5 * Math.min(1, i.harsh / 10) + 0.5 * Math.min(1, Math.max(0, i.dtdt) / 1.2), 0, 1);
}

export function classify(i: RuleInput) {
  const corr = correlation(i);
  const badSlope = i.slope <= T.sohSlope;
  let status: VerdictStatus;
  if (i.fc >= T.fastCharge && corr < 0.7) status = 'FAST_CHARGE_ACCELERATED';
  else if (corr >= T.correlation && (badSlope || i.dtdt > T.dtdt)) status = 'DRIVER_ATTRIBUTED';
  else if (badSlope && corr < 0.4) status = 'EXONERATED_ROUTE_CHARGING';
  else if (corr >= 0.4 || i.dtdt > T.dtdt * 0.7) status = 'MONITORING';
  else status = 'NOMINAL';
  let confidence: number;
  switch (status) {
    case 'DRIVER_ATTRIBUTED':
      confidence = 0.6 + corr * 0.38;
      break;
    case 'EXONERATED_ROUTE_CHARGING':
      confidence = 0.62 + (0.4 - corr) * 0.8 + Math.min(0.1, Math.abs(i.slope) * 0.1);
      break;
    case 'FAST_CHARGE_ACCELERATED':
      confidence = 0.64 + Math.min(0.3, (i.fc - T.fastCharge) * 0.08 + 0.1);
      break;
    case 'MONITORING':
      confidence = 0.45 + corr * 0.25;
      break;
    default:
      confidence = 0.86 + Math.min(0.1, (0.4 - corr) * 0.2);
  }
  return { status, confidence: clamp(confidence, 0.3, 0.99), score: corr };
}

export function evaluateRules(i: RuleInput, score: number): Evidence[] {
  return [
    { rule: 'thermal_derivative', passed: i.dtdt > T.dtdt, metric: 'dT/dt °C/min', value: +i.dtdt.toFixed(2), baseline: T.dtdt },
    { rule: 'harsh_events', passed: i.harsh >= T.harsh, metric: 'harsh events', value: Math.round(i.harsh), baseline: T.harsh },
    { rule: 'fast_charge_cluster', passed: i.fc >= T.fastCharge, metric: 'fast-charges 24h', value: i.fc, baseline: T.fastCharge },
    { rule: 'soh_slope', passed: i.slope <= T.sohSlope, metric: 'SoH slope %/wk', value: +i.slope.toFixed(2), baseline: T.sohSlope },
    { rule: 'correlation', passed: score >= T.correlation, metric: 'corr score', value: +score.toFixed(2), baseline: T.correlation },
  ];
}

export function riskOf(temp: number, dtdt: number): Risk {
  if (temp >= 50 || dtdt >= 1.5) return 'critical';
  if (temp >= 43 || dtdt >= 1.0) return 'risk';
  if (temp >= 37 || dtdt >= 0.6) return 'watch';
  return 'nominal';
}

/** human text for a CEP rule outcome, derived entirely from its evidence record */
export function ruleText(e: Evidence): string {
  switch (e.rule) {
    case 'thermal_derivative':
      return `Thermal derivative ${e.value}°C/min ${e.passed ? 'above' : 'below'} ${e.baseline}`;
    case 'harsh_events':
      return e.passed ? `${e.value} harsh events in custody window` : `Only ${e.value} harsh events (limit ${e.baseline})`;
    case 'fast_charge_cluster':
      return e.passed ? `${e.value} fast-charges in 24h` : 'No fast-charge clustering';
    case 'soh_slope':
      return `SoH slope ${e.value}%/wk ${e.passed ? 'beyond' : 'within'} ${e.baseline}`;
    case 'correlation':
      return `Correlation ${e.value.toFixed(2)} ${e.passed ? '≥' : '<'} ${e.baseline?.toFixed(2)}`;
    default:
      return `${e.metric} ${e.value}`;
  }
}

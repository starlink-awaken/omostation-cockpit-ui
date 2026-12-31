import type { HealthSummary } from '../types/cockpit';

type Observation = { state: 'observed'; source: string; value: unknown };
type Quality = 'complete' | 'partial' | 'unavailable';
type ServiceCount = { active: number; total: number };
export type HealthEvidence = {
  score: number | null;
  scoreSource: string | null;
  services: ServiceCount | null;
  tasks: number | null;
  requests: number | null;
  quality: Quality;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function observation(value: unknown, sources: string[]): Observation | null {
  if (!record(value) || value.state !== 'observed' || typeof value.source !== 'string' ||
      !sources.includes(value.source)) return null;
  return { state: 'observed', source: value.source, value: value.value };
}
function count(value: unknown, maximum = Number.MAX_SAFE_INTEGER): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : null;
}

export function projectHealthSummary(summary: HealthSummary | null): HealthEvidence {
  const empty: HealthEvidence = { score: null, scoreSource: null, services: null, tasks: null,
    requests: null, quality: 'unavailable' };
  if (!record(summary)) return empty;
  if (!record(summary.observations)) return empty;
  if (summary.data_quality === 'unavailable') return empty;
  const fields = summary.observations;
  const scoreObs = observation(fields.health_score, ['l4_document_freshness', 'runtime_service_ratio']);
  let score = count(scoreObs?.value, 100);
  const svc = observation(fields.active_services, ['runtime_service_probe'])?.value;
  const active = record(svc) ? count(svc.active) : null;
  const total = record(svc) ? count(svc.total) : null;
  const services = active !== null && total !== null && total > 0 && active <= total ? { active, total } : null;
  if (scoreObs?.source === 'runtime_service_ratio' && (!services || score === null || Math.abs(score - services.active / services.total * 100) > 0.500000001)) score = null;
  const tasks = count(observation(fields.active_tasks, ['omo_active_queue'])?.value);
  const requests = count(observation(fields.today_requests, ['l4_request_count'])?.value);
  // No measured trend source exists in the current producer contract. Never promote legacy zero.
  const observed = [score, services, tasks, requests].filter((v) => v !== null).length;
  const quality = observed === 0 ? 'unavailable' : observed === 4 && summary.data_quality === 'complete' ? 'complete' : 'partial';
  return { score, scoreSource: score !== null ? scoreObs?.source ?? null : null, services, tasks, requests,
    quality };
}

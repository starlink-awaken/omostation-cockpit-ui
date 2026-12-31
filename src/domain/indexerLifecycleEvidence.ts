type LocalState = 'NOT_STARTED' | 'RUNNING' | 'STOPPED' | 'ENDED' | 'FAILED' | 'UNAVAILABLE';
type RegistrationState = 'UNMEASURED' | 'PENDING' | 'ACKNOWLEDGED' | 'PARTIAL' | 'UNCONFIRMED' | 'STALE' | 'INVALID' | 'UNAVAILABLE';
export interface IndexerLifecycleEvidence {
  local: LocalState;
  registration: RegistrationState;
  acknowledged: number | null;
  expected: number | null;
  observedAt: number | null;
  expiresAt: number | null;
  refreshing: boolean;
}
const localStates: LocalState[] = ['NOT_STARTED', 'RUNNING', 'STOPPED', 'ENDED', 'FAILED', 'UNAVAILABLE'];
const registrationStates: RegistrationState[] = ['UNMEASURED', 'PENDING', 'ACKNOWLEDGED', 'PARTIAL', 'UNCONFIRMED', 'STALE'];
const empty = (registration: RegistrationState = 'UNAVAILABLE'): IndexerLifecycleEvidence => ({
  local: 'UNAVAILABLE', registration, acknowledged: null, expected: null, observedAt: null, expiresAt: null, refreshing: false,
});
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function epoch(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && Number.isSafeInteger(Math.trunc(value * 1000)) ? value : null;
}
export function projectIndexerLifecycle(value: unknown, now = Date.now()): IndexerLifecycleEvidence {
  if (!record(value)) return empty();
  if (value.schema !== 'cockpit.knowledge-indexer-observation/v1' || value.business_health !== 'UNKNOWN' ||
      value.execution_authority !== false || !localStates.includes(value.local_task_state as LocalState) || !Number.isFinite(now)) return empty('INVALID');
  const local = value.local_task_state as LocalState;
  if (local === 'UNAVAILABLE' && value.registration === null) return empty();
  const r = value.registration;
  if (!record(r) || !registrationStates.includes(r.state as RegistrationState) || r.expected_patterns !== 2 ||
      typeof r.refresh_in_progress !== 'boolean' || (local !== 'RUNNING' && r.refresh_in_progress)) return empty('INVALID');
  const registration = r.state as RegistrationState;
  const base = { ...empty(registration), local, refreshing: r.refresh_in_progress, expected: 2 };
  if (registration === 'UNMEASURED' || registration === 'PENDING') {
    return r.acknowledged_patterns === null && r.observed_at_epoch === null && r.expires_at_epoch === null
      ? base : empty('INVALID');
  }
  if (local !== 'RUNNING') return empty('INVALID');
  const observed = epoch(r.observed_at_epoch), expires = epoch(r.expires_at_epoch);
  if (observed === null || expires === null || observed * 1000 > now || Math.abs(expires - observed - 300) > 0.000001)
    return empty('INVALID');
  const bound = { ...base, observedAt: observed * 1000, expiresAt: expires * 1000 };
  if (registration === 'STALE') return r.acknowledged_patterns === null ? bound : empty('INVALID');
  if (registration === 'UNCONFIRMED' && r.acknowledged_patterns !== null) return empty('INVALID');
  if (registration === 'ACKNOWLEDGED' && r.acknowledged_patterns !== 2) return empty('INVALID');
  if (registration === 'PARTIAL' && r.acknowledged_patterns !== 1) return empty('INVALID');
  if (now >= expires * 1000) return { ...bound, registration: 'STALE', acknowledged: null };
  return { ...bound, acknowledged: registration === 'ACKNOWLEDGED' || registration === 'PARTIAL' ? r.acknowledged_patterns as number : null };
}

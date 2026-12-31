/** Independent passive coverage, never a service-health percentage or action. */
export type CoverageState = 'observed' | 'partial' | 'stale' | 'unavailable' | 'invalid';
export interface WorkAgentCoverageEvidence {
  state: CoverageState;
  declared: number | null;
  selected: number | null;
  successful: number | null;
  missing: number | null;
  unexpected: number | null;
  observedAt: number | null;
  expiresAt: number | null;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1000 ? value : null;
}
function instant(value: unknown): number | null {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : null;
}
function empty(state: CoverageState = 'unavailable'): WorkAgentCoverageEvidence {
  return { state, declared: null, selected: null, successful: null, missing: null, unexpected: null,
    observedAt: null, expiresAt: null };
}

export function projectWorkAgentCoverage(value: unknown, now = Date.now()): WorkAgentCoverageEvidence {
  if (!record(value)) return empty();
  if (value.scope !== 'PASSIVE_LOCAL_COUNT_ONLY' || value.business_health !== 'UNKNOWN' ||
      value.execution_authority !== false || value.denominator_semantics !== 'declared_assets_not_required_probe_targets') return empty('invalid');
  if (value.state === 'STALE') return empty('stale');
  if (value.state === 'INVALID') return empty('invalid');
  if (value.state !== 'OBSERVED' && value.state !== 'PARTIAL') return empty();
  if (value.provenance_matched !== true || !record(value.coverage) || !Number.isFinite(now)) return empty('invalid');
  const observedAt = instant(value.observed_at);
  const expiresAt = instant(value.expires_at);
  if (observedAt === null || expiresAt === null || observedAt > now || expiresAt - observedAt !== 86_400_000) return empty('invalid');
  if (now > expiresAt) return { ...empty('stale'), observedAt, expiresAt };
  const c = value.coverage;
  const selected = count(c.selected_snapshot_asset_count);
  const successful = count(c.current_successful_ssh_observation_count);
  if (selected === null || successful === null || successful > selected) return empty('invalid');
  if (value.state === 'PARTIAL') {
    if (['declared_asset_count', 'declared_assets_in_selected_snapshot', 'declared_assets_with_current_successful_ssh_observation',
         'declared_missing_count', 'unexpected_snapshot_count'].some(key => c[key] !== null)) return empty('invalid');
    return { ...empty('partial'), selected, successful, observedAt, expiresAt };
  }
  const declared = count(c.declared_asset_count);
  const common = count(c.declared_assets_in_selected_snapshot);
  const declaredSuccess = count(c.declared_assets_with_current_successful_ssh_observation);
  const missing = count(c.declared_missing_count);
  const unexpected = count(c.unexpected_snapshot_count);
  if (declared === null || common === null || declaredSuccess === null || missing === null || unexpected === null ||
      common + missing !== declared || common + unexpected !== selected || declaredSuccess > common || declaredSuccess > successful) return empty('invalid');
  return { state: 'observed', declared, selected, successful, missing, unexpected, observedAt, expiresAt };
}

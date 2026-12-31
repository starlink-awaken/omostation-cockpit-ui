import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HealthSummary } from '../../types/cockpit';
import WorkAgentCoverageSection from './WorkAgentCoverageSection';
import { projectWorkAgentCoverage } from '../../domain/workAgentCoverageEvidence';

const NOW = Date.parse('2026-12-31T10:00:00Z');
function observation() {
  return { state: 'OBSERVED', scope: 'PASSIVE_LOCAL_COUNT_ONLY', provenance_matched: true,
    business_health: 'UNKNOWN', execution_authority: false, denominator_semantics: 'declared_assets_not_required_probe_targets',
    observed_at: new Date(NOW - 3600_000).toISOString(), expires_at: new Date(NOW + 23 * 3600_000).toISOString(),
    coverage: { declared_asset_count: 3, selected_snapshot_asset_count: 2, declared_assets_in_selected_snapshot: 2,
      current_successful_ssh_observation_count: 1, declared_assets_with_current_successful_ssh_observation: 1,
      declared_missing_count: 1, unexpected_snapshot_count: 0 } };
}
function summary(value: unknown) {
  return { external_observations: { work_agent_coverage: value } } as HealthSummary;
}

describe('Work-Agent passive coverage card', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());
  it('shows independent count evidence and explicitly real zero', () => {
    render(<WorkAgentCoverageSection summary={summary(observation())} loading={false} unavailable={false} />);
    expect(screen.getByRole('status').textContent).toContain('已观测');
    expect(screen.getByText('声明资产')).toBeTruthy();
    expect(screen.getByText('快照未声明').nextElementSibling?.textContent).toBe('0');
    expect(screen.getByText(/不证明业务健康/)).toBeTruthy();
  });
  it('does not render previous counts while loading, unavailable or absent', () => {
    const view=render(<WorkAgentCoverageSection summary={summary(observation())} loading={true} unavailable={false} />);
    expect(screen.queryByText('声明资产')).toBeNull();
    view.rerender(<WorkAgentCoverageSection summary={summary(observation())} loading={false} unavailable={true} />);
    expect(screen.queryByText('声明资产')).toBeNull();
    view.rerender(<WorkAgentCoverageSection summary={null} loading={false} unavailable={false} />);
    expect(screen.getByRole('status').textContent).toContain('未接入或未测量');
  });
  it('locally invalidates current evidence at original expiry', () => {
    const sample=observation(); sample.observed_at=new Date(NOW-86_399_999).toISOString(); sample.expires_at=new Date(NOW+1).toISOString();
    render(<WorkAgentCoverageSection summary={summary(sample)} loading={false} unavailable={false} />);
    expect(screen.getByText('声明资产')).toBeTruthy();
    act(() => vi.advanceTimersByTime(5));
    expect(screen.getByRole('status').textContent).toContain('已过期');
    expect(screen.queryByText('声明资产')).toBeNull();
  });
  it('rejects forged authority, invalid counts and mismatched deadline', () => {
    expect(projectWorkAgentCoverage({...observation(),execution_authority:true},NOW).state).toBe('invalid');
    const broken=observation(); broken.coverage.declared_missing_count=0;
    expect(projectWorkAgentCoverage(broken,NOW).state).toBe('invalid');
    expect(projectWorkAgentCoverage({...observation(), expires_at:new Date(NOW+1000).toISOString()},NOW).state).toBe('invalid');
  });
  it('partial snapshot retains valid counts without invented declaration counts', () => {
    const sample={...observation(),state:'PARTIAL',coverage:{selected_snapshot_asset_count:2,current_successful_ssh_observation_count:0,
      declared_asset_count:null,declared_assets_in_selected_snapshot:null,declared_assets_with_current_successful_ssh_observation:null,declared_missing_count:null,unexpected_snapshot_count:null}};
    const data=projectWorkAgentCoverage(sample,NOW);
    expect(data.state).toBe('partial');expect(data.declared).toBeNull();expect(data.successful).toBe(0);
    expect(projectWorkAgentCoverage({...sample,coverage:{...sample.coverage,declared_asset_count:3}},NOW).state).toBe('invalid');
  });
});

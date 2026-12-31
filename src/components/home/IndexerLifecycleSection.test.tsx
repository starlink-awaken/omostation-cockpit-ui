import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IndexerLifecycleSection from './IndexerLifecycleSection';
import { projectIndexerLifecycle } from '../../domain/indexerLifecycleEvidence';
const NOW = 2_000_000;
function evidence(overrides: Record<string, unknown> = {}) {
  return { schema: 'cockpit.knowledge-indexer-observation/v1', local_task_state: 'RUNNING',
    business_health: 'UNKNOWN', execution_authority: false,
    registration: { state: 'PARTIAL', expected_patterns: 2, acknowledged_patterns: 1,
      observed_at_epoch: 1900, expires_at_epoch: 2200, refresh_in_progress: false, ...overrides } };
}
afterEach(() => { cleanup(); vi.useRealTimers(); });
describe('knowledge indexer passive evidence', () => {
  it('distinguishes local task from partial registration response', () => {
    vi.useFakeTimers();vi.setSystemTime(NOW);
    render(<IndexerLifecycleSection payload={evidence()} />);
    expect(screen.getByText('本地任务运行中')).toBeInTheDocument();
    expect(screen.getByText(/部分模式响应已确认/)).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText(/不证明远端服务健康/)).toBeInTheDocument();
    expect(screen.getByText(/原始回执/).textContent).toMatch(/\d{2}:\d{2}:\d{2}\s+GMT/);
  });
  it('expires locally without receiving another backend read', () => {
    vi.useFakeTimers();vi.setSystemTime(NOW);
    render(<IndexerLifecycleSection payload={evidence()} />);
    act(() => {vi.advanceTimersByTime(200_000);});
    expect(screen.getByText(/注册回执已过期/)).toBeInTheDocument();
    expect(screen.queryByText('1 / 2')).not.toBeInTheDocument();
  });
  it('failed or missing responses never display the previous success count', () => {
    vi.useFakeTimers();vi.setSystemTime(NOW);
    const view=render(<IndexerLifecycleSection payload={evidence({state:'ACKNOWLEDGED',acknowledged_patterns:2})} />);
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    view.rerender(<IndexerLifecycleSection payload={evidence({state:'UNCONFIRMED',acknowledged_patterns:null})} />);
    expect(screen.getByText(/本轮注册未核实/)).toBeInTheDocument();
    expect(screen.queryByText('2 / 2')).not.toBeInTheDocument();
    view.rerender(<IndexerLifecycleSection payload={undefined} />);
    expect(screen.getByText(/后台观测不可用/)).toBeInTheDocument();
  });
  it('rejects contradictory counts, unauthorized and future receipts', () => {
    for (const bad of [evidence({acknowledged_patterns:2}), evidence({expires_at_epoch:2201}),
      {...evidence(),execution_authority:true}, {...evidence(),local_task_state:'STOPPED'}]) {
      expect(projectIndexerLifecycle(bad,NOW).acknowledged).toBeNull();
      expect(projectIndexerLifecycle(bad,NOW).registration).toBe('INVALID');
    }
    expect(projectIndexerLifecycle(evidence(),1_899_999).registration).toBe('INVALID');
  });
  it('preserves not-started as explicit unmeasured, not local running', () => {
    const sample={...evidence({state:'UNMEASURED',acknowledged_patterns:null,observed_at_epoch:null,expires_at_epoch:null}),local_task_state:'NOT_STARTED'};
    const projected=projectIndexerLifecycle(sample,NOW);
    expect(projected.local).toBe('NOT_STARTED');expect(projected.acknowledged).toBeNull();
  });
});

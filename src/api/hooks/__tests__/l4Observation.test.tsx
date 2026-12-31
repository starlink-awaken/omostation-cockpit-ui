import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { isL4DomainReady, summarizeL4Coverage, useL4Health, useL4Signals, type L4HealthData } from '../governance';

function fixture(): L4HealthData {
  return {
    timestamp: new Date().toISOString(), data_quality: 'degraded', total_domains: 2, document_domains: 2,
    healthy_count: 1, unhealthy_count: 0, health_rate: '100.0%',
    domains: [{ id: 'demo', name: 'Fixture', exists: true, fresh: true, issue_count: 0, issues: [],
      has_state: false, has_status: true, signal_count: 1, capabilities: [] }],
  };
}
function wrapper() {
  const client = new QueryClient();
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('L4 observation contract', () => {
  it('does not treat source freshness as readiness or complete coverage', () => {
    const data = fixture();
    expect(isL4DomainReady(data.domains[0])).toBe(false);
    expect(summarizeL4Coverage(data)).toMatchObject({ observed: 1, ready: 0, missing: 1, notReady: 1, complete: false });
    expect(summarizeL4Coverage({ ...data, data_quality: 'unavailable' })).toBeNull();
  });
  it('reports count inconsistency and stale provenance rather than complete', () => {
    const data = fixture();
    const stale = { ...data, timestamp: '2026-01-01T00:00:00Z', healthy_count: 0 };
    expect(summarizeL4Coverage(stale)).toMatchObject({ complete: false, timestampCurrent: false, countConsistent: false });
  });
  it('uses the raw health payload and the plural signal API path', async () => {
    const health = fixture();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(
      String(input).endsWith('/signals') ? { data_quality: 'live', total_signals: 0, by_domain: {}, by_type: {}, patterns: [], risks: [] } : health
    )));
    vi.stubGlobal('fetch', fetcher);
    const { result } = renderHook(() => ({ health: useL4Health(), signals: useL4Signals() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.health.isSuccess && result.current.signals.isSuccess).toBe(true));
    expect(result.current.health.data?.domains).toEqual(health.domains);
    expect(result.current.signals.data?.total_signals).toBe(0);
    expect(fetcher.mock.calls.map(([input]) => String(input))).toContain('/api/l4/signals');
  });
});

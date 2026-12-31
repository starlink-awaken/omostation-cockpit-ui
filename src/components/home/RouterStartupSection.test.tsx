import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RouterStartupSection from './RouterStartupSection';

const row = (module: string, status: string) => ({ module, status, route_count: status === 'loaded' ? 1 : 0 });
const loaded = row('cockpit.web.api_health', 'loaded');
const optional = row('cockpit.web.api_compute', 'unavailable');
const critical = row('cockpit.web.governance.api', 'critical_unavailable');
const report = (status: string, criticalFailed: typeof loaded[], degraded: typeof loaded[], items: typeof loaded[]) => ({
  status, summary: { total: items.length, loaded: items.filter((i) => i.status === 'loaded').length,
    critical_failed: criticalFailed.length, unavailable: criticalFailed.length, degraded: degraded.length },
  critical_failed: criticalFailed, degraded, items,
});
const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RouterStartupSection /></QueryClientProvider>);
};

afterEach(() => { cleanup(); vi.mocked(fetch).mockReset(); });
describe('router startup evidence', () => {
  it('does not confuse a loading or empty report with ready', async () => {
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(() => undefined));
    mount();
    expect(screen.getByText('正在读取路由加载证据')).toBeInTheDocument();
    cleanup();
    vi.mocked(fetch).mockResolvedValue(respond(report('attention', [], [], [])));
    mount();
    expect(await screen.findByText('尚无路由加载证据')).toBeInTheDocument();
    expect(screen.queryByText('路由加载就绪')).not.toBeInTheDocument();
  });
  it('labels optional failure as attention and critical failure as degraded', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(respond(report('attention', [], [optional], [loaded, optional])));
    mount();
    expect(await screen.findByText('部分路由未就绪')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('非关键异常：1')).toBeInTheDocument();
    fireEvent.click(screen.getByText('查看未就绪路由'));
    expect(screen.getByText(optional.module)).toBeVisible();
    cleanup();
    vi.mocked(fetch).mockResolvedValueOnce(respond(report('degraded', [critical], [], [loaded, critical])));
    mount();
    expect(await screen.findByText('关键路由不可用')).toBeInTheDocument();
    expect(screen.getByText('关键异常：1')).toBeInTheDocument();
    fireEvent.click(screen.getByText('查看未就绪路由'));
    expect(screen.getByText(critical.module)).toBeVisible();
    expect(screen.queryByText('路由加载就绪')).not.toBeInTheDocument();
  });
  it('refreshes from ready through HTTP failure to recovery without showing stale readiness', async () => {
    vi.mocked(fetch)
      .mockImplementationOnce(async () => respond(report('ready', [], [], [loaded])))
      .mockImplementationOnce(async () => new Response('unavailable', { status: 503 }))
      .mockImplementationOnce(async () => respond(report('ready', [], [], [loaded])));
    mount();
    expect(await screen.findByText('路由加载就绪')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新路由证据' }));
    expect(await screen.findByText('路由加载证据不可用')).toBeInTheDocument();
    expect(screen.queryByText('路由加载就绪')).not.toBeInTheDocument();
    expect(screen.queryByText('1 / 1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新路由证据' }));
    expect(await screen.findByText('路由加载就绪')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(vi.mocked(fetch).mock.calls.every(([url, opts]) => url === '/api/cockpit/router-health' && opts?.method === 'GET')).toBe(true);
  });
  it.each([
    {},
    { ...report('ready', [], [], [loaded]), summary: { total: 1, loaded: 0, critical_failed: 0, unavailable: 0, degraded: 0 } },
    report('ready', [], [optional], [loaded, optional]),
    report('ready', [], [], []),
    { ...report('ready', [], [], [loaded]), items: [loaded, loaded] },
    report('attention', [], [optional], [loaded, critical]),
  ])('fails closed on an invalid/contradictory 200 report (%j)', async (payload) => {
    vi.mocked(fetch).mockResolvedValue(respond(payload));
    mount();
    expect(await screen.findByText('路由加载证据不可用')).toBeInTheDocument();
    expect(screen.queryByText('路由加载就绪')).not.toBeInTheDocument();
  });
  it('shows independent knowledge-indexer evidence on the same read and hides it on failed refresh', async () => {
    const at = Date.now() / 1000 - 30;
    const value = { ...report('ready', [], [], [loaded]), background_observations: { knowledge_indexer: {
      schema: 'cockpit.knowledge-indexer-observation/v1', local_task_state: 'RUNNING',
      business_health: 'UNKNOWN', execution_authority: false,
      registration: { state: 'PARTIAL', expected_patterns: 2, acknowledged_patterns: 1,
        observed_at_epoch: at, expires_at_epoch: at + 300, refresh_in_progress: false },
    } } };
    vi.mocked(fetch).mockResolvedValueOnce(respond(value)).mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    mount();
    expect(await screen.findByText('路由加载就绪')).toBeInTheDocument();
    expect(screen.getByText(/部分模式响应已确认/)).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新路由证据' }));
    expect(await screen.findByText('路由加载证据不可用')).toBeInTheDocument();
    expect(screen.queryByText('1 / 2')).not.toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(fetch).mock.calls.every(([url, opts]) => url === '/api/cockpit/router-health' && opts?.method === 'GET')).toBe(true);
  });

});

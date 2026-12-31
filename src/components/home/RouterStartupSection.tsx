import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../api/client';
import IndexerLifecycleSection from './IndexerLifecycleSection';

type ReportStatus = 'ready' | 'attention' | 'degraded';
type RouterSummary = {
  total: number;
  loaded: number;
  critical_failed: number;
  unavailable: number;
  degraded: number;
};
type RouterEntry = { module: string; status: string };
type RouterReport = { status: ReportStatus; summary: RouterSummary; critical: RouterEntry[]; degraded: RouterEntry[]; indexer?: unknown };

const ENDPOINT = '/api/cockpit/router-health';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseEntries(value: unknown): RouterEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries: RouterEntry[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.module !== 'string' || !entry.module ||
        typeof entry.status !== 'string' || !entry.status || seen.has(entry.module)) return null;
    seen.add(entry.module);
    entries.push({ module: entry.module, status: entry.status });
  }
  return entries;
}

// A 200 response alone does not establish router readiness. Check the producer's
// summary and its observation rows for internal consistency. Ignore diagnostic
// exception text, which is not an operator-facing readiness claim.
function parseReport(value: unknown): RouterReport | null {
  if (!isRecord(value) || !isRecord(value.summary)) return null;
  const { status, summary } = value;
  if (status !== 'ready' && status !== 'attention' && status !== 'degraded') return null;
  const keys = ['total', 'loaded', 'critical_failed', 'unavailable', 'degraded'] as const;
  for (const key of keys) {
    if (typeof summary[key] !== 'number' || !Number.isSafeInteger(summary[key]) || summary[key] < 0) return null;
  }
  const result = Object.fromEntries(keys.map((key) => [key, summary[key]])) as RouterSummary;
  const items = parseEntries(value.items);
  const critical = parseEntries(value.critical_failed);
  const degraded = parseEntries(value.degraded);
  if (!items || !critical || !degraded) return null;
  const failed = new Map(items.filter((row) => row.status !== 'loaded').map((row) => [row.module, row.status]));
  const classified = [...critical, ...degraded];
  if (result.total !== items.length || result.loaded !== items.length - failed.size ||
      result.critical_failed !== critical.length || result.unavailable !== critical.length ||
      result.degraded !== degraded.length || failed.size !== classified.length ||
      new Set(classified.map((row) => row.module)).size !== classified.length ||
      classified.some((row) => failed.get(row.module) !== row.status)) return null;
  const expected = critical.length ? 'degraded' : degraded.length || !items.length ? 'attention' : 'ready';
  return status === expected ? { status, summary: result, critical, degraded,
    indexer: isRecord(value.background_observations) ? value.background_observations.knowledge_indexer : undefined } : null;
}

export default function RouterStartupSection() {
  const query = useQuery({
    queryKey: ['home-router-startup'],
    queryFn: async ({ signal }) => {
      const response = await apiFetch<unknown>(ENDPOINT, { signal, timeout: 10000 });
      const report = response.ok ? parseReport(response.data) : null;
      if (!report) throw new Error('Router evidence unavailable');
      return report;
    },
    retry: false,
    refetchInterval: 30000,
    staleTime: 30000,
  });
  const report = query.isError ? null : query.data;
  const label = query.isFetching ? '正在读取路由加载证据'
    : !report ? '路由加载证据不可用'
    : report.summary.total === 0 ? '尚无路由加载证据'
    : report.status === 'degraded' ? '关键路由不可用'
    : report.status === 'attention' ? '部分路由未就绪'
    : '路由加载就绪';
  const current = query.isFetching ? null : report;
  return (
    <section className="router-startup-section" aria-label="BFF 路由启动诊断">
      <div className="router-startup-heading">
        <h3 className="section-title">BFF 路由启动诊断</h3>
        <button className="antd-btn" type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>
          刷新路由证据
        </button>
      </div>
      <div role={current?.status === 'degraded' || query.isError ? 'alert' : 'status'}>
        <strong>{label}</strong>
        {current && current.summary.total > 0 && (
          <ul className="router-startup-stats" aria-label="路由加载统计">
            <li>已加载：<strong>{current.summary.loaded} / {current.summary.total}</strong></li>
            <li>关键异常：{current.summary.critical_failed}</li>
            <li>非关键异常：{current.summary.degraded}</li>
          </ul>
        )}
      </div>
      {current && (current.critical.length > 0 || current.degraded.length > 0) && (
        <details>
          <summary>查看未就绪路由</summary>
          {current.critical.length > 0 && <div>
            <strong>关键路由</strong>
            <ul>{current.critical.map((row) => <li key={row.module}>{row.module}</li>)}</ul>
          </div>}
          {current.degraded.length > 0 && <div>
            <strong>非关键路由</strong>
            <ul>{current.degraded.map((row) => <li key={row.module}>{row.module}</li>)}</ul>
          </div>}
        </details>
      )}
      <p className="router-startup-scope">来源：BFF 路由加载报告；仅代表接口加载，不代表服务、任务、运行时或 L4 验收。</p>
      <IndexerLifecycleSection payload={current?.indexer} />
    </section>
  );
}

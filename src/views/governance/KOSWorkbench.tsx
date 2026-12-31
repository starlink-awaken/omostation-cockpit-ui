import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, ClipboardList, Database, Loader2, Network, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { openCockpitNavigationTarget, type CockpitNavigationTarget } from '../../components/cockpitNavigation';
import { useCreateTask } from '../../api/hooks';

type JsonRecord = Record<string, unknown>;
type SearchMode = 'keyword' | 'hybrid';
type ReadAction = 'search' | 'context' | 'clusters' | 'verify';
type SearchObservation =
  | { state: 'idle' }
  | { state: 'pending' | 'empty' | 'results'; query: string; mode: SearchMode; zone: string }
  | { state: 'unavailable'; query: string; mode: SearchMode; zone: string; message: string };

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function searchResults(data: unknown, zone: string): JsonRecord[] {
  if (!isRecord(data) || 'error' in data || !Array.isArray(data.results) || !data.results.every(isRecord)) {
    throw new Error('KOS 返回了无法识别的检索响应；不能判定为无匹配');
  }
  if (zone && data.results.some((row) => row.zone !== zone)) {
    throw new Error('KOS 返回了不属于指定知识域的结果；未采纳响应');
  }
  return data.results;
}

type KOSState = {
  health: JsonRecord | null;
  stats: JsonRecord | null;
  healthError: string | null;
  statsError: string | null;
};

function errorMessage(data: JsonRecord, fallback: string) {
  const detail = data.detail ?? data.error ?? data.message;
  return typeof detail === 'string' ? detail : fallback;
}

function asResults(data: unknown): JsonRecord[] {
  if (Array.isArray(data)) return data.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'));
  if (!data || typeof data !== 'object') return [];
  const record = data as JsonRecord;
  for (const key of ['results', 'items', 'documents', 'data']) {
    if (Array.isArray(record[key])) return asResults(record[key]);
  }
  return [];
}

function displayValue(value: unknown, fallback = '未提供') {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

// KOS REST v1 returns snippet; older producers may return chunk/content/text.
function resultSummary(result: JsonRecord): string {
  for (const value of [result.snippet, result.chunk_text, result.content, result.text]) {
    if (typeof value !== 'string') continue;
    // Remove only the FTS emphasis markers. React renders the remaining text
    // literally; other markup from knowledge documents is never interpreted.
    const text = value.replace(/<\/?b>/gi, '').trim();
    if (text) return text;
  }
  return '无摘要';
}

async function readJson(response: Response) {
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const detail = isRecord(data) ? errorMessage(data, response.statusText) : response.statusText;
    throw new Error(`HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  if (data === undefined || data === null) throw new Error('KOS 返回了无效的 JSON 响应');
  return data;
}

function recordResponse(data: unknown): JsonRecord {
  if (!isRecord(data) || 'error' in data) throw new Error('KOS 返回了无效的对象响应');
  return data;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : '未知错误';
}

function fetchJson(url: string, init?: RequestInit) {
  if (typeof window.fetch !== 'function') return Promise.reject(new Error('当前环境未提供 fetch'));
  return Promise.resolve(window.fetch(url, init)).then(readJson);
}

interface KOSWorkbenchProps {
  onNavigate?: (tab: string) => void;
  onOpenTarget?: (target: CockpitNavigationTarget) => void;
  initialQuery?: string;
}

export default function KOSWorkbench({ onNavigate, onOpenTarget, initialQuery }: KOSWorkbenchProps) {
  const [state, setState] = useState<KOSState>({ health: null, stats: null, healthError: null, statsError: null });
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('keyword');
  const [zone, setZone] = useState('');
  const [searchObservation, setSearchObservation] = useState<SearchObservation>({ state: 'idle' });
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [results, setResults] = useState<JsonRecord[]>([]);
  const [context, setContext] = useState<JsonRecord | null>(null);
  const [clusters, setClusters] = useState<JsonRecord | null>(null);
  const [claim, setClaim] = useState('');
  const [verifyResult, setVerifyResult] = useState<JsonRecord | null>(null);
  const [writeSlug, setWriteSlug] = useState('');
  const [writeTitle, setWriteTitle] = useState('');
  const [writeContent, setWriteContent] = useState('');
  const [writeTags, setWriteTags] = useState('');
  const [writeNotice, setWriteNotice] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<ReadAction | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [readError, setReadError] = useState<{ action: ReadAction; message: string } | null>(null);
  const readRequest = useRef<{ action: ReadAction; controller: AbortController } | null>(null);
  const statusRequest = useRef<AbortController | null>(null);
  const [taskPending, setTaskPending] = useState(false);
  const [taskNotice, setTaskNotice] = useState<string | null>(null);

  // Never turn a pending, failed, or stale response into a new evidence task.
  const hasEvidence = !loading && !readError && searchObservation.state !== 'unavailable' &&
    (searchObservation.state === 'results' || Boolean(context || clusters || verifyResult));
  const createTaskMutation = useCreateTask();

  const createEvidenceTask = async () => {
    if (!hasEvidence || taskPending || readRequest.current) return;
    const subject = (verifyResult ? claim.trim() : '') || query.trim() || 'KOS 知识证据';
    setTaskPending(true);
    setTaskNotice(null);
    setError(null);
    try {
      const evidence = JSON.stringify({
        query: query.trim(), claim: verifyResult ? claim.trim() : null,
        search: searchObservation.state === 'results' ? { ...searchObservation, results } : null,
        context: context ? { scope: 'unscoped', data: context } : null,
        clusters: clusters ? { scope: 'unscoped', data: clusters } : null,
        verifyResult,
      }, null, 2).slice(0, 6000);
      const result = await createTaskMutation.mutateAsync({
        title: `KOS 证据治理：${subject}`,
        description: `基于 KOS 检索或声明校验结果，核对知识证据、关联对象和后续执行动作。\n\n原始摘要：\n${evidence}`,
        priority: verifyResult ? 'high' : 'medium',
        risk_level: 'L1',
        evidence_required: ['KOS 原始响应', '关联知识对象确认', '后续执行结果', 'task closeout'],
      } as unknown);
      const taskId = result?.id ? String(result.id) : '';
      if (!taskId) throw new Error('任务服务没有返回任务 ID');
      setTaskNotice(`KOS 证据已登记为任务：${taskId}`);
      openCockpitNavigationTarget({ tab: 'TaskCenter', taskQuery: taskId }, onNavigate, onOpenTarget);
    } catch (reason) {
      setError(`KOS 证据任务登记失败：${reason instanceof Error ? reason.message : '未知错误'}`);
    } finally {
      setTaskPending(false);
    }
  };

  const loadStatus = async () => {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    setStatusLoading(true);
    const [health, stats] = await Promise.allSettled([
      fetchJson('/api/kos/health', { signal: controller.signal }).then(recordResponse),
      fetchJson('/api/kos/stats', { signal: controller.signal }).then(recordResponse),
    ]);
    if (statusRequest.current !== controller || controller.signal.aborted) return;
    setState({
      health: health.status === 'fulfilled' ? health.value : null,
      stats: stats.status === 'fulfilled' ? stats.value : null,
      healthError: health.status === 'rejected' ? messageOf(health.reason) : null,
      statsError: stats.status === 'rejected' ? messageOf(stats.reason) : null,
    });
    statusRequest.current = null;
    setStatusLoading(false);
  };

  function clearEvidence() {
    readRequest.current?.controller.abort();
    readRequest.current = null;
    setLoading(null);
    setReadError(null);
    setSearchObservation({ state: 'idle' });
    setResults([]);
    setContext(null);
    setClusters(null);
    setVerifyResult(null);
    setTaskNotice(null);
  }

  function clearClaimEvidence() {
    if (readRequest.current?.action === 'verify') {
      readRequest.current.controller.abort();
      readRequest.current = null;
      setLoading(null);
    }
    setVerifyResult(null);
    setReadError((previous) => previous?.action === 'verify' ? null : previous);
    setTaskNotice(null);
  }

  function startRead(action: ReadAction) {
    const controller = new AbortController();
    readRequest.current = { action, controller };
    setLoading(action);
    setReadError((previous) => previous?.action === action ? null : previous);
    setTaskNotice(null);
    return controller;
  }

  function isCurrent(controller: AbortController) {
    return readRequest.current?.controller === controller && !controller.signal.aborted;
  }

  function finishRead(controller: AbortController) {
    if (!isCurrent(controller)) return;
    readRequest.current = null;
    setLoading(null);
  }

  // Schedule the initial observation after mounting; cleanup also fences a
  // pending StrictMode mount before it can start a request.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void loadStatus(); });
    return () => {
      cancelled = true;
      statusRequest.current?.abort();
      readRequest.current?.controller.abort();
    };
  }, []);

  useEffect(() => {
    const prefix = query.trim();
    if (!prefix) {
      // 清空上一次异步建议，避免旧查询继续显示。
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSuggestions([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchJson(`/api/kos/suggest?prefix=${encodeURIComponent(prefix)}&limit=6`, { signal: controller.signal })
        .then((data) => {
          if (!controller.signal.aborted) setSuggestions(asResults(data).map((item) => displayValue(item.text ?? item.title ?? item.value, '')).filter(Boolean));
        })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  const healthChecks = useMemo(() => {
    const checks = state.health?.checks;
    return isRecord(checks) ? Object.entries(checks) : [];
  }, [state.health]);
  // The proxy health contract distinguishes a ready, initialized empty index
  // from an unavailable index; a document-count warning alone is not a failure.
  const healthReady = state.health?.service === 'kos' && state.health?.api_version === 'v1' &&
    state.health?.ready === true && state.health?.status === 'healthy';
  const healthLabel = statusLoading ? '检查中' : state.healthError ? '不可用' :
    !state.health ? '未取得证据' : !healthReady ? '未就绪' :
      state.health.data_state === 'empty' ? '索引就绪 · 空库' :
      state.health.data_state === 'populated' ? '索引就绪 · 有文档' : '就绪状态不完整';

  const runQuery = async (action: 'search' | 'context' | 'clusters', requestedQuery = query) => {
    const normalizedQuery = requestedQuery.trim();
    if (!normalizedQuery || readRequest.current) return;
    const requestedZone = zone.trim();
    const scope = { query: normalizedQuery, mode: searchMode, zone: requestedZone };
    const controller = startRead(action);
    if (action === 'search') {
      setResults([]);
      setSearchObservation({ state: 'pending', ...scope });
    }
    if (action === 'context') setContext(null);
    if (action === 'clusters') setClusters(null);
    const params = new URLSearchParams({ q: normalizedQuery, limit: '8' });
    if (action === 'search') {
      params.set('mode', searchMode);
      if (requestedZone) params.set('zone', requestedZone);
    }
    try {
      const data = await fetchJson(`/api/kos/${action}?${params.toString()}`, { signal: controller.signal });
      if (!isCurrent(controller)) return;
      if (action === 'search') {
        const rows = searchResults(data, requestedZone);
        setResults(rows);
        setSearchObservation({ state: rows.length ? 'results' : 'empty', ...scope });
      }
      if (action === 'context') setContext(recordResponse(data));
      if (action === 'clusters') setClusters(recordResponse(data));
    } catch (reason) {
      if (!isCurrent(controller)) return;
      const message = messageOf(reason);
      if (action === 'search') setSearchObservation({ state: 'unavailable', ...scope, message });
      setReadError({ action, message: `${action} 失败：${message}` });
    } finally { finishRead(controller); }
  };

  useEffect(() => {
    const nextQuery = initialQuery?.trim();
    if (!nextQuery || nextQuery.length < 2) return;
    // 导航焦点是外部输入，写入本地查询状态后再触发检索。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    clearEvidence();
    setSuggestions([]);
    setQuery(nextQuery);
    void runQuery('search', nextQuery);
    // 导航带入的对象查询只在焦点改变时自动执行，用户手动改词后不重复抢焦点。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const verifyClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!claim.trim() || readRequest.current) return;
    const controller = startRead('verify');
    setVerifyResult(null);
    try {
      const data = await fetchJson('/api/kos/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claim: claim.trim(), query: query.trim() }),
        signal: controller.signal,
      });
      if (isCurrent(controller)) setVerifyResult(recordResponse(data));
    } catch (reason) {
      if (isCurrent(controller)) setReadError({ action: 'verify', message: `声明校验失败：${messageOf(reason)}` });
    } finally { finishRead(controller); }
  };

  const writeKnowledge = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!writeSlug.trim() || !writeTitle.trim() || !writeContent.trim()) return;
    setWriting(true);
    setWriteNotice(null);
    setError(null);
    try {
      const data = await fetchJson('/api/knowledge/put', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: writeSlug.trim(),
          title: writeTitle.trim(),
          content: writeContent.trim(),
          tags: writeTags.split(',').map((tag) => tag.trim()).filter(Boolean),
        }),
      }).then(recordResponse);
      setWriteNotice(`知识卡片已写入：${displayValue(data.knowledge_ref ?? data.source_ref, '已落盘')}`);
    } catch (reason) {
      setError(`知识写入失败：${reason instanceof Error ? reason.message : '未知错误'}`);
    } finally {
      setWriting(false);
    }
  };

  return (
    <section className="services-section" role="region" aria-label="KOS知识检索与校验">
      <div className="section-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>KOS 知识证据台</h2>
          <p className="text-muted" style={{ margin: '6px 0 0', fontSize: 13 }}>直接承接知识搜索、上下文、聚类和声明校验，底层不可用时保留真实诊断。</p>
        </div>
        <button type="button" className="antd-btn" onClick={() => void loadStatus()} disabled={statusLoading} aria-label="刷新KOS状态">
          {statusLoading ? <Loader2 size={14} className="spinner" /> : <Database size={14} />} 刷新状态
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div className="stat-card"><div className="text-muted">服务健康</div><strong>{healthLabel}</strong><small className="text-muted">{state.healthError || displayValue(state.health?.status, '等待探测')}</small></div>
        <div className="stat-card"><div className="text-muted">文档统计</div><strong>{state.statsError ? '不可用' : displayValue(state.stats?.document_count ?? state.stats?.documents ?? state.stats?.total, '未提供')}</strong><small className="text-muted">{state.statsError || '来自 KOS /api/v1/stats'}</small></div>
        <div className="stat-card"><div className="text-muted">健康检查项</div><strong>{healthChecks.length ? `${healthChecks.filter(([, value]) => isRecord(value) && value.status === 'pass').length}/${healthChecks.length} 通过` : '无证据'}</strong><small className="text-muted">不把连通性冒充数据完整性</small></div>
      </div>

      {healthChecks.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{healthChecks.map(([name, value]) => { const check = isRecord(value) ? value : {}; const pass = check.status === 'pass'; return <span className={`status-badge ${pass ? 'online' : 'degraded'}`} key={name}>{pass ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />} {name}: {displayValue(check.detail ?? check.status)}</span>; })}</div>}
      {(state.healthError || state.statsError) && <div className="error-banner" role="alert"><AlertTriangle size={16} /> {state.healthError || state.statsError}<button type="button" className="antd-btn" onClick={() => void loadStatus()} disabled={statusLoading}>重试状态探测</button></div>}
      {error && <div className="error-banner" role="alert"><AlertTriangle size={16} /> {error}</div>}
      {readError && <div className="error-banner" role="alert"><AlertTriangle size={16} /> {readError.message}；未取得新的证据，请修正参数或重新执行原操作。</div>}

      <div className="antd-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        <form onSubmit={(event) => { event.preventDefault(); void runQuery('search'); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Search size={17} style={{ alignSelf: 'center' }} />
          <input className="antd-input" list="kos-suggestions" aria-label="KOS搜索" value={query} onChange={(event) => { clearEvidence(); setSuggestions([]); setQuery(event.target.value); }} placeholder="搜索知识、决策或上下文" style={{ flex: 1, minWidth: 220 }} />
          <datalist id="kos-suggestions">{suggestions.map((suggestion) => <option value={suggestion} key={suggestion} />)}</datalist>
          <select className="antd-input" aria-label="KOS检索模式" value={searchMode} onChange={(event) => { clearEvidence(); setSearchMode(event.target.value === 'hybrid' ? 'hybrid' : 'keyword'); }}>
            <option value="keyword">关键词（不依赖向量）</option>
            <option value="hybrid">混合检索</option>
          </select>
          <input className="antd-input" aria-label="KOS知识域" value={zone} onChange={(event) => { clearEvidence(); setZone(event.target.value); }} placeholder="限定知识域（可选，仅检索）" />
          <button type="submit" className="antd-btn antd-btn-primary" disabled={Boolean(loading) || !query.trim()}>{loading === 'search' ? <Loader2 size={14} className="spinner" /> : <Search size={14} />} 检索</button>
          <button type="button" className="antd-btn" onClick={() => void runQuery('context')} disabled={Boolean(loading) || !query.trim()}><Sparkles size={14} /> 构建上下文</button>
          <button type="button" className="antd-btn" onClick={() => void runQuery('clusters')} disabled={Boolean(loading) || !query.trim()}><Network size={14} /> 看聚类</button>
        </form>
        {searchObservation.state !== 'idle' && (
          <div className="text-muted" role="status" aria-live="polite">
            {searchObservation.query} · {searchObservation.mode === 'keyword' ? '关键词' : '混合'} · {searchObservation.zone || '全部知识域'}：
            {searchObservation.state === 'pending' ? '检索中' :
              searchObservation.state === 'empty' ? '检索成功，未找到匹配项' :
              searchObservation.state === 'results' ? `找到 ${results.length} 项` : '检索不可用或参数无效，不能判定为无匹配'}
          </div>
        )}
        {searchObservation.state === 'results' && results.length > 0 && (
          <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
            {results.map((result, index) => (
              <article className="stat-card" key={`${displayValue(result.doc_id ?? result.id, 'result')}-${index}`}
                style={{ display: 'grid', gap: 8, alignItems: 'start', minWidth: 0, overflowWrap: 'anywhere' }}>
                <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 }}>
                  <strong>{displayValue(result.title ?? result.slug ?? result.name, '未命名知识')}</strong>
                  {typeof result.zone === 'string' && <small className="text-muted">· {result.zone}</small>}
                </header>
                <p className="text-muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{resultSummary(result)}</p>
                {typeof result.canonical_path === 'string' && result.canonical_path.trim() &&
                  <small className="text-muted">{result.canonical_path}</small>}
              </article>
            ))}
          </div>
        )}
        {context && <div><strong>上下文（未限定知识域）</strong><pre style={{ margin: 0, maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(context, null, 2)}</pre></div>}
        {clusters && <div><strong>聚类（未限定知识域）</strong><pre style={{ margin: 0, maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(clusters, null, 2)}</pre></div>}
        {searchObservation.state === 'idle' && !loading && !readError && !context && !clusters && <div className="text-muted">输入关键词后选择检索、构建上下文或查看聚类。</div>}
        {hasEvidence && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="antd-btn" onClick={() => void createEvidenceTask()} disabled={taskPending} aria-label="登记KOS证据任务">
              {taskPending ? <Loader2 size={14} className="spinner" /> : <ClipboardList size={14} />}
              {taskPending ? '登记中...' : '登记证据任务'}
            </button>
            {taskNotice && <span className="text-muted" role="status">{taskNotice}</span>}
          </div>
        )}
      </div>

      <form onSubmit={verifyClaim} className="antd-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><ShieldCheck size={17} /><strong>声明校验</strong><span className="text-muted">把结论送入 KOS 验证接口，结果保留原始响应。</span></div>
        <textarea className="antd-input" aria-label="待校验声明" value={claim} onChange={(event) => { clearClaimEvidence(); setClaim(event.target.value); }} placeholder="输入需要核验的声明" style={{ minHeight: 72, resize: 'vertical' }} />
        <button type="submit" className="antd-btn antd-btn-primary" disabled={Boolean(loading) || !claim.trim()} style={{ width: 'fit-content' }}>{loading === 'verify' ? <Loader2 size={14} className="spinner" /> : <ShieldCheck size={14} />} 校验声明</button>
        {verifyResult && <pre style={{ margin: 0, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(verifyResult, null, 2)}</pre>}
      </form>

      <form onSubmit={writeKnowledge} className="antd-card" style={{ padding: 16, display: 'grid', gap: 10 }} aria-label="知识注入">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><BookOpen size={17} /><strong>知识注入</strong><span className="text-muted">把经过整理的内容写入本地知识卡片。</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
          <input className="antd-input" aria-label="知识卡片标题" value={writeTitle} onChange={(event) => setWriteTitle(event.target.value)} placeholder="标题" />
          <input className="antd-input" aria-label="知识卡片标识" value={writeSlug} onChange={(event) => setWriteSlug(event.target.value)} placeholder="slug，例如 architecture-decision" />
          <input className="antd-input" aria-label="知识卡片标签" value={writeTags} onChange={(event) => setWriteTags(event.target.value)} placeholder="标签，用逗号分隔" />
        </div>
        <textarea className="antd-input" aria-label="知识卡片正文" value={writeContent} onChange={(event) => setWriteContent(event.target.value)} placeholder="输入可复用的知识、决策或操作说明" style={{ minHeight: 100, resize: 'vertical' }} />
        <button type="submit" className="antd-btn antd-btn-primary" disabled={writing || !writeSlug.trim() || !writeTitle.trim() || !writeContent.trim()} style={{ width: 'fit-content' }}>
          {writing ? <Loader2 size={14} className="spinner" /> : <BookOpen size={14} />} {writing ? '写入中...' : '写入知识卡片'}
        </button>
        {writeNotice && <span className="text-muted" role="status">{writeNotice}</span>}
      </form>
    </section>
  );
}

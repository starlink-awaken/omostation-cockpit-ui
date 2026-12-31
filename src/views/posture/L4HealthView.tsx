/**
 * L4HealthView — L4 域健康监控.
 *
 * 从 fullsite 移植的改进:
 *   - 域健康搜索筛选 (healthQuery + healthStatusFilter)
 *   - data_quality / degraded_reasons 降级显示
 *   - 趋势/信号/异常多维筛选展示
 *   - 定时刷新 + 最后更新时间
 *   - 域健康任务登记模式
 */

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  Shield,
  Signal,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useL4Health, useL4Trend, useL4Signals, summarizeL4Coverage, isL4DomainReady, type DomainHealth } from '../../api/hooks/governance';

// ── Component ──

export default function L4HealthView() {
  const health = useL4Health();
  const trend = useL4Trend();
  const signals = useL4Signals();
  const healthLoading = health.isLoading;
  const healthError = health.error;
  const healthData = healthError || health.data?.data_quality === 'unavailable' ? undefined : health.data;
  const trendData = trend.error || trend.data?.data_quality === 'unavailable' ? undefined : trend.data;
  const signalData = signals.error || signals.data?.data_quality === 'unavailable' ? undefined : signals.data;
  const coverage = summarizeL4Coverage(healthData);

  // 搜索筛选状态
  const [healthQuery, setHealthQuery] = useState('');
  const [healthStatusFilter, setHealthStatusFilter] = useState<'all' | 'healthy' | 'unhealthy'>('all');
  const [anomalyQuery, setAnomalyQuery] = useState('');
  const [patternQuery, setPatternQuery] = useState('');

  const isRefreshing = health.isFetching || trend.isFetching || signals.isFetching;

  // 三源独立错误处理: 一个失败不影响另外两个
  const healthUnavailable = healthError || health.data?.data_quality === 'unavailable';
  const degradedReasons = health.data?.degraded_reasons ?? [];

  // 域筛选
  const filteredDomains = useMemo(() => {
    if (!healthData?.domains) return [];
    return healthData.domains.filter((domain) => {
      // 状态筛选
      if (healthStatusFilter === 'healthy' && !isL4DomainReady(domain)) return false;
      if (healthStatusFilter === 'unhealthy' && isL4DomainReady(domain)) return false;
      // 搜索筛选
      if (healthQuery) {
        const query = healthQuery.toLowerCase();
        const name = domain.name.toLowerCase();
        const caps = domain.capabilities.join(' ').toLowerCase();
        if (!name.includes(query) && !caps.includes(query) && !domain.id.toLowerCase().includes(query)) return false;
      }
      return true;
    });
  }, [healthData, healthQuery, healthStatusFilter]);

  // 异常筛选
  const filteredAnomalies = useMemo(() => {
    if (!trendData?.anomalies) return [];
    if (!anomalyQuery) return trendData.anomalies;
    const query = anomalyQuery.toLowerCase();
    return trendData.anomalies.filter((a) =>
      a.domain.toLowerCase().includes(query) ||
      a.type.toLowerCase().includes(query) ||
      a.message.toLowerCase().includes(query)
    );
  }, [trendData, anomalyQuery]);

  // 信号模式筛选
  const filteredPatterns = useMemo(() => {
    if (!signalData?.patterns) return [];
    if (!patternQuery) return signalData.patterns;
    const query = patternQuery.toLowerCase();
    return signalData.patterns.filter((p) =>
      p.pattern.toLowerCase().includes(query) || p.message.toLowerCase().includes(query)
    );
  }, [signalData, patternQuery]);

  const getHealthIcon = (domain: DomainHealth) => {
    if (!coverage?.timestampCurrent) return <AlertTriangle size={16} className="text-muted" />;
    if (!domain.exists) return <XCircle size={16} className="text-muted" />;
    if (!domain.fresh) return <AlertTriangle size={16} className="text-warning" />;
    if (!domain.has_state || !domain.has_status || domain.issue_count > 0) return <AlertTriangle size={16} className="text-warning" />;
    return <CheckCircle size={16} className="text-success" />;
  };

  const getHealthStatus = (domain: DomainHealth) => {
    if (!coverage?.timestampCurrent) return '历史或时间异常快照';
    if (!domain.exists) return '不存在';
    if (!domain.fresh) return '过期';
    if (!domain.has_state || !domain.has_status) return '观测证据缺失';
    if (domain.issue_count > 0) return `${domain.issue_count} 问题`;
    return '观测就绪';
  };

  const getHealthColor = (domain: DomainHealth) => {
    if (!coverage?.timestampCurrent || !domain.exists) return 'var(--antd-text-muted)';
    if (!domain.fresh) return 'var(--antd-warning)';
    if (!domain.has_state || !domain.has_status || domain.issue_count > 0) return 'var(--antd-warning)';
    return 'var(--antd-success)';
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Shield size={20} aria-hidden="true" className="text-primary" />
          <h1 style={{ fontSize: '18px', margin: 0, fontWeight: 600 }}>L4 健康监控</h1>
          {healthData && Number.isFinite(Date.parse(healthData.timestamp)) && (
            <span style={{ fontSize: '12px', color: 'var(--antd-text-muted)' }}>
              更新于 {new Date(healthData.timestamp).toLocaleTimeString()}
            </span>
          )}
        </div>
        <button
          className="antd-btn"
          onClick={() => { void health.refetch(); void trend.refetch(); void signals.refetch(); }}
          disabled={isRefreshing}
          aria-label="刷新健康数据"
        >
          <RefreshCw size={14} className={isRefreshing ? 'spinning' : ''} />
          <span>刷新</span>
        </button>
      </div>

      {/* 降级警告 */}
      {degradedReasons.length > 0 && (
        <div role="alert" style={{
          padding: '12px 16px',
          border: '1px solid rgba(255, 184, 0, 0.35)',
          borderRadius: 'var(--antd-radius-md)',
          background: 'rgba(255, 184, 0, 0.06)',
          display: 'flex',
          gap: '8px',
          alignItems: 'flex-start',
        }}>
          <AlertTriangle size={16} style={{ color: 'var(--antd-warning)', flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontWeight: 500, color: 'var(--antd-warning)', marginBottom: '4px' }}>数据降级</div>
            <div style={{ fontSize: '13px', color: 'var(--antd-text-secondary)' }}>
              {degradedReasons.join('; ')}
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {healthLoading && !healthData && (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--antd-text-secondary)' }}>
          <RefreshCw size={24} className="spinning" style={{ marginBottom: '8px' }} />
          <div>加载中...</div>
        </div>
      )}

      {/* Error State */}
      {healthUnavailable && !healthLoading && (
        <div role="alert" style={{
          padding: '16px',
          border: '1px solid rgba(255, 71, 87, 0.35)',
          borderRadius: 'var(--antd-radius-md)',
          background: 'rgba(255, 71, 87, 0.08)',
          color: 'var(--antd-error)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <AlertTriangle size={16} />
            <strong>健康数据不可用</strong>
          </div>
          <div style={{ fontSize: '14px' }}>
            {healthError?.message || '健康数据暂时不可用，趋势和信号数据可能仍可使用。'}
          </div>
        </div>
      )}

      {/* Independently report absent or degraded observations; old cache is never current evidence. */}
      {[{ name: '趋势', query: trend }, { name: '信号', query: signals }].map(({ name, query }) =>
        query.error || query.data?.data_quality === 'unavailable' || query.data?.data_quality === 'degraded' ? (
          <div className="error-banner" role="alert" key={name}>
            <AlertTriangle size={16} /> {name}数据{query.data?.data_quality === 'degraded' && !query.error ? '降级' : '不可用'}：
            {query.error?.message || query.data?.degraded_reasons?.join('；') || '当前没有完整观测证据'}
            <button className="antd-btn" type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>重试{name}</button>
          </div>
        ) : null
      )}

      {/* Health Summary */}
      {healthData && coverage && (
        <div className="antd-card">
          <div className="section-header" style={{ marginBottom: '16px' }}>
            <h2 style={{ fontSize: '15px', margin: 0, fontWeight: 600 }}>健康概览</h2>
            <span className="text-muted" style={{ fontSize: '12px' }}>
              {coverage.complete ? '观测覆盖完整' : '观测覆盖不完整，不能推断全域就绪'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '16px' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--antd-primary)' }}>
                {coverage.observed}/{healthData.document_domains}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--antd-text-secondary)' }}>已观测/声明文档域</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: coverage.timestampCurrent ? 'var(--antd-success)' : 'var(--antd-text-muted)' }}>
                {coverage.timestampCurrent ? coverage.ready : 'N/A'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--antd-text-secondary)' }}>已观测就绪</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--antd-error)' }}>
                {coverage.timestampCurrent ? coverage.notReady : 'N/A'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--antd-text-secondary)' }}>已观测未就绪</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--antd-primary)' }}>
                {coverage.missing}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--antd-text-secondary)' }}>未观测文档域</div>
            </div>
          </div>
          <p className="text-muted" style={{ margin: '12px 0 0' }}>
            来源新鲜率（仅已观测域）：{coverage.observed && coverage.countConsistent ? healthData.health_rate : 'N/A'}；这是域观测，不是系统级 L4 认证。
            {!coverage.timestampCurrent && ' 本次来源时间未知、过期或异常，不作为当前就绪证据。'}
            {!coverage.countConsistent && ' 来源统计与观测行不一致，需核对生产者。'}
          </p>
        </div>
      )}

      {/* Domain List with Filters */}
      {healthData && (
        <div className="antd-card">
          <div className="section-header" style={{ marginBottom: '16px' }}>
            <h2 style={{ fontSize: '15px', margin: 0, fontWeight: 600 }}>域健康状态</h2>
            <span style={{ fontSize: '12px', color: 'var(--antd-text-muted)' }}>
              {filteredDomains.length}/{healthData?.domains.length || 0} 域
            </span>
          </div>

          {/* 筛选控件 */}
          <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
            <input
              type="search"
              placeholder="搜索域或能力..."
              value={healthQuery}
              onChange={(e) => setHealthQuery(e.target.value)}
              className="antd-input"
              style={{ flex: '1 1 200px', minWidth: 180 }}
              aria-label="搜索域"
            />
            <select
              value={healthStatusFilter}
              onChange={(e) => setHealthStatusFilter(e.target.value as typeof healthStatusFilter)}
              className="antd-input"
              aria-label="按状态筛选"
            >
              <option value="all">全部状态</option>
              <option value="healthy">观测就绪</option>
              <option value="unhealthy">未就绪</option>
            </select>
            {(healthQuery || healthStatusFilter !== 'all') && (
              <button
                className="antd-btn"
                onClick={() => { setHealthQuery(''); setHealthStatusFilter('all'); }}
              >
                清除筛选
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {filteredDomains.length === 0 && <p className="text-muted" role="status">{healthData.domains.length ? '当前筛选无匹配；可以清除筛选。' : '本次未观测到文档域。'}</p>}
            {filteredDomains.map((domain) => (
              <div
                key={domain.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px',
                  background: 'rgba(0, 242, 254, 0.03)',
                  border: '1px solid rgba(0, 242, 254, 0.08)',
                  borderRadius: '4px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {getHealthIcon(domain)}
                  <div>
                    <div style={{ fontWeight: 500 }}>{domain.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--antd-text-muted)' }}>
                      {domain.capabilities.join(', ')}
                    </div>
                  </div>
                </div>
                <div style={{
                  fontSize: '12px',
                  fontWeight: 500,
                  color: getHealthColor(domain),
                }}>
                  {getHealthStatus(domain)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Signal Patterns with Filter */}
      {signalData && (
        <div className="antd-card">
          <div className="section-header" style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Signal size={16} aria-hidden="true" className="text-warning" />
              <h2 style={{ fontSize: '15px', margin: 0, fontWeight: 600 }}>信号模式</h2>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--antd-text-muted)' }}>
              已观测信号: {signalData.total_signals}
            </span>
          </div>

          <input
            type="search"
            placeholder="搜索信号模式..."
            value={patternQuery}
            onChange={(e) => setPatternQuery(e.target.value)}
            className="antd-input"
            style={{ width: '100%', marginBottom: '12px' }}
            aria-label="搜索信号模式"
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {filteredPatterns.length === 0 && <p className="text-muted" role="status">{signalData.patterns.length ? '当前筛选无匹配。' : '本次观测未记录信号模式；不代表全域无风险。'}</p>}
            {filteredPatterns.map((pattern, index) => (
              <div
                key={index}
                style={{
                  padding: '12px',
                  background: (pattern.level === 'error' || pattern.level === '🔴')
                    ? 'rgba(255, 71, 87, 0.08)'
                    : (pattern.level === 'warning' || pattern.level === '⚠️')
                    ? 'rgba(255, 184, 0, 0.08)'
                    : 'rgba(0, 242, 254, 0.03)',
                  border: `1px solid ${(pattern.level === 'error' || pattern.level === '🔴')
                    ? 'rgba(255, 71, 87, 0.35)'
                    : (pattern.level === 'warning' || pattern.level === '⚠️')
                    ? 'rgba(255, 184, 0, 0.35)'
                    : 'rgba(0, 242, 254, 0.08)'}`,
                  borderRadius: '4px',
                  fontSize: '13px',
                }}
              >
                <div style={{ fontWeight: 500, marginBottom: '4px' }}>{pattern.pattern}</div>
                <div style={{ color: 'var(--antd-text-secondary)' }}>{pattern.message}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Risks */}
      {signalData && signalData.risks.length > 0 && (
        <div className="antd-card">
          <div className="section-header" style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} aria-hidden="true" className="text-error" />
              <h2 style={{ fontSize: '15px', margin: 0, fontWeight: 600 }}>风险项</h2>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {signalData.risks.map((risk, index) => (
              <div
                key={index}
                style={{
                  padding: '12px',
                  background: risk.severity === 'high'
                    ? 'rgba(255, 71, 87, 0.08)'
                    : 'rgba(255, 184, 0, 0.08)',
                  border: `1px solid ${risk.severity === 'high'
                    ? 'rgba(255, 71, 87, 0.35)'
                    : 'rgba(255, 184, 0, 0.35)'}`,
                  borderRadius: '4px',
                  fontSize: '13px',
                }}
              >
                <div style={{ fontWeight: 500, marginBottom: '4px' }}>{risk.risk}</div>
                <div style={{ color: 'var(--antd-text-secondary)' }}>{risk.message}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trend Data with Anomaly Filter */}
      {trendData && (
        <div className="antd-card">
          <div className="section-header" style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <TrendingUp size={16} aria-hidden="true" className="text-info" />
              <h2 style={{ fontSize: '15px', margin: 0, fontWeight: 600 }}>趋势分析</h2>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--antd-text-muted)' }}>
              记录数: {trendData.total_records}
            </span>
          </div>

          {/* 异常筛选 */}
          {trendData.anomalies.length > 0 && (
            <>
              <input
                type="search"
                placeholder="搜索异常..."
                value={anomalyQuery}
                onChange={(e) => setAnomalyQuery(e.target.value)}
                className="antd-input"
                style={{ width: '100%', marginBottom: '12px' }}
                aria-label="搜索异常"
              />
              <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredAnomalies.length === 0 && <p className="text-muted" role="status">当前筛选无匹配异常。</p>}
                {filteredAnomalies.map((anomaly, index) => (
                  <div key={index} style={{
                    padding: '10px',
                    background: 'rgba(255, 71, 87, 0.06)',
                    border: '1px solid rgba(255, 71, 87, 0.2)',
                    borderRadius: '4px',
                    fontSize: '12px',
                  }}>
                    <strong>{anomaly.domain}</strong> · {anomaly.type} · {anomaly.message}
                  </div>
                ))}
              </div>
            </>
          )}

          {Object.keys(trendData.trends).length === 0 && <p className="text-muted" role="status">没有足够的历史观测生成趋势。</p>}
          {Object.keys(trendData.trends).length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              {Object.entries(trendData.trends).map(([domain, trend]) => (
                <div
                  key={domain}
                  style={{
                    padding: '12px',
                    background: 'rgba(0, 242, 254, 0.03)',
                    border: '1px solid rgba(0, 242, 254, 0.08)',
                    borderRadius: '4px',
                  }}
                >
                  <div style={{ fontWeight: 500, marginBottom: '8px' }}>{domain}</div>
                  <div style={{ fontSize: '12px', color: 'var(--antd-text-secondary)' }}>
                    <div>新鲜率: {trend.health_rate.toFixed(1)}%</div>
                    <div>平均问题: {trend.avg_issues.toFixed(1)}</div>
                    <div>平均信号: {trend.avg_signals.toFixed(1)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

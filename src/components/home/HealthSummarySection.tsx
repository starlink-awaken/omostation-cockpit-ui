import { AlertTriangle } from 'lucide-react';
import type { HealthSummary } from '../../types/cockpit';
import { projectHealthSummary } from '../../domain/healthSummaryEvidence';

interface HealthSummaryProps {
  summary: HealthSummary | null;
  dataQuality: string;
}

export default function HealthSummarySection({ summary, dataQuality }: HealthSummaryProps) {
  const loading = dataQuality === 'loading';
  const evidence = projectHealthSummary(loading || dataQuality === 'unavailable' ? null : summary);
  const quality = loading ? 'loading' : evidence.quality;
  const metricLabel = evidence.scoreSource === 'runtime_service_ratio' ? '运行服务活跃比例'
    : evidence.scoreSource === 'l4_document_freshness' ? 'L4 文档域新鲜度（非 L4 认证）' : '健康数据不可用';
  const legacy = !loading && summary && !summary.observations;
  return (
    <section className="health-summary-section">
      <h2 className="section-title">系统健康总览</h2>
      {quality !== 'complete' && (
        <div role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, padding: '10px 12px', border: '1px solid rgba(250, 173, 20, 0.35)', borderRadius: 'var(--antd-radius-md)', background: 'rgba(250, 173, 20, 0.08)', color: 'var(--antd-warning)', fontSize: 12 }}>
          <AlertTriangle size={14} style={{ flex: '0 0 auto', marginTop: 1 }} />
          <span>{loading ? '正在读取真实健康数据。' : legacy ? '旧版摘要缺少分项证据，暂不展示未核实的数字。' : `健康数据为${quality === 'partial' ? '部分' : '不可用'}读数。`}</span>
        </div>
      )}
      <div className="stats-grid">
        <div className="stat-card" role="group" aria-label="健康分数">
          <div className="stat-icon-wrapper pulse-success">
            <span className="stat-icon">❤️</span>
          </div>
          <div className="stat-info">
            <h3>健康分数</h3>
            <p className="stat-value">{evidence.score ?? 'N/A'}</p>
            <div className="stat-trend">
              <span className="text-muted">{metricLabel}</span>
              {evidence.score !== null && <span className="text-muted">趋势未测量</span>}
            </div>
          </div>
        </div>

        <div className="stat-card" role="group" aria-label="活跃服务">
          <div className="stat-icon-wrapper pulse-accent">
            <span className="stat-icon">🖥️</span>
          </div>
          <div className="stat-info">
            <h3>活跃服务</h3>
            <p className="stat-value">{evidence.services ? `${evidence.services.active}/${evidence.services.total}` : 'N/A'}</p>
            <div className="stat-trend">
              <span className="text-muted">
                {evidence.services ? '运行服务探针（非服务健康认证）' : '服务数据不可用'}
              </span>
            </div>
          </div>
        </div>

        <div className="stat-card" role="group" aria-label="活跃任务">
          <div className="stat-icon-wrapper pulse-warning">
            <span className="stat-icon">📋</span>
          </div>
          <div className="stat-info">
            <h3>活跃任务</h3>
            <p className="stat-value">{evidence.tasks ?? 'N/A'}</p>
            <div className="stat-trend">
              <span className="text-muted">{evidence.tasks === null ? '任务队列不可用' : 'OMO active 队列'}</span>
            </div>
          </div>
        </div>

        <div className="stat-card" role="group" aria-label="今日请求">
          <div className="stat-icon-wrapper pulse-info">
            <span className="stat-icon">📊</span>
          </div>
          <div className="stat-info">
            <h3>今日请求</h3>
            <p className="stat-value">{evidence.requests === null ? 'N/A' : evidence.requests.toLocaleString()}</p>
            <div className="stat-trend">
              <span className="text-muted">{evidence.requests === null ? '请求数据不可用' : '真实请求计数'}</span>
              {evidence.requests !== null && <span className="text-muted">趋势未测量</span>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

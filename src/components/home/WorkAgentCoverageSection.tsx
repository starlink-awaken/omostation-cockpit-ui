import { useEffect, useState } from 'react';
import type { HealthSummary } from '../../types/cockpit';
import { projectWorkAgentCoverage } from '../../domain/workAgentCoverageEvidence';

type Props = { summary: HealthSummary | null; loading: boolean; unavailable: boolean };
const localTime = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'shortOffset' });

export default function WorkAgentCoverageSection({ summary, loading, unavailable }: Props) {
  const [, setTick] = useState(0);
  const payload = loading || unavailable ? null : summary?.external_observations?.work_agent_coverage;
  const evidence = projectWorkAgentCoverage(payload);
  const current = evidence.state === 'observed' || evidence.state === 'partial';
  const deadline = current ? evidence.expiresAt : null;
  useEffect(() => {
    if (deadline === null) return;
    const timer = window.setTimeout(() => setTick(value => value + 1), Math.max(1, deadline - Date.now() + 1));
    return () => window.clearTimeout(timer);
  }, [deadline]);
  const label = loading ? '正在读取' : unavailable ? '不可用'
    : evidence.state === 'observed' ? '已观测'
    : evidence.state === 'partial' ? '部分观测（声明清单不可用）'
    : evidence.state === 'stale' ? '证据已过期'
    : evidence.state === 'invalid' ? '证据无效' : '未接入或未测量';
  const metrics = [
    ['声明资产', evidence.declared], ['选定快照资产', evidence.selected],
    ['成功 SSH 观测', evidence.successful], ['声明未覆盖', evidence.missing],
    ['快照未声明', evidence.unexpected],
  ] as const;
  return (
    <section className="health-summary-section" aria-label="Work-Agent 被动观测">
      <h2 className="section-title">Work-Agent 被动观测</h2>
      <div className="stat-card" role="group" aria-label="跨项目只读证据">
        <div className="stat-info" style={{ width: '100%' }}>
          <div role="status" className="text-muted">{label} · 只读</div>
          {current && <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(124px, 1fr))', gap: 12, margin: '10px 0' }}>
            {metrics.map(([name, value]) => <div key={name}><dt className="text-muted">{name}</dt><dd style={{ margin: 0, fontWeight: 600, fontSize: 18 }}>{value ?? '未测量'}</dd></div>)}
          </dl>}
          {current && evidence.observedAt !== null && evidence.expiresAt !== null && <p className="text-muted" style={{ fontSize: 12, margin: '6px 0' }}>原始观测 {localTime.format(evidence.observedAt)} · 到期 {localTime.format(evidence.expiresAt)}</p>}
          <p className="text-muted" style={{ fontSize: 12, margin: '6px 0 0' }}>声明资产是覆盖率分母，不是探测义务；SSH 观测不证明业务健康，不授予派发权限。</p>
        </div>
      </div>
    </section>
  );
}

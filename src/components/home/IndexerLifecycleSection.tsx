import { useEffect, useState } from 'react';
import { projectIndexerLifecycle } from '../../domain/indexerLifecycleEvidence';

const LOCAL = { NOT_STARTED: '本地任务未启动', RUNNING: '本地任务运行中', STOPPED: '本地任务已停止',
  ENDED: '本地任务已结束', FAILED: '本地任务异常退出', UNAVAILABLE: '本地任务状态未知' };
const REGISTRATION = { UNMEASURED: '未取得注册回执', PENDING: '等待注册回执', ACKNOWLEDGED: '双模式响应已确认',
  PARTIAL: '部分模式响应已确认', UNCONFIRMED: '本轮注册未核实', STALE: '注册回执已过期',
  INVALID: '后台证据无效', UNAVAILABLE: '后台观测不可用' };

function formatObservationTime(epoch: number): string {
  const date = new Date(epoch);
  const local = date.toLocaleString('zh-CN', { hour12: false });
  const zone = new Intl.DateTimeFormat('zh-CN', { timeZoneName: 'shortOffset' })
    .formatToParts(date).find(part => part.type === 'timeZoneName')?.value ?? '';
  return `${local} ${zone}`.trim();
}

export default function IndexerLifecycleSection({ payload }: { payload: unknown }) {
  const [, tick] = useState(0);
  const evidence = projectIndexerLifecycle(payload);
  const expiresAt = evidence.expiresAt;
  const timed = ['ACKNOWLEDGED', 'PARTIAL', 'UNCONFIRMED'].includes(evidence.registration);
  useEffect(() => {
    if (!timed || expiresAt === null) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.max(0, Math.ceil(expiresAt - Date.now())));
    return () => clearTimeout(timer);
  }, [expiresAt, timed]);
  return <section className="indexer-lifecycle-section" aria-label="知识索引生命周期观测">
    <h4>知识索引生命周期 · 只读</h4>
    <div role="status">
      <span>{LOCAL[evidence.local]}</span><span> · {REGISTRATION[evidence.registration]}</span>
      {evidence.refreshing && <span> · 刷新进行中</span>}
      {evidence.acknowledged !== null && <div>响应确认：<strong>{evidence.acknowledged} / {evidence.expected}</strong></div>}
    </div>
    {evidence.observedAt !== null && evidence.expiresAt !== null && (
      <p className="router-startup-scope">原始回执 {formatObservationTime(evidence.observedAt)} · 到期 {formatObservationTime(evidence.expiresAt)}</p>
    )}
    <p className="router-startup-scope">本地任务状态和注册响应不证明远端服务健康，也不授予执行权限。</p>
  </section>;
}

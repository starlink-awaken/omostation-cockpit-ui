import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import HealthSummarySection from './HealthSummarySection';
import type { HealthSummary } from '../../types/cockpit';

const observed = (source: string, value: unknown) => ({ state: 'observed', source, value });
const unavailable = (source: string) => ({ state: 'unavailable', source, value: null });
const base = { health_score: 100, active_services: 0, total_services: 0, active_tasks: 0,
  active_tasks_source: 'omo', today_requests: 0, health_score_change: 0, today_requests_change: 0,
  data_quality: 'partial' } as HealthSummary;
const payload = (observations: Record<string, unknown>) => ({ ...base, observations });
const card = (title: string) => within(screen.getByRole('group', { name: title }));

afterEach(cleanup);
describe('health summary observation contract', () => {
  it('separates observed zero from unavailable legacy sentinel values', () => {
    render(<HealthSummarySection summary={payload({
      health_score: unavailable('l4_document_freshness'), active_services: unavailable('runtime_service_probe'),
      active_tasks: observed('omo_active_queue', 0), today_requests: unavailable('l4_request_count'),
    })} dataQuality="partial" />);
    expect(card('活跃任务').getByText('0')).toBeVisible();
    expect(card('健康分数').getByText('N/A')).toBeVisible();
    expect(card('活跃服务').getByText('N/A')).toBeVisible();
    expect(card('今日请求').getByText('N/A')).toBeVisible();
    expect(screen.queryByText('全部在线')).not.toBeInTheDocument();
    expect(screen.queryByText('100')).not.toBeInTheDocument();
  });
  it('labels runtime ratio and does not manufacture trends', () => {
    render(<HealthSummarySection summary={payload({
      health_score: observed('runtime_service_ratio', 50),
      active_services: observed('runtime_service_probe', { active: 1, total: 2 }),
      active_tasks: unavailable('omo_active_queue'), today_requests: observed('l4_request_count', 0),
      health_score_change: unavailable('unmeasured'), today_requests_change: unavailable('unmeasured'),
    })} dataQuality="partial" />);
    expect(card('健康分数').getByText('50')).toBeVisible();
    expect(card('健康分数').getByText('运行服务活跃比例')).toBeVisible();
    expect(card('活跃服务').getByText('1/2')).toBeVisible();
    expect(card('今日请求').getByText('0')).toBeVisible();
    expect(screen.getAllByText('趋势未测量')).toHaveLength(2);
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });
  it('fails closed on malformed report and old schema', () => {
    const view = render(<HealthSummarySection summary={payload({
      health_score: observed('runtime_service_ratio', 150),
      active_services: observed('runtime_service_probe', { active: 4, total: 2 }),
      active_tasks: observed('omo_active_queue', -1), today_requests: observed('wrong-source', 99),
    })} dataQuality="complete" />);
    expect(screen.getAllByText('N/A')).toHaveLength(4);
    view.rerender(<HealthSummarySection summary={base} dataQuality="complete" />);
    expect(screen.getAllByText('N/A')).toHaveLength(4);
    expect(screen.getByText(/旧版摘要缺少分项证据/)).toBeVisible();
  });
  it('rejects a runtime ratio without a matching service denominator', () => {
    render(<HealthSummarySection summary={payload({
      health_score: observed('runtime_service_ratio', 90),
      active_services: observed('runtime_service_probe', { active: 1, total: 2 }),
    })} dataQuality="partial" />);
    expect(card('健康分数').getByText('N/A')).toBeVisible();
    expect(card('活跃服务').getByText('1/2')).toBeVisible();
  });
  it('accepts Python half-even rounding for the actual runtime producer', () => {
    render(<HealthSummarySection summary={payload({
      health_score: observed('runtime_service_ratio', 12),
      active_services: observed('runtime_service_probe', { active: 1, total: 8 }),
    })} dataQuality="partial" />);
    expect(card('健康分数').getByText('12')).toBeVisible();
  });
  it('hides stale observations on reload and after transport failure', () => {
    const data = payload({ active_tasks: observed('omo_active_queue', 7) });
    const view = render(<HealthSummarySection summary={data} dataQuality="partial" />);
    expect(card('活跃任务').getByText('7')).toBeVisible();
    view.rerender(<HealthSummarySection summary={data} dataQuality="loading" />);
    expect(screen.queryByText('7')).not.toBeInTheDocument();
    view.rerender(<HealthSummarySection summary={data} dataQuality="unavailable" />);
    expect(screen.queryByText('7')).not.toBeInTheDocument();
  });
});

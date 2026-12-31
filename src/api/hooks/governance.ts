/**
 * React Query hooks for cockpit-ui — governance domain.
 *
 * Part of the hooks split from src/api/hooks.ts.
 * Covers: debt, L4 health, L4 extended, proposals, wave2, cards, OMOs.
 */

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../client';
import { API_ENDPOINTS } from '../endpoints';

// ── Debt ──

export interface DebtData {
  total_debt: number;
  categories: Array<{
    name: string;
    amount: number;
    percentage: number;
  }>;
  trends: Array<{
    date: string;
    amount: number;
  }>;
}

export function useDebt() {
  return useQuery({
    queryKey: ['debt'],
    queryFn: () => apiFetch<DebtData>(API_ENDPOINTS.debt.getDebt),
    staleTime: 60000,
  });
}

// ── L4 Health ──

export type L4DataQuality = 'live' | 'available' | 'degraded' | 'unavailable';

export interface L4SourceMetadata {
  data_quality: L4DataQuality;
  source?: string;
  degraded_reasons?: string[];
}

export interface DomainHealth {
  id: string;
  name: string;
  exists: boolean;
  fresh: boolean;
  issue_count: number;
  issues: Array<{ level: string; message: string }>;
  has_state: boolean;
  has_status: boolean;
  signal_count: number;
  capabilities: string[];
}

export interface L4HealthData extends L4SourceMetadata {
  timestamp: string;
  total_domains: number;
  document_domains: number;
  healthy_count: number;
  unhealthy_count: number;
  health_rate: string;
  domains: DomainHealth[];
}

export interface L4TrendData extends L4SourceMetadata {
  total_records: number;
  date_range?: { start: string | null; end: string | null };
  trends: Record<string, {
    health_rate: number;
    avg_issues: number;
    max_issues: number;
    avg_signals: number;
    max_signals: number;
    min_signals: number;
    record_count: number;
  }>;
  anomalies: Array<{ domain: string; type: string; severity: string; message: string }>;
}

export interface L4SignalData extends L4SourceMetadata {
  total_signals: number;
  by_domain: Record<string, number>;
  by_type: Record<string, number>;
  patterns: Array<{ pattern: string; level: string; message: string }>;
  risks: Array<{ risk: string; severity: string; message: string }>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isDomain(value: unknown): value is DomainHealth {
  if (!isRecord(value)) return false;
  return isString(value.id) && Boolean(value.id) && isString(value.name) &&
    typeof value.exists === 'boolean' && typeof value.fresh === 'boolean' &&
    typeof value.has_state === 'boolean' && typeof value.has_status === 'boolean' &&
    isCount(value.issue_count) && isCount(value.signal_count) &&
    Array.isArray(value.issues) && value.issues.every((i) => isRecord(i) && isString(i.level) && isString(i.message)) &&
    Array.isArray(value.capabilities) && value.capabilities.every(isString);
}

function isHealth(value: Record<string, unknown>): value is Record<string, unknown> & L4HealthData {
  return isString(value.timestamp) && isCount(value.total_domains) && isCount(value.document_domains) &&
    value.document_domains <= value.total_domains && isCount(value.healthy_count) && isCount(value.unhealthy_count) &&
    isString(value.health_rate) && Array.isArray(value.domains) && value.domains.every(isDomain) &&
    new Set(value.domains.map((row) => row.id)).size === value.domains.length &&
    value.domains.length <= value.document_domains;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTrend(value: Record<string, unknown>): value is Record<string, unknown> & L4TrendData {
  return isCount(value.total_records) && isRecord(value.trends) && Object.values(value.trends).every((row) =>
    isRecord(row) && finite(row.health_rate) && row.health_rate <= 100 &&
    finite(row.avg_issues) && finite(row.avg_signals) && isCount(row.max_issues) &&
    isCount(row.max_signals) && isCount(row.min_signals) && isCount(row.record_count)) &&
    Array.isArray(value.anomalies) && value.anomalies.every((row) =>
      isRecord(row) && isString(row.domain) && isString(row.type) && isString(row.severity) && isString(row.message));
}

function isSignal(value: Record<string, unknown>): value is Record<string, unknown> & L4SignalData {
  return isCount(value.total_signals) && isRecord(value.by_domain) && Object.values(value.by_domain).every(isCount) &&
    isRecord(value.by_type) && Object.values(value.by_type).every(isCount) &&
    Array.isArray(value.patterns) && value.patterns.every((row) =>
      isRecord(row) && isString(row.pattern) && isString(row.level) && isString(row.message)) &&
    Array.isArray(value.risks) && value.risks.every((row) =>
      isRecord(row) && isString(row.risk) && isString(row.severity) && isString(row.message));
}

async function readL4<T extends L4SourceMetadata>(
  url: string, validate: (value: Record<string, unknown>) => value is Record<string, unknown> & T,
  signal?: AbortSignal,
): Promise<T> {
  const response = await apiFetch<unknown>(url, { signal });
  if (!response.ok) throw new Error(response.error || 'L4 数据请求失败');
  const value = response.data;
  if (!isRecord(value) ||
      typeof value.data_quality !== 'string' || !['live', 'available', 'degraded', 'unavailable'].includes(value.data_quality) ||
      (value.degraded_reasons !== undefined && (!Array.isArray(value.degraded_reasons) || !value.degraded_reasons.every(isString))) ||
      !validate(value)) {
    throw new Error('L4 数据契约不完整；未采纳为当前观测');
  }
  return value;
}

/** Operator readiness is an observation, not an L4 certification. */
export function isL4DomainReady(domain: DomainHealth): boolean {
  return domain.exists && domain.fresh && domain.issue_count === 0 && domain.has_state && domain.has_status;
}

export function summarizeL4Coverage(data: L4HealthData | null | undefined) {
  if (!data || data.data_quality === 'unavailable') return null;
  const observed = data.domains.length;
  const ready = data.domains.filter(isL4DomainReady).length;
  const missing = data.document_domains - observed;
  const sourceAgeMs = Date.now() - Date.parse(data.timestamp);
  const timestampCurrent = Number.isFinite(sourceAgeMs) && sourceAgeMs >= -60000 && sourceAgeMs <= 300000;
  const countConsistent = data.healthy_count === data.domains.filter((row) => row.fresh).length &&
    data.healthy_count + data.unhealthy_count === observed;
  const complete = (data.data_quality === 'available' || data.data_quality === 'live') &&
    data.document_domains > 0 && missing === 0 && timestampCurrent && countConsistent;
  return { observed, ready, missing, notReady: observed - ready, complete, timestampCurrent, countConsistent };
}

/** Both workbenches share this exact decoded response and one cache key. */
export function useL4Health() {
  return useQuery({
    queryKey: ['l4-health', 'observed-v1'],
    queryFn: ({ signal }) => readL4(API_ENDPOINTS.l4Health.getHealth, isHealth, signal),
    staleTime: 30000,
    refetchInterval: 30000,
    retry: 1,
  });
}

// ── Proposals ──

export interface ProposalData {
  id: string;
  title: string;
  description: string;
  status: string;
  created_at: string;
  updated_at: string;
  author?: string;
  votes?: {
    up: number;
    down: number;
  };
}

export function useProposals() {
  return useQuery({
    queryKey: ['proposals'],
    queryFn: () => apiFetch<ProposalData[]>(API_ENDPOINTS.proposals.listProposals),
    staleTime: 60000,
  });
}

// ── L4 Extended ──

export function useL4Trend() {
  return useQuery({
    queryKey: ['l4-trend', 'observed-v1'],
    queryFn: ({ signal }) => readL4(API_ENDPOINTS.l4Extended.getTrend, isTrend, signal),
    staleTime: 60000,
    refetchInterval: 60000,
    retry: 1,
  });
}

export function useL4Signals() {
  return useQuery({
    queryKey: ['l4-signals', 'observed-v1'],
    queryFn: ({ signal }) => readL4(API_ENDPOINTS.l4Extended.getSignals, isSignal, signal),
    staleTime: 60000,
    refetchInterval: 60000,
    retry: 1,
  });
}

// ── Wave2 ──

export interface Wave2Dashboard {
  schema?: string;
  status?: string;
  cards?: {
    pitch_count?: number;
    mean_success?: number;
    trend?: string;
    critical?: number;
    elevated?: number;
    proposal_count?: number;
    p0_proposals?: number;
  };
  heatmap?: {
    statuses?: string[];
    buckets?: string[];
    matrix?: Record<string, Record<string, number>>;
    totals?: { pitches?: number; critical?: number; elevated?: number; ok?: number };
  };
  heatmap_markdown?: string;
  proposals?: Array<{
    id?: string;
    kind?: string;
    priority?: string;
    title?: string;
    rationale?: string;
    suggested_omo_action?: string;
    task_query?: string;
    handoff?: { tab?: string; taskQuery?: string; proposal_id?: string };
    suggested_task?: { title?: string; priority?: string };
  }>;
  forecast?: { trend?: string; n?: number; mean?: number; forecast?: Array<{ predicted?: number; horizon?: number }> };
  auto_mutate_rules?: boolean;
  error?: string;
  data_dir?: string;
  source?: string;
}

export function useWave2Dashboard() {
  return useQuery({
    queryKey: ['wave2-dashboard'],
    queryFn: async () => {
      const res = await apiFetch<Wave2Dashboard>(API_ENDPOINTS.wave2.getDashboard);
      if (!res.ok || !res.data) {
        throw new Error(res.error || 'Failed to load Wave2 dashboard');
      }
      return res.data;
    },
    staleTime: 60000,
  });
}

// ── Cards ──

export function useCards() {
  return useQuery({
    queryKey: ['cards'],
    queryFn: () => apiFetch<Array<{ id: string; title: string; status: string }>>(API_ENDPOINTS.cards.listCards),
    staleTime: 30000,
  });
}

// ── OMOs ──

export function useOmoStatus() {
  return useQuery({
    queryKey: ['omo-status'],
    queryFn: () => apiFetch<Record<string, unknown>>(API_ENDPOINTS.omos.getStatus),
    staleTime: 15000,
    refetchInterval: 15000,
  });
}

export function useOmoViolations() {
  return useQuery({
    queryKey: ['omo-violations'],
    queryFn: () => apiFetch<Array<{ id: string; rule: string; severity: string }>>(API_ENDPOINTS.omos.getViolations),
    staleTime: 15000,
    refetchInterval: 15000,
  });
}

import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TaskCenterPage from '../TaskCenterPage';

const createTestClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0, gcTime: 0, refetchInterval: false, refetchOnWindowFocus: false },
    },
  });

const renderWithProviders = (ui: React.ReactElement) => {
  const client = createTestClient();
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

const task = {
  id: 'synthetic-task',
  title: '合成任务',
  status: 'pending',
  progress: 0,
  created_at: '2026-12-31T00:00:00Z',
  updated_at: '2026-12-31T00:00:00Z',
  priority: 'medium',
  scene_binding: { scene_id: 'a', journey_id: 'b', outcome_metric: 'c' },
};

const success = (data: unknown) => ({
  ok: true,
  json: async () => data,
} as Response);

describe('TaskCenterPage', () => {
  beforeEach(() => {
    vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => undefined));
  });

  it('renders header with title', () => {
    renderWithProviders(<TaskCenterPage />);
    expect(screen.getByText('任务中心')).toBeInTheDocument();
  });

  it('renders loading state while tasks load', () => {
    renderWithProviders(<TaskCenterPage />);
    expect(screen.getByText('加载中...')).toBeInTheDocument();
  });

  it('renders error state when API fails', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('任务加载失败'));
    renderWithProviders(<TaskCenterPage />);
    await waitFor(
      () => {
        expect(screen.getByText(/任务加载失败/)).toBeInTheDocument();
        expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
      },
      { timeout: 10000 }
    );
  });

  it('renders task items when data loads', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        items: [
          {
            id: 'task-1',
            title: '实现登录功能',
            description: '添加用户认证',
            status: 'in_progress',
            progress: 50,
            created_at: '2026-08-01',
            updated_at: '2026-08-02',
            priority: 'high',
            tags: ['frontend'],
          },
          {
            id: 'task-2',
            title: '优化数据库查询',
            description: '',
            status: 'pending',
            progress: 0,
            created_at: '2026-08-01',
            updated_at: '2026-08-01',
            priority: 'medium',
            tags: [],
          },
        ],
      }),
    } as Response);
    renderWithProviders(<TaskCenterPage />);
    await waitFor(() => {
      expect(screen.getByText('实现登录功能')).toBeInTheDocument();
      expect(screen.getByText('优化数据库查询')).toBeInTheDocument();
    });
  });

  it('renders empty state when no tasks', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);
    renderWithProviders(<TaskCenterPage />);
    await waitFor(() => {
      expect(screen.getByText('暂无任务')).toBeInTheDocument();
    });
  });
  it('disables task mutations in explicit split-state read-only mode', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(success({ items: [task], mutations_available: false }));
    renderWithProviders(<TaskCenterPage />);
    await screen.findByText('合成任务');
    expect(screen.getByText(/当前任务服务为只读/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始任务 synthetic-task' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '取消任务 synthetic-task' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '查看任务 合成任务' }));
    expect(screen.getByRole('button', { name: '请求任务 Workflow' })).toBeDisabled();
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it('keeps unknown old-server mutation capability closed', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(success({ items: [task] }));
    renderWithProviders(<TaskCenterPage />);
    await screen.findByText('合成任务');
    expect(screen.getByText(/服务未确认任务写入能力/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始任务 synthetic-task' })).toBeDisabled();
  });

  it('refetches and disables actions when the latest observation revokes mutation capability', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(success({ items: [task], mutations_available: true }))
      .mockResolvedValueOnce(success({ items: [task], mutations_available: false }));
    renderWithProviders(<TaskCenterPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: '开始任务 synthetic-task' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '刷新任务' }));
    await screen.findByText(/当前任务服务为只读/);
    expect(screen.getByRole('button', { name: '开始任务 synthetic-task' })).toBeDisabled();
    expect(vi.mocked(fetch).mock.calls.length).toBe(2);
  });

  it('does not label a malformed successful response as an empty task list', async () => {
    vi.mocked(fetch).mockResolvedValue(success({ items: null }));
    renderWithProviders(<TaskCenterPage />);
    await screen.findByText('任务数据加载失败', {}, { timeout: 10000 });
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
  });

  it('does not keep stale actions or show an empty list after refresh failure', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(success({ items: [task], mutations_available: true }))
      .mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Service Unavailable' } as Response)
      .mockResolvedValueOnce(success({ items: [task], mutations_available: false }));
    renderWithProviders(<TaskCenterPage />);
    await screen.findByText('合成任务');
    fireEvent.click(screen.getByRole('button', { name: '查看任务 合成任务' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新任务' }));
    await screen.findByText('任务数据加载失败');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '开始任务 synthetic-task' })).not.toBeInTheDocument();
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新任务' }));
    await screen.findByText(/当前任务服务为只读/);
    expect(screen.getByRole('button', { name: '开始任务 synthetic-task' })).toBeDisabled();
  });

  it('distinguishes a successful filtered no-match from an empty task list', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(success({ items: [task], mutations_available: false }));
    renderWithProviders(<TaskCenterPage />);
    await screen.findByText('合成任务');
    fireEvent.change(screen.getByRole('textbox', { name: '搜索任务' }), { target: { value: '不存在的测试词' } });
    expect(screen.getByText('没有匹配的任务')).toBeInTheDocument();
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
  });

});

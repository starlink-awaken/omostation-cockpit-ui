import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import KOSWorkbench from './KOSWorkbench';

vi.mock('../../api/hooks', () => ({ useCreateTask: () => ({ mutateAsync: vi.fn() }) }));

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const ready = { service: 'kos', api_version: 'v1', ready: true, status: 'healthy', data_state: 'empty' };
function mount(search: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/kos/search?')) return search(url, init);
    return Promise.resolve(response(url.endsWith('/health') ? ready : { documents: 0 }));
  });
  vi.stubGlobal('fetch', fetcher);
  render(<KOSWorkbench />);
  return fetcher;
}
function query(value: string) {
  fireEvent.change(screen.getByRole('combobox', { name: 'KOS搜索' }), { target: { value } });
}
function search() { fireEvent.click(screen.getByRole('button', { name: '检索' })); }

describe('KOS read observation', () => {
  it('keeps an empty ready index separate from a successful no-match scoped search', async () => {
    const calls = mount(async () => response({ results: [] }));
    await screen.findByText('索引就绪 · 空库');
    query('fixture');
    fireEvent.change(screen.getByRole('textbox', { name: 'KOS知识域' }), { target: { value: 'demo' } });
    search();
    await screen.findByText(/检索成功，未找到匹配项/);
    const url = calls.mock.calls.map(([input]) => String(input)).find((value) => value.includes('/search?'));
    expect(url).toContain('mode=keyword');
    expect(url).toContain('zone=demo');
  });

  it('renders the real KOS REST snippet and canonical reference, keeping text literal', async () => {
    mount(async () => response({ query: 'fixture', mode: 'keyword', results: [
      { doc_id: 'doc1', title: 'REST evidence', zone: 'demo', canonical_path: 'kos::demo::evidence.md',
        snippet: 'A <b>fixture</b> with <em>literal</em> text', source: 'keyword' },
      { doc_id: 'doc2', title: 'Chunk evidence', zone: 'demo', snippet: ' ', chunk_text: 'Legacy chunk' },
      { doc_id: 'doc3', title: 'Missing summary', zone: 'demo' },
    ], count: 3 }));
    query('fixture');
    fireEvent.change(screen.getByRole('textbox', { name: 'KOS知识域' }), { target: { value: 'demo' } });
    search();
    const rest = (await screen.findByText('REST evidence')).closest('article')!;
    expect(rest).toHaveTextContent('A fixture with <em>literal</em> text');
    expect(rest.querySelector('em')).toBeNull();
    expect(rest).toHaveTextContent('kos::demo::evidence.md');
    expect(rest).not.toHaveTextContent('无摘要');
    expect(screen.getByText('Legacy chunk')).toBeInTheDocument();
    expect(screen.getByText('Missing summary').closest('article')).toHaveTextContent('无摘要');
  });

  it('does not accept results outside the requested zone or display them as no match', async () => {
    mount(async () => response({ results: [{ title: 'Wrong zone result', zone: 'other' }] }));
    await screen.findByText('索引就绪 · 空库');
    query('fixture');
    fireEvent.change(screen.getByRole('textbox', { name: 'KOS知识域' }), { target: { value: 'demo' } });
    search();
    await screen.findByText(/检索不可用或参数无效/);
    expect(screen.queryByText('Wrong zone result')).not.toBeInTheDocument();
    expect(screen.queryByText(/检索成功，未找到匹配项/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '登记KOS证据任务' })).not.toBeInTheDocument();
  });

  it('ignores a late response after changing the query, even if transport ignores cancellation', async () => {
    let resolve!: (value: Response) => void;
    const pending = new Promise<Response>((done) => { resolve = done; });
    mount(async () => pending);
    await screen.findByText('索引就绪 · 空库');
    query('first'); search();
    await screen.findByText(/检索中/);
    query('second');
    await act(async () => { resolve(response({ results: [{ title: 'Late fixture result' }] })); await pending; });
    await waitFor(() => expect(screen.queryByText('Late fixture result')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: '登记KOS证据任务' })).not.toBeInTheDocument();
  });
});

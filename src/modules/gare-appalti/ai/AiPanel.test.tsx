import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AiPanel } from './AiPanel';
import type { Participation, Tender } from '../types';

const mocks = vi.hoisted(() => ({ ai: vi.fn(), rows: [] as Record<string, unknown>[], refresh: vi.fn() }));
const document = { id: 'source', name: 'Disciplinare.pdf', version: 1, tender_id: 'tender', category: 'fonte' };

vi.mock('../WorkspaceContext', () => ({
 useWorkspace: () => ({
  canEdit: true, member: { company_id: 'company', user_id: 'user', role: 'editor' },
  data: { documents: [document], evidence: [] as unknown[] }, refresh: mocks.refresh,
  api: {
   ai: mocks.ai,
   client: {
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({
     order: () => ({ limit: async () => ({ data: mocks.rows, error: null as null }) }),
    }) }) }) }),
   },
  },
 }),
}));
vi.mock('../reader/SourceReader', () => ({ SourceReader: (): null => null }));

let cache: QueryClient;
beforeEach(() => {
 mocks.rows = [];
 mocks.ai.mockReset();
 mocks.refresh.mockReset().mockResolvedValue(undefined);
 cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); cache.clear(); });

function mount() {
 render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={['/?mode=analizza']}>
  <AiPanel participation={{ id: 'participation', tender_id: 'tender' } as Participation} tender={{ id: 'tender' } as Tender} />
 </MemoryRouter></QueryClientProvider>);
}

it('riconcilia un job scaduto senza avviare un nuovo tentativo dal polling', async () => {
 const job = {
  id: 'job', action: 'analizza', status: 'running', progress: 45, message: 'Analisi delle fonti',
  model: 'modello locale', source_snapshot: [document], created_by: 'user', input: {},
  execution_backend: 'ollama', created_at: new Date().toISOString(), updated_at: new Date(Date.now() - 60_000).toISOString(),
  result: { analysis_checkpoint: { completed: 1 } },
 };
 mocks.rows = [job];
 mocks.ai.mockImplementation(async route => route === 'status' ? { available: true } : {
  ...job, status: 'interrupted', message: 'Il servizio non ha rinnovato l’elaborazione',
 });
 mount();
 await screen.findByRole('heading', { name: 'Elaborazione interrotta' });
 expect(screen.getByRole('button', { name: 'Riprendi' })).toBeVisible();
 expect(screen.queryByRole('heading', { name: 'Risultato da revisionare' })).not.toBeInTheDocument();
 expect(mocks.ai.mock.calls.map(([route]) => route).sort()).toEqual(['job-status', 'status']);
});

it('riusa il riferimento di avvio dopo una risposta persa', async () => {
 let requests = 0;
 mocks.ai.mockImplementation(async route => {
  if (route === 'status') return { available: true };
  if (++requests === 1) throw Error('Connessione interrotta');
  return { id: 'job' };
 });
 mount();
 await screen.findByText('AI disponibile');
 fireEvent.click(screen.getByRole('button', { name: 'Avvia analisi' }));
 await screen.findByRole('alert');
 fireEvent.click(screen.getByRole('button', { name: 'Avvia analisi' }));
 await waitFor(() => expect(requests).toBe(2));
 const [first, second] = mocks.ai.mock.calls.filter(([route]) => route === 'jobs');
 expect(first[1].operation_id).toMatch(/^[a-f0-9-]{36}$/);
 expect(second[1].operation_id).toBe(first[1].operation_id);
});

it('propone di rielaborare un risultato già completato', async () => {
 mocks.rows = [{
  id: 'done', action: 'analizza', status: 'done', progress: 100, message: 'Risultato salvato',
  model: 'modello locale', source_snapshot: [document], created_by: 'user', input: {},
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(), result: {},
 }];
 mocks.ai.mockResolvedValue({ available: true });
 mount();
 expect(await screen.findByRole('button', { name: 'Rielabora' })).toBeVisible();
});

it('mostra il passo citato e distingue ciò che è scritto nel documento da ciò che non si ritrova', async () => {
 const citation = { document_id: 'source', document_name: 'Disciplinare.pdf', version: 1, sha256: 'x', section: '', page: 4, quote: 'Sopralluogo obbligatorio', grounded: true };
 const job = { action: 'rispondi', status: 'done', progress: 100, message: '', model: 'modello locale', source_snapshot: [document], created_by: 'user',
  created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
 mocks.rows = [
  { ...job, id: 'a', input: { question: 'Serve il sopralluogo?' }, result: { answer: 'Sì.', citations: [citation, { ...citation, page: null, quote: 'Frase inventata', grounded: false }] } },
  { ...job, id: 'b', input: { question: 'E la garanzia?' }, result: { answer: 'Forse.', citations: [] } },
 ];
 mocks.ai.mockResolvedValue({ available: true });
 mount();
 expect(await screen.findByText('«Sopralluogo obbligatorio»')).toBeVisible();
 expect(screen.getByRole('button', { name: 'Disciplinare.pdf · pagina 4' })).toBeVisible();
 expect(screen.getByText('Scritto nel documento')).toBeVisible();
 expect(screen.getByText('Non ritrovato: controlla')).toBeVisible();
 fireEvent.click(screen.getByRole('button', { name: /E la garanzia/ }));
 expect(screen.getByRole('note')).toHaveTextContent('Nessuna fonte indicata');
});

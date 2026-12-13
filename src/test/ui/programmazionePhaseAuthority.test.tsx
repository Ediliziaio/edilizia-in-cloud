import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFasiAssistenze, useFasiCommesse } from '@/hooks/useProgrammazioneGiornata';

const DAY = '2026-12-04';
type PhaseRow = { id: string; order_id: string; name: string; status: string; start_date: string | null; end_date: string | null; position: number; percentuale: number; notes: string | null };
type Call = { table: string; company?: string; signal?: AbortSignal; ids?: string[]; range: number[]; order: string[] };
const m = vi.hoisted(() => ({
  auth: { user: { id: 'actor-a' }, effectiveCompany: { id: 'company-a' }, role: 'admin', viewAsUserId: null as string | null, viewAsRole: null as string | null },
  permissions: { canViewOrders: true, canViewTickets: true, isLoading: false, loadError: null as string | null },
  calls: [] as Call[], failure: false, hold: null as Promise<void> | null, mainRows: null as PhaseRow[] | null,
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => m.auth }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => m.permissions }));
vi.mock('@/hooks/useEffectiveCompanyId', () => ({ useEffectiveCompanyId: () => m.auth.effectiveCompany.id }));
vi.mock('@/integrations/supabase/client', () => {
  const builder = (table: string) => {
    let company: string | undefined, signal: AbortSignal | undefined, ids: string[] | undefined;
    let range = [0, 199]; const order: string[] = [];
    const b = {
      select: () => b, eq: () => b, in: (_key: string, value: string[]) => { ids = value; return b; }, neq: () => b,
      order: (key: string) => { order.push(key); return b; }, range: (start: number, end: number) => { range = [start, end]; return b; },
      setHeader: (_key: string, value: string) => { company = value; return b; },
      abortSignal: (value: AbortSignal) => { signal = value; return b; },
      then: async (resolve: (value: unknown) => unknown) => {
        m.calls.push({ table, company, signal, ids, range: [...range], order: [...order] });
        if (m.hold) await m.hold;
        const rows: Record<string, unknown> = {
          programmazione_fasi_servizio_disponibili: true,
          order_work_phases: [{ id: 'phase-a', order_id: 'order-a', name: 'Fase riservata', status: 'aperta', start_date: '2026-12-04', end_date: '2026-12-04', position: 0, percentuale: 20, notes: 'Nota autorizzata' }],
          tickets: [{ id: 'ticket-a', impianto_id: 'impianto-a' }],
          assistenza_lavorazioni: [{ id: 'phase-ticket', ticket_id: 'ticket-a', nome: 'Intervento ticket', stato: 'aperta', dal: '2026-12-04', al: '2026-12-04', posizione: 0 }],
          manutenzione_lavorazioni: [{ id: 'phase-maintenance', impianto_id: 'impianto-a', nome: 'Intervento impianto', stato: 'aperta', dal: '2026-12-04', al: '2026-12-04', posizione: 0 }],
        };
        const data = table === 'order_work_phases' && m.mainRows
          ? m.mainRows.filter(row => ids?.includes(row.order_id)).slice(range[0], range[1] + 1)
          : rows[table] ?? [];
        return resolve({ data, error: m.failure ? { message: 'Fonte non disponibile' } : null });
      },
    };
    return b;
  };
  return { supabase: { from: builder, rpc: builder } };
});

let client: QueryClient;
function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  m.auth.user.id = 'actor-a'; m.auth.effectiveCompany.id = 'company-a'; m.auth.viewAsUserId = null;
  m.permissions.canViewOrders = true; m.permissions.canViewTickets = true; m.permissions.isLoading = false; m.permissions.loadError = null;
  m.calls = []; m.failure = false; m.hold = null; m.mainRows = null;
});
afterEach(() => { cleanup(); client.clear(); });

const readers = {
  commesse: function useOrderPhases() { return useFasiCommesse('company-a', DAY, ['order-a']); },
  assistenze: function useServicePhases() { return useFasiAssistenze('company-a', DAY, ['ticket-a'], m.permissions.canViewTickets); },
};
for (const kind of ['commesse', 'assistenze'] as const) {
  const useReader = readers[kind];
  const size = kind === 'commesse' ? 1 : 2;
  describe(`autorità lavorazioni ${kind}`, () => {
    it('usa azienda e AbortSignal per ogni richiesta reale, comprese RPC e pagine', async () => {
      const { result } = renderHook(useReader, { wrapper });
      await waitFor(() => expect(result.current.data).toHaveLength(size));
      expect(m.calls.length).toBe(kind === 'commesse' ? 1 : 4);
      expect(m.calls.every(c => c.company === 'company-a' && c.signal instanceof AbortSignal)).toBe(true);
    });
    it('non legge con azienda corrente diversa o permessi ancora da verificare', async () => {
      m.auth.effectiveCompany.id = 'company-b';
      const { result, rerender } = renderHook(useReader, { wrapper });
      await act(async () => {}); expect(m.calls).toHaveLength(0); expect(result.current.data).toBeUndefined();
      m.auth.effectiveCompany.id = 'company-a'; m.permissions.isLoading = true; rerender();
      await act(async () => {}); expect(m.calls).toHaveLength(0);
    });
    it('un cambio view-as non espone nomi o note della precedente autorità', async () => {
      const { result, rerender } = renderHook(useReader, { wrapper });
      await waitFor(() => expect(result.current.data).toHaveLength(size));
      const before = m.calls.length;
      m.auth.viewAsUserId = 'actor-b'; rerender();
      expect(result.current.data).toBeUndefined();
      await waitFor(() => expect(result.current.data).toHaveLength(size));
      expect(m.calls.length).toBeGreaterThan(before);
    });
    it('revoca i dati già letti e impedisce anche il refetch manuale', async () => {
      const { result, rerender } = renderHook(useReader, { wrapper });
      await waitFor(() => expect(result.current.data).toHaveLength(size));
      const before = m.calls.length;
      m.permissions.canViewOrders = false; rerender();
      expect(result.current.data).toBeUndefined();
      await act(async () => { await result.current.refetch(); });
      expect(m.calls).toHaveLength(before);
    });
    it('non recupera i risultati precedenti dopo errore di rinnovo', async () => {
      const { result } = renderHook(useReader, { wrapper });
      await waitFor(() => expect(result.current.data).toHaveLength(size));
      m.failure = true;
      await act(async () => { await result.current.refetch(); });
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.data).toBeUndefined();
    });
    it('ignora una risposta tardiva dopo revoca e cambio attore', async () => {
      let release!: () => void;
      m.hold = new Promise<void>(resolve => { release = resolve; });
      const { result, rerender } = renderHook(useReader, { wrapper });
      await waitFor(() => expect(m.calls).toHaveLength(1));
      m.auth.user.id = 'actor-b'; m.permissions.canViewOrders = false; rerender();
      await act(async () => { release(); });
      expect(result.current.data).toBeUndefined();
    });
  });
}

it('non interroga il servizio senza permesso ticket anche con abilitazione del chiamante', async () => {
  m.permissions.canViewTickets = false;
  const { result } = renderHook(() => useFasiAssistenze('company-a', DAY, ['ticket-a'], true), { wrapper });
  await act(async () => {});
  expect(result.current.data).toBeUndefined(); expect(m.calls).toHaveLength(0);
});

it('la revoca del solo permesso ticket nasconde cache e impedisce il rinnovo manuale', async () => {
  const { result, rerender } = renderHook(() => useFasiAssistenze('company-a', DAY, ['ticket-a'], true), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(2));
  const before = m.calls.length;
  m.permissions.canViewTickets = false; rerender();
  expect(result.current.data).toBeUndefined();
  await act(async () => { await result.current.refetch(); });
  expect(m.calls).toHaveLength(before);
});

it('legge tutte le pagine e tutti i lotti di commesse senza troncare le cose da fare', async () => {
  const ids = Array.from({ length: 101 }, (_, n) => `order-${String(n).padStart(3, '0')}`);
  m.mainRows = Array.from({ length: 301 }, (_, n): PhaseRow => ({
    id: `phase-${String(n).padStart(3, '0')}`, order_id: n < 201 ? ids[0] : ids[n - 200],
    name: `Lavorazione ${n}`, status: 'aperta', start_date: DAY, end_date: DAY,
    position: n, percentuale: 0, notes: null,
  }));
  const { result } = renderHook(() => useFasiCommesse('company-a', DAY, ids), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(301));
  const calls = m.calls.filter(c => c.table === 'order_work_phases');
  expect(calls.map(c => [c.ids?.length, c.range])).toEqual([[100, [0, 199]], [100, [200, 399]], [1, [0, 199]]]);
  expect(calls.every(c => c.order.includes('position') && c.order.includes('id') && c.company === 'company-a' && c.signal instanceof AbortSignal)).toBe(true);
  expect(result.current.data?.[0].id).toBe('phase-000');
  expect(result.current.data?.at(-1)?.id).toBe('phase-300');
});

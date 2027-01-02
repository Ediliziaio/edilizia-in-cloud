import { refreshExpenseQueries } from "@/lib/orders/financialRefresh";
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FinancialRefreshBridge } from '@/components/orders/FinancialRefreshBridge';
import { refreshMaterialQueries } from '@/lib/orders/refreshMaterialQueries';
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

const channels: Array<{ onmessage: ((event: { data: unknown }) => void) | null }> = [];
const post = vi.fn();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); channels.length = 0; post.mockClear(); });
it('propaga un salvataggio alle altre schede senza rimbalzi o dati personali', () => {
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { channels.push(this); }
    postMessage(data: unknown) { post(data); }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  const client = new QueryClient();
  client.setQueryData(['materiali-per-fase', 'commessa'], ['vecchio']);
  client.setQueryData(['ddt-fatture-collegate', 'ddt'], []);
  client.setQueryData(['prelievi-rendiconto', 'azienda', 'stock'], []);
  client.setQueryData(['calendar'], []);
  render(<QueryClientProvider client={client}><FinancialRefreshBridge /></QueryClientProvider>);
  act(() => channels[0].onmessage?.({ data: { event: 'purchasing' } }));
  expect(client.getQueryState(['materiali-per-fase', 'commessa'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['ddt-fatture-collegate', 'ddt'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['prelievi-rendiconto', 'azienda', 'stock'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['calendar'])?.isInvalidated).toBe(false);
  expect(post).not.toHaveBeenCalled();
  refreshMaterialQueries(client);
  expect(post).toHaveBeenCalledExactlyOnceWith({ event: 'purchasing' });
  client.clear();
});

it('rilegge le rate del portale cliente dopo un salvataggio finanziario in un’altra scheda', async () => {
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { channels.push(this); }
    postMessage(data: unknown) { post(data); }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 120000 } } });
  const keys = [
    ['customer-installments', 'azienda', 'cliente'],
    ['customer-installments-due', 'azienda', 'cliente'],
    ['customer-order-installments', 'cliente', 'commessa'],
  ];
  const reload = vi.fn().mockResolvedValue({ daVerificare: true });
  const subscriptions = keys.map(queryKey => {
    client.setQueryData(queryKey, { daVerificare: false });
    return new QueryObserver(client, { queryKey, queryFn: reload, staleTime: 120000 }).subscribe(() => {});
  });
  client.setQueryData(['calendar'], []);
  render(<QueryClientProvider client={client}><FinancialRefreshBridge /></QueryClientProvider>);
  try {
    expect(reload).not.toHaveBeenCalled();
    act(() => channels[0].onmessage?.({ data: { event: 'commit' } }));
    await waitFor(() => keys.forEach(key => expect(client.getQueryData(key)).toEqual({ daVerificare: true })));
    expect(reload).toHaveBeenCalledTimes(3);
    expect(client.getQueryState(['calendar'])?.isInvalidated).toBe(false);
    expect(post).not.toHaveBeenCalled();
  } finally {
    subscriptions.forEach(unsubscribe => unsubscribe());
    client.clear();
  }
});

it('90 · due schede rileggono giacenze e saldi dopo tre segnali di acquisto consecutivi', async () => {
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { channels.push(this); }
    postMessage(data: unknown) {
      post(data);
      channels.forEach(channel => channel.onmessage?.({ data }));
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  const clients = [new QueryClient(), new QueryClient()];
  const keys = [['warehouse', 'stock', 'azienda'], ['campo-materiali-cantiere', 'azienda', 'ordine'],
    ['consumi-materiali', 'ordine', 'azienda', 'utente', true]];
  let versione = 0;
  const rileggi = vi.fn(async () => versione);
  const stop = clients.flatMap(client => {
    render(<QueryClientProvider client={client}><FinancialRefreshBridge /></QueryClientProvider>);
    client.setQueryData(['calendar'], []);
    return keys.map(queryKey => {
      client.setQueryData(queryKey, versione);
      return new QueryObserver(client, { queryKey, queryFn: rileggi, staleTime: 120000 }).subscribe(() => {});
    });
  });
  try {
    for (const nuova of [1, 2, 3]) {
      versione = nuova;
      act(() => refreshMaterialQueries(clients[0]));
      await waitFor(() => clients.forEach(client => {
        for (const key of keys) expect(client.getQueryData(key)).toBe(nuova);
        expect(client.getQueryState(['calendar'])?.isInvalidated).toBe(false);
      }));
      expect(post).toHaveBeenCalledTimes(nuova);
      expect(post).toHaveBeenLastCalledWith({ event: 'purchasing' });
    }
  } finally {
    stop.forEach(dispose => dispose());
    clients.forEach(client => client.clear());
  }
});

it('un salvataggio aggiorna una sola volta sia la scheda locale sia la seconda scheda', async () => {
  const { refreshFinancialQueries } = await import('@/lib/orders/financialRefresh');
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { channels.push(this); }
    postMessage(data: unknown) {
      for (const other of channels) if (other !== this) other.onmessage?.({ data });
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  const clients = [new QueryClient(), new QueryClient()];
  const calls = clients.map(client => {
    render(<QueryClientProvider client={client}><FinancialRefreshBridge /></QueryClientProvider>);
    return vi.spyOn(client, 'invalidateQueries');
  });
  act(() => refreshFinancialQueries(clients[0]));
  for (const call of calls) expect(call).toHaveBeenCalledTimes(1);
  clients.forEach(client => client.clear());
});

// 23/12/2026: creata la richiesta o l'ordine, i numeri accanto alle viste dei materiali restavano quelli di prima.
it.each([['order-conteggi-viste', 'commessa'], ['order-material-usage', 'commessa']].map(key => ({ key })))('una modifica agli acquisti rilegge $key', async ({ key }) => {
  const { refreshPurchasingQueries } = await import('@/lib/orders/financialRefresh');
  const client = new QueryClient();
  client.setQueryData(key, 1);
  refreshPurchasingQueries(client, false);
  await waitFor(() => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
  client.clear();
});

it.each([['bank-candidati'], ['bank-movimenti-workspace'], ['fatture-ricevute-pagamento','saldi']].map(key => ({key})))('accorpa 39 segnali su $key senza perdere la modifica finale', async ({key}) => {
  const { refreshFinancialQueries } = await import('@/lib/orders/financialRefresh');
  const client = new QueryClient();
  const releases: (()=>void)[] = [];
  let version = 0;
  const read = vi.fn(() => new Promise<number>(resolve => {
    const snapshot = version;
    releases.push(() => resolve(snapshot));
  }));
  const off = new QueryObserver(client, {queryKey:key, queryFn:read, initialData:0, staleTime:Infinity}).subscribe(()=>{});
  try {
    for (version=1;version<=39;version++) refreshFinancialQueries(client, false);
    expect(read).toHaveBeenCalledTimes(1);
    version=39;
    releases[0]();
    await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
    releases[1]();
    await waitFor(()=>expect(client.getQueryData(key)).toBe(39));
    expect(read).toHaveBeenCalledTimes(2);
  } finally { off(); client.clear(); }
});

it('aggiorna Costi e ufficio dal rimborso in Tesoreria senza trasmettere dati o generare eco', async () => {
  class Channel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { channels.push(this); }
    postMessage(data: unknown) {
      post(data);
      for (const other of channels) if (other !== this) other.onmessage?.({ data });
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', Channel);
  const tesoreria = new QueryClient();
  const costi = new QueryClient();
  for (const client of [tesoreria, costi]) {
    render(<QueryClientProvider client={client}><FinancialRefreshBridge /></QueryClientProvider>);
  }
  tesoreria.setQueryData(['note-spese', 'azienda'], []);
  costi.setQueryData(['ufficio-spese-cantiere', 'azienda'], []);
  costi.setQueryData(['calendar'], []);
  const key = ['campo-mie-spese', 'costi', 'azienda', 'persona'];
  const reader = new QueryObserver(costi, {
    queryKey: key, initialData: 'Da rimborsare', staleTime: Infinity, queryFn: async () => 'Rimborsata',
  });
  const stop = reader.subscribe(() => {});
  try {
    await refreshExpenseQueries(tesoreria);
    await waitFor(() => expect(costi.getQueryData(key)).toBe('Rimborsata'));
    expect(tesoreria.getQueryState(['note-spese', 'azienda'])?.isInvalidated).toBe(true);
    expect(costi.getQueryState(['ufficio-spese-cantiere', 'azienda'])?.isInvalidated).toBe(true);
    expect(costi.getQueryState(['calendar'])?.isInvalidated).toBe(false);
    expect(post).toHaveBeenCalledExactlyOnceWith({ event: 'expenses' });
  } finally {
    stop();
    tesoreria.clear();
    costi.clear();
  }
});

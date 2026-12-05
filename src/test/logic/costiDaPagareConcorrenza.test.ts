import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Riga = { order_id: string; quadro: { uscite: Array<{ stato: string; residuo: number }> } };
const probe = vi.hoisted(() => ({ calls: [] as Array<{
  ids: string[]; signal: AbortSignal;
  resolve: (value: { data: Riga[] | null; error: { code: string; message: string } | null }) => void;
}> }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: (_fn: string, args: { p_ids: string[] }) => ({ abortSignal: (signal: AbortSignal) =>
    new Promise(resolve => { probe.calls.push({ ids: args.p_ids, signal, resolve }); }),
  }),
} }));
import { useOrdersPayables } from '@/hooks/useOrdersPayables';

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); probe.calls.length = 0; });
function mount(ids: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useOrdersPayables('azienda', ids, true), { wrapper });
}
function complete(index: number) {
  const call = probe.calls[index];
  call.resolve({ data: call.ids.map(id => ({ order_id: id, quadro: { uscite: [{ stato: 'da_pagare', residuo: Number(id) }] } })), error: null });
}

it('tiene al massimo due lotti da100 in volo e somma tutte le213 commesse anche con risposte invertite', async () => {
  const { result } = mount(Array.from({ length: 213 }, (_, i) => String(i + 1)));
  await waitFor(() => expect(probe.calls).toHaveLength(2));
  expect(probe.calls.map(call => call.ids.length)).toEqual([100, 100]);
  complete(1); await Promise.resolve();
  expect(probe.calls).toHaveLength(2);
  expect(result.current.data).toBeUndefined();
  complete(0); await waitFor(() => expect(probe.calls).toHaveLength(3));
  expect(probe.calls[2].ids).toEqual(Array.from({ length: 13 }, (_, i) => String(i + 201)));
  complete(2); await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toBe(213 * 214 / 2);
});

it('una revoca respinge il totale intero e non avvia il terzo lotto dopo una risposta tardiva', async () => {
  const { result } = mount(Array.from({ length: 213 }, (_, i) => String(i + 1)));
  await waitFor(() => expect(probe.calls).toHaveLength(2));
  probe.calls[0].resolve({ data: null, error: { code: '42501', message: 'Commessa non disponibile' } });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  complete(1); await Promise.resolve(); await Promise.resolve();
  expect(probe.calls).toHaveLength(2);
});

it('abbandonare il lettore annulla entrambi i segnali e impedisce lotti successivi', async () => {
  const view = mount(Array.from({ length: 213 }, (_, i) => String(i + 1)));
  await waitFor(() => expect(probe.calls).toHaveLength(2));
  view.unmount();
  expect(probe.calls.every(call => call.signal.aborted)).toBe(true);
  complete(1); complete(0); await Promise.resolve(); await Promise.resolve();
  expect(probe.calls).toHaveLength(2);
});

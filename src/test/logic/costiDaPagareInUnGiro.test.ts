import { it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';

const chiamate: Array<{ fn: string; company: string; ids: string[] }> = [];
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (fn: string, args: { p_company: string; p_ids: string[] }) => {
      chiamate.push({ fn, company: args.p_company, ids: args.p_ids });
      const data = args.p_ids.map((id, i) => ({
        order_id: id,
        quadro: { uscite: [{ stato: i === 0 ? 'da_pagare' : 'pagato', residuo: 100 }], incassi: [] as Array<{ stato: string; residuo: number }> },
      }));
      return { abortSignal: () => Promise.resolve({ data, error: null }) };
    },
  },
}));

import { useOrdersPayables } from '@/hooks/useOrdersPayables';

const wrapper = (client: QueryClient) => ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client }, children);

it('chiede il quadro pagamenti in blocchi, non una commessa per volta', async () => {
  chiamate.length = 0;
  const ids = Array.from({ length: 213 }, (_, i) => `commessa-${i}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useOrdersPayables('azienda', ids, true), { wrapper: wrapper(client) });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  // 213 commesse = 3 blocchi da 100, non 213 chiamate.
  expect(chiamate).toHaveLength(3);
  expect(chiamate.every(c => c.fn === 'commesse_costi_da_pagare' && c.company === 'azienda')).toBe(true);
  expect(chiamate.map(c => c.ids.length)).toEqual([100, 100, 13]);
  // Una sola uscita «da_pagare» da 100 per blocco.
  expect(result.current.data).toBe(300);
});

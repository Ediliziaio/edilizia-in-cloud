import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const mock = vi.hoisted(() => ({ chiamate: 0 }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => {
  const q = { select: () => q, eq: () => q, order: () => q, abortSignal: async () => { mock.chiamate++; return { data: null as null, error: { code: 'PGRST205', message: 'table missing' } }; } };
  return q;
} } }));
import { LavorazioniAssistenza } from '@/components/tickets/LavorazioniAssistenza';
afterEach(() => { cleanup(); mock.chiamate = 0; });
it('mostra subito il servizio non aggiornato e consente un nuovo tentativo', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 3 } } });
  render(<QueryClientProvider client={client}><LavorazioniAssistenza impiantoId="impianto" companyId="azienda" canEdit staff={[]} squadre={[]} /></QueryClientProvider>);
  expect(await screen.findByRole('alert')).toHaveTextContent('il servizio dati deve essere aggiornato');
  expect(screen.queryByText(/Anteprima di esempio/)).not.toBeInTheDocument();
  expect(mock.chiamate).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: 'Riprova' }));
  await waitFor(() => expect(mock.chiamate).toBe(2));
  client.clear();
});

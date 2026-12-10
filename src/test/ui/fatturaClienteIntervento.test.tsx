import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
const stato = vi.hoisted(() => ({ filters: [] as unknown[][], errore: false }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => {
 const q = { select: () => q, eq: (key: string, value: unknown) => { stato.filters.push([key,value]); return q; }, is: () => q, maybeSingle: async () => stato.errore ? { data: null as null, error: new Error('offline') } : { data: { numero: 'F-1', stato: 'parzialmente_pagata', totale_da_pagare: 122, importo_pagato: 40 }, error: null as null } };
 return q;
} } }));
import { FatturaClienteIntervento } from '@/components/tickets/FatturaClienteIntervento';
afterEach(() => { cleanup(); stato.filters = []; stato.errore = false; });
function avvia() { const client = new QueryClient({defaultOptions:{queries:{retry:false}}}); render(<QueryClientProvider client={client}><MemoryRouter><FatturaClienteIntervento companyId="azienda" documentoId="doc" /></MemoryRouter></QueryClientProvider>); }
it('mostra stato e incasso effettivi della fattura, filtrata per azienda', async () => {
 avvia(); expect(await screen.findByText(/Fattura F-1 · Parzialmente pagata/)).toBeVisible();
 expect(screen.getByText(/40,00/)).toBeVisible(); expect(screen.getByText(/122,00/)).toBeVisible();
 expect(stato.filters).toContainEqual(['company_id','azienda']); expect(stato.filters).toContainEqual(['id','doc']);
});
it('non mostra importi inventati quando la lettura fallisce', async () => {
 stato.errore = true; avvia(); expect(await screen.findByRole('alert')).toHaveTextContent('Non riesco a verificare'); expect(screen.queryByText(/0,00/)).not.toBeInTheDocument();
});

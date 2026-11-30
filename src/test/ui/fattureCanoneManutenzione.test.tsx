import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
const state = vi.hoisted(() => ({ calls: [] as Array<[string,string,unknown]>, fail: false }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
 const q = { select: () => q, eq: (field: string, value: unknown) => { state.calls.push([table,field,value]); return q; }, in: () => q, order: () => q,
 range: async () => state.fail ? {data:null as null,error:{message:'missing'}} : {data:[{documento_id:'doc',periodo_dal:'2026-01-01',periodo_al:'2026-06-30'}],error:null as null},
 is: async () => ({data:[{id:'doc',numero:'FT-1',stato:'emessa',totale_da_pagare:122,importo_pagato:30}],error:null as null}) };
 return q;
} } }));
import { FattureCanoneManutenzione } from '@/components/tickets/FattureCanoneManutenzione';
afterEach(() => { cleanup(); state.calls=[]; state.fail=false; });
it('mostra il documento del periodo e gli incassi effettivi', async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><MemoryRouter><FattureCanoneManutenzione companyId="azienda" contrattoId="contratto" /></MemoryRouter></QueryClientProvider>);
 expect(await screen.findByText(/FT-1/)).toBeVisible();
 expect(screen.getByText(/Incassato 30,00/)).toBeVisible();
 expect(screen.getByRole('link',{name:'Apri fattura'})).toHaveAttribute('href','/azienda/documenti/doc');
 expect(state.calls).toContainEqual(['manutenzione_fatture_canone','company_id','azienda']);
 expect(state.calls).toContainEqual(['manutenzione_fatture_canone','contratto_id','contratto']);
 client.clear();
});
it('se il servizio manca mostra errore senza inventare importi', async () => {
 state.fail=true; const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><MemoryRouter><FattureCanoneManutenzione companyId="azienda" contrattoId="contratto" /></MemoryRouter></QueryClientProvider>);
 expect(await screen.findByRole('alert')).toHaveTextContent('non disponibili');
 expect(screen.queryByText(/Incassato/)).not.toBeInTheDocument(); client.clear();
});

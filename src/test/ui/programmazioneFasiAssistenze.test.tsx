import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
const chiamate = vi.hoisted(() => [] as unknown[][]);
const stato = vi.hoisted(() => ({ servizioMancante: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'attore' }, effectiveCompany: { id: 'azienda' }, role: 'admin', viewAsUserId: null as string | null, viewAsRole: null as string | null }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canViewOrders: true, canViewTickets: true, isLoading: false, loadError: null as Error | null }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (tabella: string) => {
 let valori: string[] = [];
 const q = { select: () => q, eq: (k: string, v: unknown) => { chiamate.push([tabella,k,v]); return q; }, in: (_k: string, v: string[]) => { valori=v; return q; }, order: () => q, range: () => q, setHeader: () => q, abortSignal: () => q,
 then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null as null, data: tabella === 'tickets' ? [{ id:'t1',impianto_id:'i1' }, { id:'t2',impianto_id:'i2' }].filter(x=>valori.includes(x.id)) : tabella === 'assistenza_lavorazioni' ? [{ id:'f1',ticket_id:'t1',nome:'Riparazione',stato:'da_fare',dal:null,al:null,posizione:0 }].filter(x=>valori.includes(x.ticket_id)) : [{ id:'m1',impianto_id:'i1',nome:'Controllo',stato:'da_fare',dal:null,al:null,posizione:0 }].filter(x=>valori.includes(x.impianto_id)) }).then(resolve) };
 return q;
}, rpc: () => {
 const q = { setHeader: () => q, abortSignal: () => q, then: (resolve: (v: unknown) => unknown) => Promise.resolve(stato.servizioMancante ? ({ data: null as null, error: new Error('Servizio non disponibile') }) : ({ data: true, error: null as null })).then(resolve) };
 return q;
} } }));
import { useFasiAssistenze } from '@/hooks/useProgrammazioneGiornata';
afterEach(() => { cleanup(); chiamate.length=0; stato.servizioMancante=false; });
it('carica le fasi dei ticket e degli impianti collegati nell’azienda corrente', async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry:false } } });
 const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
 const { result } = renderHook(() => useFasiAssistenze('azienda','2026-11-30',['t1','t2'],true), { wrapper });
 await waitFor(() => expect(result.current.isSuccess).toBe(true));
 expect(result.current.data).toEqual(expect.arrayContaining([expect.objectContaining({id:'f1',ticketId:'t1'}), expect.objectContaining({id:'m1',ticketId:'t1'})]));
 expect(result.current.data?.some(f=>f.ticketId==='t2')).toBe(false);
 expect(chiamate).toEqual(expect.arrayContaining([['tickets','company_id','azienda'],['assistenza_lavorazioni','company_id','azienda'],['manutenzione_lavorazioni','company_id','azienda']]));
});
it('non chiede le lavorazioni senza permesso assistenza', () => {
 const client = new QueryClient();
 const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
 renderHook(() => useFasiAssistenze('azienda','2026-11-30',['t1'],false), { wrapper });
 expect(chiamate).toEqual([]);
});
it('non propone fasi se il database non supporta ancora il salvataggio', async () => {
 stato.servizioMancante=true;
 const client = new QueryClient({ defaultOptions: { queries: { retry:false } } });
 const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
 const { result } = renderHook(() => useFasiAssistenze('azienda','2026-11-30',['t1'],true), { wrapper });
 await waitFor(() => expect(result.current.isError).toBe(true));
 expect(chiamate).toEqual([]);
});

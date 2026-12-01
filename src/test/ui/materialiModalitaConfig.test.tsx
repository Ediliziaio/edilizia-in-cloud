import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import MaterialiModalitaConfig from '@/components/settings/MaterialiModalitaConfig';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: 'azienda-1' } }) }));
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (s: string) => s }));
const mostra = (puoModificare = true) => render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MaterialiModalitaConfig puoModificare={puoModificare} /></QueryClientProvider>);
beforeEach(() => { rpc.mockReset(); });

it('salva la preferenza aziendale e segnala che l’automazione non opera', async () => {
 let modalita = 'manuale';
 rpc.mockImplementation(async (nome: string, args: {p_modalita?: string}) => {
   if (nome === 'materiali_preferenze_salva') modalita = args.p_modalita!;
   return { data: nome === 'materiali_preferenze_leggi' ? modalita : null, error: null };
 });
 mostra();
 expect(await screen.findByText(/non è ancora operativa/)).toBeInTheDocument();
 fireEvent.click(await screen.findByRole('radio', {name:'Automatica — non ancora operativa'}));
 await waitFor(() => expect(rpc).toHaveBeenCalledWith('materiali_preferenze_salva', {p_company_id:'azienda-1',p_modalita:'automatica'}));
 await waitFor(() => expect(screen.getByRole('radio', {name:'Automatica — non ancora operativa'})).toBeChecked());
});
it('impedisce modifiche senza permesso', async () => {
 rpc.mockResolvedValue({data:'manuale',error:null}); mostra(false);
 expect(await screen.findByRole('radio',{name:'Manuale'})).toBeDisabled();
 expect(rpc).not.toHaveBeenCalledWith('materiali_preferenze_salva',expect.anything());
});
it('mostra errore recuperabile se il backend non è disponibile', async () => {
 rpc.mockResolvedValue({data:null,error:{message:'unavailable'}}); mostra();
 expect(await screen.findByRole('alert')).toHaveTextContent('Impostazioni materiali non disponibili');
 expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});

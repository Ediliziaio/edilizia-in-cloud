import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrdineRapportiniCampo } from '@/components/orders/OrdineRapportiniCampo';
import { OrdineCliente } from '@/components/orders/OrdineCliente';

const reports = vi.hoisted(() => Array.from({length: 23}, (_,i) => ({
  id: `report-${i}`, data_lavoro: '2026-09-30', stato: 'approvato', autore: null as { first_name: string; last_name: string } | null,
  ore_lavorate: 8, ore_straordinario: 0, foto_urls: [] as string[], presenze: [] as unknown[], source: null as string | null,
  descrizione_lavori: `Lavoro ${i}`, costo_manodopera: 240,
})));
vi.mock('@tanstack/react-query', () => ({
  // Solo l'elenco riceve i rapportini: le altre letture della scheda restano senza dati.
  useQuery: ({queryKey}: {queryKey: readonly unknown[]}) => ({data: queryKey[0]==='order-campo-rapportini' ? reports : undefined, isLoading: false, isError: false, refetch: vi.fn()}),
  useQueryClient: () => ({}), useMutation: () => ({mutate: vi.fn(),isPending:false}),
}));
vi.mock('@/contexts/AuthContext', () => ({useAuth: () => ({role:'company_admin',effectiveCompany:{id:'demo'}})}));
vi.mock('@/hooks/usePermissions', () => ({usePermissions: () => ({canEditOrders:true,canViewCosts:true})}));
vi.mock('@/hooks/use-mobile', () => ({useIsMobile: () => false}));
vi.mock('@/integrations/supabase/client', () => ({supabase:{rpc:vi.fn()}}));
vi.mock('@/lib/campo/loadLaborReview', () => ({recheckLaborApproval:vi.fn()}));
vi.mock('@/lib/campo/rapportinoPdf', () => ({notifyRapportinoPdf:vi.fn(),openRapportinoPdf:vi.fn()}));
vi.mock('@/components/orders/LaborApprovalDialog', () => ({LaborApprovalDialog: (): null => null}));
afterEach(cleanup);

describe('Usabilità del collaudo commesse', () => {
  it('mostra dieci rapportini per volta senza perderne alcuno', () => {
    const view=render(<OrdineRapportiniCampo orderId="one"/>);
    expect(screen.getAllByRole('button',{name:/Registrazione manuale/})).toHaveLength(10);
    fireEvent.click(screen.getByRole('button',{name:'Mostra altri 10'}));
    expect(screen.getAllByRole('button',{name:/Registrazione manuale/})).toHaveLength(20);
    fireEvent.click(screen.getByRole('button',{name:'Mostra altri 10'}));
    expect(screen.getAllByRole('button',{name:/Registrazione manuale/})).toHaveLength(23);
    expect(screen.queryByRole('button',{name:'Mostra altri 10'})).toBeNull();
    view.rerender(<OrdineRapportiniCampo orderId="two"/>);
    expect(screen.getAllByRole('button',{name:/Registrazione manuale/})).toHaveLength(10);
  });
  it('raggruppa per mese e riassume ore e rapportini anche se ne mostra solo dieci', () => {
    render(<OrdineRapportiniCampo orderId="one"/>);
    expect(screen.getByRole('heading',{name:/settembre 2026/i})).toBeVisible();
    // i totali del mese contano tutti i 23, non solo i 10 visibili: 23 × 8 h
    expect(screen.getByText('23 rapportini · 184 h')).toBeVisible();
    // nessun rapportino in attesa: la voce lo dice a parole
    expect(screen.getByText('Nessuno')).toBeVisible();
  });
  it('apre il dettaglio con un controllo accessibile senza inventare un autore', () => {
    render(<OrdineRapportiniCampo orderId="one"/>);
    const button=screen.getAllByRole('button',{name:/Registrazione manuale/})[0];
    expect(button).toHaveAttribute('aria-expanded','false');
    // Chiuso: il lavoro si legge solo nella riga. Aperto: anche nel dettaglio.
    expect(screen.getAllByText('Lavoro 0')).toHaveLength(1);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded','true');
    const testi=screen.getAllByText('Lavoro 0');
    expect(testi).toHaveLength(2);
    testi.forEach(testo => expect(testo).toBeVisible());
  });
  it('usa lo snapshot cliente senza creare un collegamento anagrafico fittizio', () => {
    const snapshot={name:'Famiglia Demo',email:'demo@example.invalid'};
    const view=render(<OrdineCliente customer={null} clienteCollegato={false} snapshot={snapshot}/>);
    expect(screen.getByText('Famiglia Demo')).toBeVisible();
    expect(screen.getByText('Questa commessa non è collegata a un cliente in anagrafica.')).toBeVisible();
    expect(screen.queryByText('Cliente non disponibile')).toBeNull();
    // Collegato ma non leggibile: il nome resta, senza dire che il collegamento manca.
    view.rerender(<OrdineCliente customer={null} clienteCollegato snapshot={snapshot}/>);
    expect(screen.getByText('Famiglia Demo')).toBeVisible();
    expect(screen.queryByText(/non è collegata a un cliente/)).toBeNull();
  });
});

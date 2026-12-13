import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EditorOrdineSection } from '@/pages/azienda/fatturazione/editor/EditorOrdineSection';
const mocks = vi.hoisted(() => ({ link: vi.fn(), loading: false, error: false, links: [] as Array<{ ordine_id: string; ordine: { id: string; order_code: string; description: string; total_amount: number } }> }));
vi.mock('@/hooks/useEffectiveCompanyId', () => ({ useEffectiveCompanyId: () => 'azienda' }));
vi.mock('@/hooks/billing/useFatturaOrdineLink', () => ({
  useOrdiniByFattura: () => ({ data: mocks.links, isLoading: mocks.loading, isError: mocks.error }),
  useLinkFatturaOrdine: () => ({ mutate: mocks.link }),
  useUnlinkFatturaOrdine: () => ({ mutate: vi.fn() }),
  useSearchOrders: () => ({ data: [] as never[] }),
}));
beforeEach(() => { mocks.links = []; mocks.loading = false; mocks.error = false; mocks.link.mockClear(); });
function mount(ordine_id?: string, url='/', tipo?: 'fattura') {
  return render(<MemoryRouter initialEntries={[url]}><EditorOrdineSection state={{ id: 'ddt', ordine_id, tipo }} dispatch={vi.fn()} /></MemoryRouter>);
}
describe('commessa di origine del DDT', () => {
  it('mostra il collegamento diretto anche senza riga nella tabella ponte', () => {
    mount('commessa');
    expect(screen.getByRole('link', { name: 'Apri la commessa di origine' })).toHaveAttribute('href', '/azienda/ordini/commessa');
    expect(screen.getByRole('button', { name: 'Collega altro ordine' })).toBeInTheDocument();
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it('non ricrea automaticamente un collegamento diretto già presente', () => {
    mount('commessa', '/?ordine_link=commessa');
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it('non duplica la commessa presente in entrambe le fonti', () => {
    mocks.links = [{ ordine_id: 'commessa', ordine: { id: 'commessa', order_code: 'ORD-1', description: 'Lavori', total_amount: 100 } }];
    mount('commessa');
    expect(screen.queryByText('Apri la commessa di origine')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Apri la commessa collegata' })).toBeInTheDocument();
  });
  it('consente il collegamento quando il documento ne è privo', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Collega un ordine' })).toBeInTheDocument();
  });
  it('non consente di collegare la stessa fattura a una seconda commessa senza quote', () => {
    mount('commessa', '/', 'fattura');
    expect(screen.queryByRole('button', { name: 'Collega altro ordine' })).toBeNull();
    expect(screen.getByText(/serve una ripartizione degli importi/)).toBeInTheDocument();
  });
  it('non aggiunge automaticamente una seconda commessa da URL', () => {
    mount('commessa', '/?ordine_link=altra', 'fattura');
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it('segnala una fattura storica con più collegamenti senza quote', () => {
    mocks.links = [{ ordine_id: 'altra', ordine: { id: 'altra', order_code: 'ORD-2', description: 'Lavori', total_amount: 100 } }];
    mount('commessa', '/', 'fattura');
    expect(screen.getByRole('alert')).toHaveTextContent('i totali delle commesse potrebbero essere duplicati');
  });
  it('non aggiunge commesse quando la lettura dei collegamenti è in corso o è fallita', () => {
    mocks.loading = true;
    const view = mount(undefined, '/?ordine_link=altra', 'fattura');
    expect(screen.getByRole('button', { name: 'Collega un ordine' })).toBeDisabled();
    expect(mocks.link).not.toHaveBeenCalled();
    view.unmount();
    mocks.loading = false; mocks.error = true;
    mount(undefined, '/?ordine_link=altra', 'fattura');
    expect(screen.getByRole('button', { name: 'Collega un ordine' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Non è stato possibile verificare');
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it('blocca nuove associazioni finché il collegamento automatico non compare nei dati', () => {
    mount(undefined, '/?ordine_link=commessa', 'fattura');
    expect(mocks.link).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Collega un ordine' })).toBeDisabled();
  });
});

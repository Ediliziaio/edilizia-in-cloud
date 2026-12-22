import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FeriePermessiSection } from '@/components/hr/FeriePermessiSection';
import { CassaEdileSection } from '@/components/hr/CassaEdileSection';
import type { HrProfilo } from '@/types/hr';
const state = vi.hoisted(() => ({ save: vi.fn(), data: [] as unknown[], edit: true, error: false }));
vi.mock('@/hooks/useRegistroPersonale', () => ({ useRegistroPersonale: () => ({ data: state.data, isLoading: false, isError: state.error, refetch: vi.fn(), save: { mutateAsync: state.save, isPending: false } }) }));
vi.mock('@/hooks/useContrattiPersonale', () => ({ useContrattiPersonale: () => ({ data: [] as unknown[] }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canEditPersone: state.edit, solaLettura: !state.edit, isLoading: false, canViewOrders: false }) }));
vi.mock('@/components/warehouse/OrderSelectCombobox', () => ({ OrderSelectCombobox: (): null => null }));
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (s: string) => s }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
beforeEach(() => { state.save.mockReset().mockResolvedValue({}); state.data = []; state.edit = true; state.error = false; });
afterEach(cleanup);
const ferie = (persona: Partial<HrProfilo> = {}) => render(<FeriePermessiSection companyId="a" profiloId="p" persona={persona} />);
const riga = (id: string, dati: object) => ({ id, entita_id: id, revisione: 1, profilo_id: 'p', tipo: 'movimento', dati: { stato: 'consuntivata', nota: 'n', origine: null as string | null, ...dati } });
const partenza = riga('uno', { causale: 'ferie', tipo: 'saldo_iniziale', giorni: [{ data: '2026-01-01', minuti: 6000, orderId: null }] });

it('senza conto in ore mostra i giorni che il sistema usa davvero', () => {
  ferie({ ferie_residue: 24, ferie_anno_giorni: 26 });
  expect(within(screen.getByRole('group', { name: 'Ferie' })).getByText(/24 giorni/)).toBeInTheDocument();
  expect(within(screen.getByRole('group', { name: 'Permessi' })).getByText('Nessun saldo inserito')).toBeInTheDocument();
});
it('propone le ore dai saldi della scheda e le salva in minuti esatti, una riga per tipo', async () => {
  ferie({ ferie_residue: 24, permessi_residui_ore: 7.5, ore_giornaliere: 8 });
  fireEvent.click(screen.getByRole('button', { name: 'Conta ferie e permessi in ore' }));
  expect(screen.getByLabelText('Ore di ferie rimaste')).toHaveValue(192);
  expect(screen.getByText('Sono 24 giorni da 8 ore')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Salva saldi' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledTimes(2));
  expect(state.save.mock.calls.map(([c]) => [c.dati.causale, c.dati.tipo, c.dati.giorni[0].minuti])).toEqual([['ferie', 'saldo_iniziale', 11520], ['permesso_retribuito', 'saldo_iniziale', 450]]);
  expect(state.save.mock.calls[0][0].entita).toBe(state.save.mock.calls[0][0].richiesta);
});
it('zero è un saldo valido, vuoto non scrive niente', async () => {
  ferie();
  fireEvent.click(screen.getByRole('button', { name: 'Conta ferie e permessi in ore' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salva saldi' }));
  expect(state.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Ore di ferie rimaste'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salva saldi' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0][0].dati.giorni[0].minuti).toBe(0);
});
it('riprovare dopo un errore usa la stessa richiesta: niente doppioni', async () => {
  ferie();
  fireEvent.click(screen.getByRole('button', { name: 'Conta ferie e permessi in ore' }));
  fireEvent.change(screen.getByLabelText('Ore di ferie rimaste'), { target: { value: '40' } });
  state.save.mockRejectedValueOnce(new Error('rete'));
  fireEvent.click(screen.getByRole('button', { name: 'Salva saldi' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'Salva saldi' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledTimes(2));
  expect(state.save.mock.calls[1][0].richiesta).toBe(state.save.mock.calls[0][0].richiesta);
});
it('con il saldo in ore dice quanto resta e anticipa il nuovo saldo', async () => {
  state.data = [partenza];
  ferie({ ore_giornaliere: 8, ferie_residue: 3 });
  const carta = within(screen.getByRole('group', { name: 'Ferie' }));
  expect(carta.getByText(/100 ore/, { selector: 'p.text-xl' })).toBeInTheDocument();
  expect(carta.getByText('circa 12,5 giorni')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Aggiungi o correggi ore' }));
  fireEvent.change(screen.getByLabelText('Ore'), { target: { value: '8' } });
  expect(screen.getByText('Nuovo saldo: 108 ore')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Salva ore' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0][0].dati).toMatchObject({ causale: 'ferie', tipo: 'maturazione', stato: 'consuntivata', giorni: [{ minuti: 480 }] });
});
it('un’assenza approvata si segna come fatta sulla sua riga', async () => {
  state.data = [partenza, riga('due', { causale: 'ferie', tipo: 'assenza', stato: 'approvata', giorni: [{ data: '2026-02-02', minuti: 480, orderId: null }] })];
  ferie();
  fireEvent.click(screen.getByText('Segna come fatta'));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0][0]).toMatchObject({ entita: 'due', attesa: 1, dati: { stato: 'consuntivata' } });
});
it('chi può solo leggere non modifica', () => {
  state.edit = false;
  ferie();
  expect(screen.getByRole('button', { name: 'Conta ferie e permessi in ore' })).toBeDisabled();
  cleanup();
  render(<CassaEdileSection company="a" profile="p" />);
  expect(screen.getByRole('button', { name: 'Inserisci Cassa Edile' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Prepara i file' })).toBeDisabled();
});
it('un errore di lettura si vede, non diventa un saldo vuoto', () => {
  state.error = true;
  ferie({ ferie_residue: 24 });
  expect(screen.getByRole('alert')).toHaveTextContent('non sono verificabili');
  expect(screen.queryByText(/24 giorni/)).not.toBeInTheDocument();
});
it('la Cassa non prevista chiede solo il perché', async () => {
  render(<CassaEdileSection company="a" profile="p" />);
  fireEvent.click(screen.getByRole('button', { name: 'Inserisci Cassa Edile' }));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.queryByLabelText('Codice della Cassa')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Salva Cassa Edile' }));
  expect(state.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Perché'), { target: { value: 'Impiegato' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salva Cassa Edile' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0][0]).toMatchObject({ tipo: 'cassa', dati: { nonApplicabile: true, motivo: 'Impiegato' } });
});

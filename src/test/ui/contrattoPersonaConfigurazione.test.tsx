import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { scegliNelMenu, setupRadixMenus } from '@/test/helpers/radixMenus';
setupRadixMenus();
import { ContrattoPersonaSection } from '@/components/hr/ContrattoPersonaSection';
import type { HrProfilo } from '@/types/hr';
vi.mock('@/components/hr/FeriePermessiSection', () => ({ FeriePermessiSection: (): null => null }));
vi.mock('@/components/hr/CassaEdileSection', () => ({ CassaEdileSection: (): null => null }));
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (s: string) => s }));
const state = vi.hoisted(() => ({ data: [] as unknown[], save: vi.fn(), pending: false, edit: true }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ canEditPersone: state.edit, solaLettura: !state.edit, isLoading: false }) }));
vi.mock('@/hooks/useContrattiPersonale', () => ({ useContrattiPersonale: () => ({ data: state.data, isLoading: false, isError: false, refetch: vi.fn(), salva: { mutateAsync: state.save, isPending: state.pending } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
beforeEach(() => { state.data = []; state.save.mockReset().mockResolvedValue({}); state.pending = false; state.edit = true; });
afterEach(cleanup);
const scheda = (persona: Partial<HrProfilo> = {}) => <ContrattoPersonaSection companyId="c" profiloId="p" persona={persona} />;
const dati = (ccnl: string) => ({ ccnl, versioneCcnl: '1', qualifica: 'operaio', livello: '2', minutiSettimana: [0, 480, 480, 480, 480, 480, 0], integrativoTerritoriale: null as string | null, eccezioni: {} });

it('parte da quello che la scheda sa già e chiede solo ciò che manca', async () => {
  render(scheda({ ccnl: 'Edilizia Industria', livello_ccnl: '3', ore_giornaliere: 8, giorni_lavorativi: ['Lun', 'Ven'] }));
  expect(screen.getByText('Edilizia Industria · livello 3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Completa' }));
  expect(screen.getByLabelText(/Lunedì/)).toHaveValue(8);
  fireEvent.click(screen.getByRole('button', { name: 'Salva contratto' }));
  expect(state.save).not.toHaveBeenCalled(); // manca la qualifica
  await scegliNelMenu('Qualifica', 'Operaio');
  fireEvent.change(screen.getByLabelText('Vale dal'), { target: { value: '2027-01-01' } });
  fireEvent.change(screen.getByLabelText(/Venerdì/), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salva contratto' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0][0]).toMatchObject({ dal: '2027-01-01', attesa: 0, dati: { ccnl: 'Edilizia Industria', livello: '3', qualifica: 'operaio', versioneCcnl: 'Non indicata', minutiSettimana: [0, 480, 0, 0, 0, 240, 0] } });
});
it('un contratto futuro non passa per quello di oggi', () => {
  state.data = [{ id: 'f', profilo_id: 'p', revisione: 2, valido_dal: '2099-01-01', dati: dati('Futuro') }, { id: 'v', profilo_id: 'p', revisione: 1, valido_dal: '2020-01-01', dati: dati('Attuale') }];
  render(scheda());
  expect(screen.getByText('Attuale · Operaio · livello 2')).toBeInTheDocument();
  expect(screen.getByText(/cambia: Futuro/)).toBeInTheDocument();
  expect(screen.getByText(/40 ore a settimana/)).toBeInTheDocument();
});
it('durante il salvataggio non si modifica e chi legge soltanto non apre il modulo', () => {
  const view = render(scheda());
  fireEvent.click(screen.getByRole('button', { name: 'Inserisci' }));
  state.pending = true; view.rerender(scheda());
  expect(screen.getByLabelText('Contratto collettivo')).toBeDisabled();
  cleanup(); state.pending = false; state.edit = false;
  render(scheda());
  expect(screen.getByRole('button', { name: 'Inserisci' })).toBeDisabled();
});

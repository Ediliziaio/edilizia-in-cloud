import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { progressioneIniziale } from '@/lib/preventivi/progressioneVoce';
import type { usePrezzoDiZona } from '@/hooks/usePrezzoDiZona';
const permissions = vi.hoisted(() => ({ costs: true }));
vi.mock('@/components/preventivatore/usePuoVedereImpresa', () => ({ usePuoVedereImpresa: () => permissions.costs }));
vi.mock('@/hooks/useCodiciPrezzarioListino', () => ({ useCodiciPrezzarioListino: () => ({}) }));
vi.mock('@/hooks/usePrezzoDiZona', () => ({ usePrezzoDiZona: (): ReturnType<typeof usePrezzoDiZona> => ({ confronti: [], riepilogo: null, regione: null, fonteLabel: null, isLoading: false, indisponibile: 'regione-mancante' }) }));
vi.mock('@/components/prezzario/PrezzoDiZonaRiepilogo', () => ({ PrezzoDiZonaRiepilogo: (): null => null }));
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ intlCampo: () => 'it-IT', useT: () => (text: string, values?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (original, key) => values?.[key] === undefined ? original : String(values[key])) }));
vi.mock('@/components/bagni/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/tetti/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/climatizzazione/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/elettrico/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/termoidraulico/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/pavimenti/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/piscine/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
vi.mock('@/components/ristrutturazione/ComputoEditor/AddVocePicker', () => ({ default: (): null => null }));
const modules = [
 ['bagni', () => import('@/components/bagni/ComputoEditor/ComputoEditor')],
 ['tetti', () => import('@/components/tetti/ComputoEditor/ComputoEditor')],
 ['climatizzazione', () => import('@/components/climatizzazione/ComputoEditor/ComputoEditor')],
 ['elettrico', () => import('@/components/elettrico/ComputoEditor/ComputoEditor')],
 ['termoidraulico', () => import('@/components/termoidraulico/ComputoEditor/ComputoEditor')],
 ['pavimenti', () => import('@/components/pavimenti/ComputoEditor/ComputoEditor')],
 ['piscine', () => import('@/components/piscine/ComputoEditor/ComputoEditor')],
 ['ristrutturazione', () => import('@/components/ristrutturazione/ComputoEditor/ComputoEditor')],
] as const;
type Editor = ComponentType<{ value: unknown[]; onChange: (rows: unknown[]) => void; progettoId: string; companyId: string }>;
const editors = await Promise.all(modules.map(async ([name, load]) => [name, (await load()).default as Editor] as const));
const row = { id: 'row', analisi_riga_id: 'stable', progetto_id: 'p', company_id: 'c', capitolo_nome: 'Opere', descrizione: 'Finitura', unita_misura: 'mq', quantita: null as number | null, prezzo_unitario: null as number | null, costo_materiali: null as number | null, costo_manodopera: null as number | null, sconto_pct: 0, ordine: 0, importo: 0, margine_eur: 0, margine_pct: 0, progressione_dati: progressioneIniziale({ quantita: null, vendita: null, costo: null, materiale: '' }) };
afterEach(cleanup);
beforeEach(() => { permissions.costs = true; HTMLElement.prototype.scrollIntoView = vi.fn(); });

describe.each(editors)('completamento reale %s', (_name, Editor) => {
 it('apre il capitolo chiuso e punta prezzo, quantità, materiale e costo senza modificare le righe', async () => {
  const onChange = vi.fn();
  const client = new QueryClient();
  const ui = () => <QueryClientProvider client={client}><TooltipProvider><Editor value={[row]} onChange={onChange} progettoId="p" companyId="c" /></TooltipProvider></QueryClientProvider>;
  const view = render(ui());
  for (const [field, role, label] of [['vendita', 'spinbutton', 'Prezzo Finitura'], ['quantita', 'spinbutton', 'Quantità Finitura'], ['materiale', 'combobox', 'Materiale o soluzione · Stato'], ['costo', 'combobox', 'Costo aziendale · Stato']] as const) {
   fireEvent.click(screen.getByRole('button', { name: 'Comprimi capitolo' }));
   expect(screen.queryByRole('textbox', { name: 'Descrizione lavorazione' })).toBeNull();
   fireEvent.click(screen.getByRole('button', { name: /Da completare/ }));
   const panel = await screen.findByRole('dialog', { name: 'Da completare' });
   fireEvent.change(within(panel).getByRole('combobox', { name: 'Campo' }), { target: { value: field } });
   fireEvent.click(within(panel).getByRole('button', { name: 'Completa il dato' }));
   await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Da completare' })).toBeNull());
   await waitFor(() => expect(screen.getByRole(role === "spinbutton" && _name !== "ristrutturazione" ? "textbox" : role, { name: label })).toHaveFocus());
   expect(screen.getByRole('button', { name: 'Comprimi capitolo' })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Comprimi capitolo' }));
  view.rerender(ui());
  expect(screen.getByRole('button', { name: 'Espandi capitolo' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Descrizione lavorazione' })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
 });
 it('non offre i campi costo senza permesso', async () => {
  permissions.costs = false;
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider><Editor value={[row]} onChange={vi.fn()} progettoId="p" companyId="c" /></TooltipProvider></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: /Da completare/ }));
  const panel = await screen.findByRole('dialog', { name: 'Da completare' });
  expect(within(panel).queryByRole('option', { name: 'Costo aziendale' })).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Chiudi' }));
  fireEvent.click(screen.getByRole('button', { name: _name === 'ristrutturazione' ? 'Dettagli' : 'Apri dettagli' }));
  expect(screen.queryByRole('combobox', { name: 'Costo aziendale · Stato' })).toBeNull();
 });
});

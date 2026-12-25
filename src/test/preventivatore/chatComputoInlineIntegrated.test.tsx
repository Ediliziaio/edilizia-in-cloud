import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteChatRequest, QuoteChatResult } from '../../../supabase/functions/_shared/quoteConversation';
import { bozzaVuota, calcolaVoce, misuraVuota, voceVuota, type BozzaComputo, type VoceEditor } from '@/lib/computo/editorNativo';
import ComputoSilvioAi from '@/components/computo/ComputoSilvioAi';
import { progressioneIniziale } from '@/lib/preventivi/progressioneVoce';
import type { WizardAiSnapshot } from '@/lib/preventivi/wizardAiMemory';

const state = vi.hoisted(() => ({ call: vi.fn(), load: vi.fn(), save: vi.fn(), remove: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: 'd2000000-0000-4000-a000-000000000002', name: 'Demo' }, user: { id: 'owner' } }) }));
vi.mock('@/lib/preventivi/wizardQuoteTransport', () => ({ createWizardQuoteChatTransport: () => state.call }));
vi.mock('@/lib/preventivi/wizardAiMemory', () => ({ createWizardAiMemory: () => ({ load: state.load, save: state.save, remove: state.remove }) }));
vi.mock('@/lib/prezzario/queries', () => ({ usePrezzarioFonti: () => ({ data: [] as unknown[], isFetching: false, error: null as null, refetch: vi.fn() }) }));
const companyId = 'd2000000-0000-4000-a000-000000000002';
const draftId = 'c2000000-0000-4000-a000-000000000005';
const bagno = 'Crea un computo metrico per un bagno con tre lavorazioni: demolizione pavimento 6 mq a 25 euro/mq; posa pavimento 6 mq a 80 euro/mq; rivestimento pareti 20 mq a 75 euro/mq.';
function reply(r: QuoteChatRequest, incomplete: boolean): QuoteChatResult {
  const proposals: QuoteChatResult["turn"]["proposals"] = incomplete
    ? [{ id: 'paint', title: 'Tinteggiatura esterna', description: 'Facciata', quantity: 120, unit: 'mq', quantityBasis: '120mq dichiarati', referenceId: null },
      { id: 'repair', title: 'Ripristino intonaco', description: 'Quantità da misurare', quantity: null, unit: 'mq', quantityBasis: 'Da misurare', referenceId: null }]
    : [{ id: 'demolition', title: 'Demolizione pavimento', description: 'Demolizione bagno', quantity: 6, unit: 'mq', quantityBasis: 'Misura dichiarata', referenceId: null, userPrice: { amount: 25, quote: 'demolizione pavimento 6 mq a 25 euro/mq' } },
      { id: 'floor', title: 'Posa pavimento', description: 'Posa bagno', quantity: 6, unit: 'mq', quantityBasis: 'Misura dichiarata', referenceId: null, userPrice: { amount: 80, quote: 'posa pavimento 6 mq a 80 euro/mq' } },
      { id: 'walls', title: 'Rivestimento pareti', description: 'Pareti bagno', quantity: 20, unit: 'mq', quantityBasis: 'Misura dichiarata', referenceId: null, userPrice: { amount: 75, quote: 'rivestimento pareti 20 mq a 75 euro/mq' } }];
  return { version: 1, turnId: r.turnId, revision: r.revision, model: 'test', simulated: false, references: [], turn: { version: 1, title: 'Computo di prova', message: 'Ho preparato le lavorazioni richieste.', questions: [], warnings: [], searches: [], proposals } };
}
beforeEach(() => {
  state.load.mockReset().mockResolvedValue(null);
  state.save.mockReset().mockImplementation(async (_scope, revision) => ({ revision: revision == null ? 1 : Number(revision) + 1 }));
  state.remove.mockReset(); state.call.mockReset();
});
afterEach(cleanup);
describe('Chat principale → revisione nativa con workspace reale', () => {
  it('ripristina il prezzo originale del computo senza creare modifiche o valorizzare righe incomplete', async () => {
    const bozza: BozzaComputo = { ...bozzaVuota(), voci: [
      { ...voceVuota(), id: 'existing-window', descrizione: 'Sostituzione finestre', capitolo: 'Serramenti', quantita: '2', unita: 'cad', prezzo: '300', progressione_dati: progressioneIniziale({quantita:2,vendita:300,materiale:'PVC'}), provenienza_prezzo: {version:1,origin:'supplier',reference:null,acquiredAt:null,manualOverride:false,basis:'Offerta serramentista confermata'} },
      { ...voceVuota(), id: 'existing-incomplete', descrizione: 'Voce da rilevare', capitolo: 'Finiture', quantita: '', unita: 'mq', prezzo: '' },
    ] };
    const before = structuredClone(bozza), apply = vi.fn();
    render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={bozza} open presentation="main-chat"
      onApply={apply} onOpenChange={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test-reset" />);
    const table = await screen.findByRole('table', { name: 'Lavorazioni del computo' }, { timeout: 30000 });
    const save = screen.getByRole('button', { name: 'Rivedi e salva' });
    expect(save).toBeDisabled();
    fireEvent.click(within(table).getByRole('button', { name: /^Sostituzione finestre/ }));
    const price = screen.getByRole('spinbutton', { name: 'Prezzo voce 1' });
    expect(price).toHaveValue(300);
    fireEvent.change(price, { target: { value: '310' } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Ripristina voce 1' }));
    expect(price).toHaveValue(300); expect(save).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annulla ultima modifica' }));
    expect(price).toHaveValue(310); expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ripristina voce 1' }));
    fireEvent.click(within(table).getByRole('button', { name: /^Voce da rilevare/ }));
    expect(screen.getByRole('spinbutton', { name: 'Prezzo voce 2' })).toHaveValue(null);
    expect(screen.getByRole('spinbutton', { name: 'Quantità voce 2' })).toHaveValue(null);
    expect(save).toBeDisabled(); expect(bozza).toEqual(before);
    await waitFor(() => {
      const saved = state.save.mock.calls.at(-1)?.[3] as WizardAiSnapshot | undefined;
      expect(saved?.snapshot.document.lines[0]).toMatchObject({price:300,quantity:2,unit:'cad',included:true,provenienza_prezzo:before.voci[0].provenienza_prezzo,progressione_dati:before.voci[0].progressione_dati});
    });
    expect(state.call).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled();
  });
  it.each([
    { title: 'Preventivo in composizione', expected: 'Rinnovo bagno QA UX' },
    { title: 'Capitolato Rossi', expected: undefined },
  ])('usa il titolo AI solo quando il nuovo documento è ancora generico: $title', async ({ title, expected }) => {
    state.call.mockImplementation(async (r: QuoteChatRequest) => {
      const result = reply(r, false);
      return { ...result, turn: { ...result.turn, title: 'Rinnovo bagno QA UX' } };
    });
    const apply = vi.fn();
    render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={{...bozzaVuota(),titolo:title}} open presentation="main-chat" autoStart initialInput={bagno}
      onApply={apply} onOpenChange={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test-title" />);
    await screen.findByRole('region', { name: 'Lavorazioni preparate da Silvio' }, {timeout:30000});
    fireEvent.click(screen.getByRole('button', { name: 'Usa queste lavorazioni' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rivedi e salva' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salva preventivo' }));
    await waitFor(() => expect(apply).toHaveBeenCalledOnce());
    expect(apply.mock.calls[0][1]).toBe(expected);
  });
  it.each([false, true])('trasferisce le proposte al riepilogo e salva senza uscire (dati incompleti: %s)', async incomplete => {
    state.call.mockImplementation(async (r: QuoteChatRequest) => reply(r, incomplete));
    const apply = vi.fn(), close = vi.fn();
    render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={bozzaVuota()} open presentation="main-chat" autoStart
      initialInput={incomplete ? 'Crea un computo per facciata: tinteggiatura esterna 120 mq con prezzo da definire; ripristino intonaco con quantità da misurare e prezzo da definire.' : bagno}
      onApply={apply} onOpenChange={close} renderPdf={async () => 'blob:test'} chiavePdf="test" />);
    await screen.findByRole('region', { name: 'Lavorazioni preparate da Silvio' }, { timeout: 30000 });
    expect(state.call).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Usa queste lavorazioni' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rivedi e salva' })).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Usa queste lavorazioni' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rivedi e salva' }));
    const review = screen.getByRole('region', { name: 'Riepilogo modifiche prima di applicare' });
    expect(within(review).getAllByRole('textbox', { name: /^Capitolo di/ })).toHaveLength(incomplete ? 2 : 3);
    // Una correzione fatta nel riepilogo entra nella bozza vera e arriva nel salvataggio immediato.
    if (!incomplete) fireEvent.change(within(review).getByRole('spinbutton', { name: 'Prezzo voce 1' }), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva preventivo' }));
    await waitFor(() => expect(apply).toHaveBeenCalledOnce());
    const rows = apply.mock.calls[0][0] as VoceEditor[];
    if (incomplete) {
      expect(rows.map(r => r.prezzo)).toEqual(['', '']); expect(rows.map(r => r.quantita)).toEqual(['120', '']);
    } else {
      expect(rows).toHaveLength(3);
      expect(rows[0].prezzo).toBe('1000');
      // 2130 € con la prima voce a 25 €/mq; a 1000 €/mq per 6 mq diventano 7980.
      expect(rows.reduce((sum, r) => sum + (calcolaVoce(r).importo ?? 0), 0)).toBe(7980);
    }
    expect(close).not.toHaveBeenCalled();
  });
});

it('la voce misurata ha il suo importo e, cambiato il prezzo, torna con le misure e resta nel totale', async () => {
  const misurata: VoceEditor = { ...voceVuota(), id: 'misurata', capitolo: 'Opere murarie', descrizione: 'Ripresa intonaco', unita: 'mq', prezzo: '10',
    misure: [{ ...misuraVuota(), descrizione: 'Parete nord', formula: '2*3' }] };
  const apply = vi.fn();
  render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={{ ...bozzaVuota(), voci: [misurata] }} open presentation="main-chat"
    onApply={apply} onOpenChange={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test-misure" />);
  const table = await screen.findByRole('table', { name: 'Lavorazioni del computo' }, { timeout: 30000 });
  // Fino al 25/12/2026 qui c'era «—»: la quantità stava solo nelle righe di misura.
  expect(within(table).getAllByText(/60,00/).length).toBeGreaterThan(0);
  fireEvent.click(within(table).getByRole('button', { name: /^Ripresa intonaco/ }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Prezzo voce 1' }), { target: { value: '20' } });
  const save = screen.getByRole('button', { name: 'Rivedi e salva' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  fireEvent.click(await screen.findByRole('button', { name: 'Salva preventivo' }));
  await waitFor(() => expect(apply).toHaveBeenCalled());
  const tornata = (apply.mock.calls[0][0] as VoceEditor[])[0];
  expect(tornata.misure).toEqual(misurata.misure);
  expect(calcolaVoce(tornata)).toMatchObject({ quantita: 6, importo: 120 });
}, 120000);

it('la voce in detrazione non manca di niente, si sottrae dal capitolo e torna con il suo segno', async () => {
  const base = { ...voceVuota(), capitolo: 'Opere murarie', unita: 'mq', prezzo: '10' };
  const voci: VoceEditor[] = [
    { ...base, id: 'intonaco', descrizione: 'Intonaco pareti', quantita: '20' },
    { ...base, id: 'vani', descrizione: 'Vani finestra', detrazione: true, misure: [{ ...misuraVuota(), descrizione: 'Finestre', formula: '2*3' }] },
    { ...base, id: 'nicchia', descrizione: 'Nicchia', detrazione: true, quantita: '1' },
    { ...base, id: 'altro', capitolo: 'Finiture', descrizione: 'Pittura', quantita: '5' },
  ];
  const apply = vi.fn();
  render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={{ ...bozzaVuota(), voci }} open presentation="main-chat"
    onApply={apply} onOpenChange={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test-detrazioni" />);
  const table = await screen.findByRole('table', { name: 'Lavorazioni del computo' }, { timeout: 30000 });
  expect(screen.queryByText(/dat[oi] mancant/)).toBeNull();
  expect(screen.queryByText('Fuori dal totale')).toBeNull();
  expect(within(table).getByRole('row', { name: /^Opere murarie/ }).textContent).toMatch(/130,00/);
  expect(screen.getByLabelText('Importo netto voce 2').textContent).toMatch(/^-60,00/);
  fireEvent.click(within(table).getByRole('button', { name: /^Vani finestra/ }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantità voce 2' }), { target: { value: '8' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Prezzo voce 3' }), { target: { value: '30' } });
  expect(within(table).getByRole('row', { name: /^Opere murarie/ }).textContent).toMatch(/90,00/);
  const save = screen.getByRole('button', { name: 'Rivedi e salva' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  fireEvent.click(await screen.findByRole('button', { name: 'Salva preventivo' }));
  await waitFor(() => expect(apply).toHaveBeenCalled());
  const tornate = apply.mock.calls[0][0] as VoceEditor[];
  expect(tornate.map(v => [v.detrazione, calcolaVoce(v).quantita, calcolaVoce(v).importo])).toEqual([[false, 20, 200], [true, -8, -80], [true, -1, -30], [false, 5, 50]]);
  // Le bozze salvate e il server rifiutano le quantità negative: nella chat restano senza segno.
  const salvata = state.save.mock.calls.at(-1)?.[3] as WizardAiSnapshot | undefined;
  for (const linea of salvata?.snapshot.document.lines ?? []) expect(linea.quantity).toBeGreaterThan(0);
}, 120000);

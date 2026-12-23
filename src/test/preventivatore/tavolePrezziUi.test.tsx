import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MisuraTavola, TavolaTecnica } from '@/lib/preventivi/tavoleTecniche';
const FONTE = 'd2b340f0-5fac-5c1b-a53e-9e1cd60cd899';
vi.mock('@/lib/prezzario/queries', () => ({ usePrezzarioFonti: () => ({ data: [{ id: 'd2b340f0-5fac-5c1b-a53e-9e1cd60cd899', nome: 'Prezzario Campania 2026', regione: 'Campania', anno: 2026, versione: '2026', stato: 'pubblicato' }], isFetching: false, error: null as Error | null }) }));
vi.mock('@/lib/preventivi/leggiTavolaPdf', () => ({ leggiTavolePdf: vi.fn() }));
vi.mock('@/lib/preventivi/quoteLocalCatalogue', async originale => ({ ...await originale<typeof import('@/lib/preventivi/quoteLocalCatalogue')>(), readLocalQuoteCatalogue: vi.fn(), cercaVociPareti: vi.fn() }));
import { leggiTavolePdf } from '@/lib/preventivi/leggiTavolaPdf';
import { cercaVociPareti, readLocalQuoteCatalogue } from '@/lib/preventivi/quoteLocalCatalogue';
import { QUOTE_LISTINO_SOURCES } from '../../../supabase/functions/_shared/quoteListinoSource';
import { CAMPANIA_2026 } from '../logic/_campania2026';
import { QuoteComputoLines, type EditableQuoteLine } from '@/components/quotes/dev/QuoteLineEditor';
import { baseDalPrezzario } from '@/lib/preventivi/quoteProposalReview';
import { emptyChatDocument, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyQuoteProject } from '@/lib/preventivi/quoteProject';
import Workspace from '@/components/quotes/dev/QuoteAssistedWorkspace';

const tipo = (codice: string, descrizione: string, codiciPrezzo: string[]) => ({ codice, descrizione, codiciPrezzo, spessoreCm: null as number | null, altezzaCm: null as number | null, sigla: null as string | null });
const tavola: TavolaTecnica = { version: 1, id: 'e'.repeat(64), name: 'controsoffitti.pdf', size: 10, page: 1, titolo: 'ABACO DEI CONTROSOFFITTI', scala: 50, scalaDa: 'barra', locali: [], avvisi: [],
  tipi: [tipo('CON 01', 'controsoffitto continuo in lastre di cartongesso', ['CAM25_E17.010.020.A']), tipo('CON 04', 'controsoffitto continuo in calcio silicato', ['ANP.ARC.030'])],
  misure: ['CON 01', 'CON 04'].map((codice): MisuraTavola => ({ tipi: [codice], metri: null, metriTratteggiati: null, mq: 20, pezzi: null, approssimato: false })) };
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); vi.mocked(leggiTavolePdf).mockResolvedValue([tavola]); vi.mocked(cercaVociPareti).mockResolvedValue([]); });
afterEach(() => { cleanup(); vi.mocked(readLocalQuoteCatalogue).mockReset(); vi.mocked(cercaVociPareti).mockReset(); });
function apri(fonte = FONTE, conTabella = false) {
  const documenti: ChatDocument[] = [], transport = vi.fn();
  render(<Workspace companyId="d2000000-0000-4000-a000-000000000002" onBack={vi.fn()} simulated={false} transport={transport} embedded={{ title: 'Prova', document: emptyChatDocument(), project: emptyQuoteProject(), preferredSourceId: fonte, fixedSourceId: QUOTE_LISTINO_SOURCES.ristrutturazione.id, onChange: d => { documenti.push(d); }, preview: () => null, ...(conTabella ? { proposedWork: [] } : {}) }} />);
  fireEvent.change(screen.getByLabelText('File planimetria'), { target: { files: [new File(['%PDF-1.7'], 'controsoffitti.pdf', { type: 'application/pdf' })] } });
  return { documenti, transport };
}
const prepara = async () => fireEvent.click(await screen.findByRole('button', { name: 'Prepara le voci' }));

it('mette il prezzo del prezzario scelto dove il codice c’è e dice quali restano senza', async () => {
  vi.mocked(readLocalQuoteCatalogue).mockResolvedValue({ references: [{ id: 'b0000000-0000-4000-a000-000000000044', sourceId: FONTE, code: 'CAM26_E17.010.020.A', description: 'Controsoffitto continuo in lastre di cartongesso', unit: 'mq', price: 44, sourceName: 'Prezzario Campania 2026', edition: '2026' }] } as never);
  const { documenti, transport } = apri(); await prepara();
  await waitFor(() => expect(document.body.textContent).toMatch(/Prezzi dal «Prezzario Campania 2026»/));
  const scheda = screen.getByRole('region', { name: 'Voci dalle tavole' });
  expect(scheda).toHaveTextContent('2 voci preparate'); expect(within(scheda).getByRole('button', { name: /1 col codice del progetto/ })).toHaveTextContent(/un’altra edizione/); expect(within(scheda).getByRole('button', { name: /1 senza prezzo/ })).toBeInTheDocument();
  expect(within(scheda).queryByRole('button', { name: /da confermare/ })).not.toBeInTheDocument();
  await waitFor(() => expect(documenti.at(-1)!.lines.map(l => [l.quantity, l.price])).toEqual([[20, 44], [20, null]]));
  expect(vi.mocked(readLocalQuoteCatalogue).mock.calls[0].slice(0, 2)).toEqual([FONTE, ['CAM26_E17.010.020.A']]); expect(transport).not.toHaveBeenCalled();
});
it('se il prezzario non risponde le voci restano, senza prezzi inventati', async () => {
  vi.mocked(readLocalQuoteCatalogue).mockRejectedValue(new Error('rete'));
  const { documenti } = apri(); await prepara();
  await waitFor(() => expect(document.body.textContent).toMatch(/Non sono riuscito a leggere il prezzario/));
  await waitFor(() => expect(documenti.at(-1)!.lines.map(l => l.price)).toEqual([null, null]));
});
it('premere due volte non raddoppia le voci', async () => {
  vi.mocked(readLocalQuoteCatalogue).mockResolvedValue({ references: [] } as never);
  const { documenti } = apri(); await prepara();
  await waitFor(() => expect(documenti.at(-1)!.lines).toHaveLength(2));
  fireEvent.click(await screen.findByRole('button', { name: 'Aggiorna le voci', hidden: true }));
  // La scheda è una sola, l'ultima: il messaggio di prima resta come una riga.
  await waitFor(() => expect(document.body.textContent).toMatch(/Ho preparato 2 voci/)); expect(screen.getAllByRole('region', { name: 'Voci dalle tavole' })).toHaveLength(1); expect(documenti.at(-1)!.lines).toHaveLength(2);
});
const scegliCampania = async () => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Silvio · Fonte prezzi' })); fireEvent.click(await screen.findByRole('option', { name: 'Prezzario regionale' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Silvio · Regione' })); fireEvent.click(await screen.findByRole('option', { name: 'Campania' }));
};
it('scegliere la Campania dopo aver preparato le voci mette i prezzi da solo, pareti comprese', async () => {
  vi.mocked(leggiTavolePdf).mockResolvedValue([{ ...tavola, tipi: [...tavola.tipi, tipo('PAR 01', 'parete divisoria (E.I. 60) con doppia lastra di cartongesso standard su ambo i lati; spessore 12,5 cm.', ['ANP.ARC.001'])], misure: [...tavola.misure, { tipi: ['PAR 01'], metri: null, metriTratteggiati: null, mq: 10, pezzi: null, approssimato: false }] }]);
  vi.mocked(readLocalQuoteCatalogue).mockResolvedValue({ references: CAMPANIA_2026.filter(v => v.code === 'CAM26_E17.010.020.A').map(v => ({ ...v, sourceId: FONTE })) } as never);
  vi.mocked(cercaVociPareti).mockResolvedValue(CAMPANIA_2026.map(v => ({ ...v, sourceId: FONTE })));
  const { documenti, transport } = apri(QUOTE_LISTINO_SOURCES.ristrutturazione.id); await prepara();
  await waitFor(() => expect(document.body.textContent).toMatch(/scegli in alto a destra il prezzario/)); expect(readLocalQuoteCatalogue).not.toHaveBeenCalled();
  await scegliCampania();
  await waitFor(() => expect(screen.getByRole('button', { name: /1 da confermare/ })).toBeInTheDocument());
  await waitFor(() => expect(Object.fromEntries(documenti.at(-1)!.lines.map(l => [l.title.slice(0, 6), l.price]))).toEqual({ 'CON 01': 44.54, 'CON 04': null, 'PAR 01': 52.17 }));
  expect(vi.mocked(cercaVociPareti).mock.calls[0][0]).toBe(FONTE); expect(transport).not.toHaveBeenCalled();
});
it('senza tavole scegliere il prezzario non cerca niente', async () => {
  render(<Workspace companyId="d2000000-0000-4000-a000-000000000002" onBack={vi.fn()} simulated={false} transport={vi.fn()} embedded={{ title: 'Prova', document: emptyChatDocument(), project: emptyQuoteProject(), preferredSourceId: QUOTE_LISTINO_SOURCES.ristrutturazione.id, fixedSourceId: QUOTE_LISTINO_SOURCES.ristrutturazione.id, onChange: vi.fn(), preview: () => null }} />);
  await scegliCampania(); expect(screen.getByRole('combobox', { name: 'Silvio · Edizione' })).toHaveTextContent('2026'); expect(readLocalQuoteCatalogue).not.toHaveBeenCalled(); expect(cercaVociPareti).not.toHaveBeenCalled();
});
it('la riga dice da quali codici viene il prezzo e, aperta, mostra il conto una volta sola', () => {
  const original: ChatDocument['lines'][number]['original'] = { id: 'tav_par_01', title: 'PAR 01 · parete divisoria', description: 'Doppia lastra', quantity: 10, unit: 'm²', quantityBasis: 'Misurata sulla tavola', referenceId: null };
  const basis = baseDalPrezzario('Prezzario Campania 2026', ['CAM26_E22.010.010.B'], 'parete a doppia lastra 52,17 = 52,17 €/m²', 'il progetto usa il suo prezzo ANP.ARC.001, che può essere diverso');
  const doc: ChatDocument = { ...emptyChatDocument(), lines: [{ ...original, original, reference: null, manual: false, included: false, price: 52.17, pricing: { origin: 'ai-estimate', basis } }] };
  const { container } = render(<QuoteComputoLines document={doc} original={doc} rows={doc.lines.map((l): EditableQuoteLine => ({ ...l, issue: null, reference: '' }))} changes={[]} onPatch={vi.fn()} onReset={vi.fn()} onConfermaPrezzo={vi.fn()} />);
  expect(container.querySelector('.quote-computo-line-source')!.textContent).toBe('CAM26_E22.010.010.B · Prezzario Campania 2026');
  fireEvent.click(screen.getByRole('button', { name: /PAR 01/ }));
  const dettaglio = container.querySelector('.quote-computo-line-detail')!.textContent!;
  expect(dettaglio.match(/[Dd]al prezzario/g)).toHaveLength(1); expect(dettaglio).toContain('ANP.ARC.001'); expect(dettaglio).toContain('Misurata sulla tavola'); expect(screen.getByRole('button', { name: 'Conferma prezzo' })).toBeInTheDocument();
});
it('toccare un gruppo nella scheda mostra solo quelle voci in tabella, e si torna a tutte', async () => {
  vi.mocked(readLocalQuoteCatalogue).mockResolvedValue({ references: [{ id: 'b0000000-0000-4000-a000-000000000044', sourceId: FONTE, code: 'CAM26_E17.010.020.A', description: 'Controsoffitto continuo in lastre di cartongesso', unit: 'mq', price: 44, sourceName: 'Prezzario Campania 2026', edition: '2026' }] } as never);
  apri(FONTE, true); await prepara();
  fireEvent.click(await screen.findByRole('button', { name: /1 senza prezzo/ }));
  const tabella = screen.getByRole('table', { name: 'Lavorazioni del computo' });
  expect(tabella).toHaveTextContent('CON 04'); expect(tabella).not.toHaveTextContent('CON 01');
  // Scrivere il prezzo non fa sparire la riga da sotto le dita.
  fireEvent.change(within(tabella).getByRole('spinbutton', { name: /Prezzo voce/ }), { target: { value: '80' } });
  expect(tabella).toHaveTextContent('CON 04'); // Finestra stretta: la chat sta sotto l'altra linguetta, ma la scheda si aggiorna lo stesso.
  expect(screen.queryByRole('button', { name: /senza prezzo.*Scrivi/, hidden: true })).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: /1 col prezzo tuo/, hidden: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Mostra tutte le voci/ }));
  expect(screen.getByRole('table', { name: 'Lavorazioni del computo' })).toHaveTextContent('CON 01');
});
it.each([['telefono', 390], ['computer', 1440]] as const)('dei dati mancanti avvisa un punto solo alla volta (%s)', async (_dove, larghezza) => {
  const prima = window.innerWidth; window.innerWidth = larghezza;
  try {
    vi.mocked(readLocalQuoteCatalogue).mockResolvedValue({ references: [] } as never);
    apri(FONTE, true); await prepara();
    // Appena pronta parla la scheda: sotto non si ripete la stessa cosa.
    await screen.findByRole('button', { name: /2 senza prezzo/ });
    const barra = () => screen.queryByRole('button', { name: /^Da completare ·/ }), totale = () => screen.queryByRole('button', { name: /^\d+ dat[oi] mancant/ });
    expect(barra()).toBeNull(); expect(totale()).toBeNull();
    // La conversazione va avanti e la scheda resta indietro: finché le voci non sono usate, l'avviso è in chat.
    const scrivi = screen.getByRole('textbox', { name: 'Messaggio all’assistente preventivi' });
    fireEvent.change(scrivi, { target: { value: 'Mostra riferimenti' } }); fireEvent.keyDown(scrivi, { key: 'Enter' });
    await waitFor(() => expect(barra()).not.toBeNull()); expect(totale()).toBeNull();
    if (larghezza < 1000) return;
    // Usate le voci, l'avviso sta accanto al totale e in chat sparisce.
    fireEvent.click(screen.getByRole('button', { name: 'Usa queste lavorazioni' }));
    await waitFor(() => expect(totale()).not.toBeNull()); expect(barra()).toBeNull();
  } finally { window.innerWidth = prima; }
});

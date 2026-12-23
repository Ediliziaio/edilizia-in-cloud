import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RiepilogoModificheSilvio } from '@/components/quotes/RiepilogoModificheSilvio';
import { QuoteComputoLines } from '@/components/quotes/dev/QuoteLineEditor';
import { QuoteMissingDataPanel } from '@/components/quotes/dev/QuoteMissingDataPanel';
import { quoteMissingData } from '@/lib/preventivi/quoteMissingData';
import { chatLineIssue, patchChatLine, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { computoChatDocument, reconcileComputoDraft, type NativeComputoRow } from '@/lib/preventivi/wizardAiDraft';
import { confermaPrezziIndicativi, contaDatiDaCompletare, messaggioAperturaComputo, origineVoceComputo, sommaVociComputo, statiVociComputo, type TotaliComputo } from '@/lib/preventivi/riepilogoVociSilvio';

afterEach(cleanup);
const STIMA = 'Stima AI indicativa, non prezzario verificato. Base: prova.';
const riga = (id: string, altro: Partial<NativeComputoRow> = {}): NativeComputoRow => ({
  id, company_id: 'demo', progetto_id: 'bozza', capitolo_nome: 'Opere edili', descrizione: `Lavorazione ${id}`, unita_misura: 'mq', quantita: 2, prezzo_unitario: 100,
  costo_materiali: 0, costo_manodopera: 0, sconto_pct: 0, importo: 200, margine_eur: 0, margine_pct: 0, listino_voce_id: null, ordine: 0, ...altro,
});
const righe = () => [riga('a', { fonte: STIMA }), riga('b', { fonte: STIMA, prezzo_unitario: 50.5, importo: 101 }), riga('c')];
const identita = { companyId: 'demo', projectId: 'bozza' };

describe('riepilogo delle voci nella finestra Silvio AI', () => {
  it('dice da dove viene ogni prezzo: listino, preventivo già fatto, stima', () => {
    const base = computoChatDocument([riga('a')], 'Prova').lines[0];
    const listino = { id: 'a0000000-0000-4000-a000-000000000001', sourceId: '00000000-0000-4000-b000-000000000007', code: 'D-1', description: 'Demolizione', unit: 'mq', price: 100, sourceName: 'Listino aziendale · Ristrutturazione' };
    expect(origineVoceComputo({ ...base, reference: listino })).toEqual({ tipo: 'listino' });
    expect(origineVoceComputo({ ...base, price: 90, reference: listino })).toBeNull();
    expect(origineVoceComputo({ ...base, reference: { ...listino, sourceId: '9b9bb854-9317-43b0-bab1-d3b706bc4993' } })).toBeNull();
    expect(origineVoceComputo({ ...base, pricing: { origin: 'company', basis: 'Storico preventivo del 07/12/2026: «Demolizione», 100,00 €/mq.' } })).toEqual({ tipo: 'storico', data: '07/12/2026' });
    expect(origineVoceComputo({ ...base, pricing: { origin: 'company', basis: 'Storico preventivo Bagno Rossi · 12' } })).toEqual({ tipo: 'storico' });
    expect(origineVoceComputo({ ...base, pricing: { origin: 'ai-estimate', basis: 'x' } })).toEqual({ tipo: 'stima' });
    expect(origineVoceComputo(base)).toBeNull();
  });
  it('distingue i prezzi indicativi dai dati che mancano', () => {
    const doc = computoChatDocument(righe(), 'Prova');
    const senzaQuantita: ChatDocument = { ...doc, lines: doc.lines.map(line => line.id === 'c' ? { ...line, quantity: null } : line) };
    const missing = quoteMissingData(senzaQuantita, true);
    expect(contaDatiDaCompletare(senzaQuantita, missing)).toEqual({ prezzi: 2, dati: 1 });
    expect([...statiVociComputo(senzaQuantita, missing)]).toEqual([['a', 'prezzo'], ['b', 'prezzo'], ['c', 'dati']]);
    expect(sommaVociComputo(senzaQuantita.lines)).toEqual({ netto: 301, senzaImporto: 1, indicativi: 2 });
  });

  it('conferma i prezzi indicativi in una modifica sola senza cambiare gli importi', () => {
    const doc = computoChatDocument(righe(), 'Prova');
    const dopo = confermaPrezziIndicativi(doc, ['a', 'b', 'c']);
    expect(dopo.revision).toBe(doc.revision + 1);
    expect(sommaVociComputo(dopo.lines)).toEqual({ netto: 501, senzaImporto: 0, indicativi: 0 });
    expect(quoteMissingData(dopo, true)).toEqual([]);
    // Nessun prezzo indicativo: il documento non cambia e l'annulla non si riempie di passi vuoti.
    expect(confermaPrezziIndicativi(dopo, ['a', 'b', 'c'])).toBe(dopo);
    expect(confermaPrezziIndicativi(doc, ['c'])).toBe(doc);
  });

  it.each([false, true])('dopo la conferma il computo non dice più «Stima AI» e resta confermato quando si riapre (incomplete ammesse=%s)', allowIncomplete => {
    const seed = computoChatDocument(righe(), 'Prova');
    const { rows, changes } = reconcileComputoDraft(righe(), seed, confermaPrezziIndicativi(seed, ['a']), identita, {}, { allowIncomplete });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ id: 'a', kind: 'modifica', prezzoConfermato: true });
    expect(rows.find(row => row.id === 'a')).toMatchObject({ prezzo_unitario: 100, quantita: 2, unita_misura: 'mq' });
    expect(rows.find(row => row.id === 'a')!.fonte).toBe('');
    expect(rows.find(row => row.id === 'b')!.fonte).toBe(STIMA);
    const riaperto = computoChatDocument(rows, 'Prova');
    expect(quoteMissingData(riaperto, true).map(item => item.lineId)).toEqual(['b']);
  });

  it('un prezzo indicativo corretto a mano è una modifica, non una conferma', () => {
    const seed = computoChatDocument(righe(), 'Prova');
    const conferma = confermaPrezziIndicativi(seed, ['a']);
    const draft = { ...conferma, lines: conferma.lines.map(line => line.id === 'a' ? { ...line, price: 120 } : line) };
    const { changes } = reconcileComputoDraft(righe(), seed, draft, identita);
    expect(changes[0].prezzoConfermato).toBeUndefined();
    expect(changes[0].after?.price).toBe(120);
  });

  it('apre dicendo a che punto è il computo, con singolari e plurali giusti', () => {
    const doc = computoChatDocument(righe(), 'Prova');
    expect(messaggioAperturaComputo(doc, 501)).toMatch(/ci sono già \*\*3 lavorazioni\*\* per \*\*501,00\s€\*\* netti\. \*\*2 prezzi sono indicativi\*\*: confermali o correggili/);
    expect(messaggioAperturaComputo(computoChatDocument([riga('a', { fonte: STIMA })], 'Prova'), 200)).toMatch(/c’è già \*\*1 lavorazione\*\*.*\*\*1 prezzo è indicativo\*\*: confermalo o correggilo/);
    expect(messaggioAperturaComputo(computoChatDocument([riga('c')], 'Prova'), 200)).toContain('Quantità e prezzi ci sono tutti.');
    expect(messaggioAperturaComputo({ ...doc, lines: [] }, 0)).toBeNull();
  });
});

const tabella = (doc: ChatDocument, altro: Partial<Parameters<typeof QuoteComputoLines>[0]> = {}) => <QuoteComputoLines document={doc} original={doc} changes={[]}
  rows={doc.lines.map(line => ({ ...line, issue: chatLineIssue(line), reference: '' }))} missing={quoteMissingData(doc, true)} onPatch={vi.fn()} onReset={vi.fn()} {...altro} />;

describe('tabella delle voci', () => {
  it('dice quando il prezzo viene da un preventivo già fatto', () => {
    const doc = computoChatDocument([riga('a')], 'Prova');
    const storico: ChatDocument = { ...doc, lines: doc.lines.map(l => ({ ...l, pricing: { origin: 'company', basis: 'Storico preventivo del 07/12/2026: «Demolizione», 100,00 €/mq.' } })) };
    render(tabella(storico));
    expect(screen.getByText(/Dal tuo preventivo del 07\/12\/2026/)).toBeTruthy();
  });
  it('scrive lo stato di ogni voce e il totale, e porta ai dati da completare', () => {
    const completa = vi.fn();
    const doc = computoChatDocument(righe(), 'Prova');
    render(tabella(doc, { onCompleta: completa, totali: { imponibile: 501, iva: 110.22, totale: 611.22, sconto: 0 } }));
    expect(screen.getAllByText('Da confermare')).toHaveLength(2);
    const totale = within(screen.getByRole('group', { name: 'Totale delle voci' }));
    expect(totale.getByText('Totale IVA inclusa').parentElement).toHaveTextContent('611,22');
    expect(totale.queryByText('Fuori dal totale')).toBeNull();
    fireEvent.click(totale.getByRole('button', { name: '2 prezzi da confermare' }));
    expect(completa).toHaveBeenCalledTimes(1);
  });

  it('dice «parziale» quando manca un importo e spiega le voci fuori dal totale', () => {
    const doc = computoChatDocument([riga('a'), riga('b')], 'Prova');
    const incompleto = { ...doc, lines: doc.lines.map(line => line.id === 'b' ? { ...line, quantity: null } : line) };
    const vista = render(tabella(incompleto, { totali: null }));
    expect(screen.getByText('Totale parziale').parentElement).toHaveTextContent('200,00');
    vista.rerender(tabella(doc, { totali: { imponibile: 200, iva: null, totale: 200, sconto: 0 } }));
    expect(screen.getByText('Fuori dal totale').parentElement).toHaveTextContent('200,00');
    expect(screen.getByText('Totale netto').parentElement).toHaveTextContent('200,00');
  });

  it('mostra i capitoli come titoli solo quando sono più di uno', () => {
    const doc = computoChatDocument([riga('a'), riga('b')], 'Prova');
    const meta = (secondo: string) => ({ a: { codice: '', capitolo: 'Opere edili' }, b: { codice: '', capitolo: secondo } });
    const vista = render(tabella(doc, { metadata: meta('Opere edili') }));
    expect(screen.queryByText('Opere edili')).toBeNull();
    vista.rerender(tabella(doc, { metadata: meta('Impianti') }));
    expect(screen.getByRole('row', { name: /Opere edili.*200,00/ })).toBeVisible();
    expect(screen.getByRole('row', { name: /Impianti.*200,00/ })).toBeVisible();
  });
});

describe('scheda dei dati mancanti', () => {
  const pannello = (doc: ChatDocument, onApply = vi.fn()) => { render(<QuoteMissingDataPanel document={doc} native disabled={false} skipped={[]} onSkip={vi.fn()} onApply={onApply} onClose={vi.fn()} />); return onApply; };
  it('propone il prezzo indicativo già scritto: confermarlo così com’è non lo cambia', () => {
    const doc = computoChatDocument([riga('b', { fonte: STIMA, prezzo_unitario: 50.5 })], 'Prova');
    const applica = pannello(doc);
    expect(screen.getByRole('textbox')).toHaveValue('50,5');
    fireEvent.click(screen.getByRole('button', { name: 'Conferma' }));
    const [next, avviso] = applica.mock.calls[0] as [ChatDocument, string];
    expect(next.lines[0]).toMatchObject({ price: 50.5, pricing: { origin: 'manual' } });
    expect(avviso).toContain('50,5');
  });
  it('conferma tutti i prezzi insieme', () => {
    const doc = computoChatDocument(righe(), 'Prova');
    const applica = pannello(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Conferma tutti i prezzi (2)' }));
    expect(quoteMissingData(applica.mock.calls[0][0] as ChatDocument, true)).toEqual([]);
  });
});

describe('pop-up con le modifiche da applicare', () => {
  const indietro = vi.fn(), conferma = vi.fn();
  function Prova({ partenza }: { partenza: (doc: ChatDocument) => ChatDocument }) {
    const [seed] = useState(() => computoChatDocument(righe(), 'Prova'));
    const [doc, setDoc] = useState(() => partenza(seed));
    const [capitoli, setCapitoli] = useState<Record<string, string>>({});
    const totale = (d: ChatDocument): TotaliComputo => { const { netto } = sommaVociComputo(d.lines.filter(line => line.included)); return { imponibile: netto, iva: null, totale: netto, sconto: 0 }; };
    let changes: ReturnType<typeof reconcileComputoDraft>['changes'] = [], errore = '';
    try { ({ changes } = reconcileComputoDraft(righe(), seed, doc, identita, capitoli)); } catch (e) { errore = (e as Error).message; }
    return <RiepilogoModificheSilvio open inline={false} changes={changes} pending={0} errori={errore ? [errore] : []} original={seed} document={doc}
      totali={{ prima: totale(seed), dopo: totale(doc) }} chapters={capitoli} chapterMaxLength={200} onChapter={(id, value) => setCapitoli(c => ({ ...c, [id]: value }))}
      azioni={{ onPatch: (id, { approved, ...patch }) => setDoc(d => patchChatLine(d, id, { ...patch, ...(approved == null ? {} : { included: approved }) })),
        onReset: id => setDoc(d => ({ ...d, revision: d.revision + 1, lines: d.lines.map(line => line.id === id ? structuredClone(seed.lines.find(l => l.id === id)!) : line) })) }}
      applying={false} disabled={!!errore || !changes.length} onBack={indietro} onConfirm={conferma} />;
  }
  const rigaDi = (titolo: string) => screen.getByText(titolo).closest('tr')!;
  const testo = (el: Element) => el.textContent!.replace(/\s+/g, ' ');

  it('mostra una voce per riga, separa i prezzi confermati e aggiorna il totale mentre si corregge', () => {
    render(<Prova partenza={seed => patchChatLine(confermaPrezziIndicativi(seed, ['a']), 'c', { quantity: 3 })} />);
    expect(within(rigaDi('Lavorazione a').closest('tbody')!).getByRole('rowheader')).toHaveTextContent('Prezzi confermati1');
    expect(within(rigaDi('Lavorazione c').closest('tbody')!).getByRole('rowheader')).toHaveTextContent('Modifiche1');
    expect(testo(rigaDi('Lavorazione c'))).toContain('2 mq × 100,00 €'); expect(testo(rigaDi('Lavorazione c'))).toContain('+100,00 €');
    const prezzo = within(rigaDi('Lavorazione c')).getByRole('spinbutton', { name: 'Prezzo voce 3' });
    // Svuotato per riscriverlo: la riga resta, con l'avviso, e non si può confermare.
    fireEvent.change(prezzo, { target: { value: '' } });
    expect(within(rigaDi('Lavorazione c')).getByRole('spinbutton', { name: 'Prezzo voce 3' })).toBe(prezzo);
    expect(screen.getByRole('alert')).toHaveTextContent('incompleta'); expect(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })).toBeDisabled();
    fireEvent.change(prezzo, { target: { value: '10' } });
    expect(testo(rigaDi('Lavorazione c'))).toContain('30,00 €'); expect(testo(screen.getByText('Totale netto').parentElement!)).toContain('331,00 €');
    expect(conferma).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })); expect(conferma).toHaveBeenCalledOnce();
  });

  it('ripristina una voce esclusa e una modificata senza farle sparire dall’elenco', () => {
    render(<Prova partenza={seed => patchChatLine(patchChatLine(seed, 'b', { included: false }), 'c', { quantity: 3 })} />);
    expect(rigaDi('Lavorazione b')).toHaveAttribute('data-esclusa'); expect(testo(rigaDi('Lavorazione b'))).toContain('−101,00 €');
    expect(within(rigaDi('Lavorazione b')).queryByRole('spinbutton')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ripristina voce 2' }));
    expect(rigaDi('Lavorazione b')).not.toHaveAttribute('data-esclusa'); expect(within(rigaDi('Lavorazione b')).getByRole('spinbutton', { name: 'Prezzo voce 2' })).toHaveValue(50.5);
    fireEvent.click(screen.getByRole('button', { name: 'Ripristina voce 3' }));
    expect(within(rigaDi('Lavorazione c')).getByRole('spinbutton', { name: 'Quantità voce 3' })).toHaveValue(2);
    expect(screen.getByText('Il totale non cambia')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })).toBeDisabled();
  });

  it('una proposta nuova si può escludere e riprendere; chiudere riporta alla chat', () => {
    const nuova = (seed: ChatDocument): ChatDocument => ({ ...seed, lines: [...seed.lines, { ...structuredClone(seed.lines[2]), id: 'n', title: 'Voce nuova', quantity: 4, price: 25, included: true }] });
    render(<Prova partenza={nuova} />);
    fireEvent.click(screen.getByRole('button', { name: 'Escludi voce 4' }));
    expect(rigaDi('Voce nuova')).toHaveAttribute('data-esclusa'); expect(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ripristina voce 4' }));
    expect(rigaDi('Voce nuova')).not.toHaveAttribute('data-esclusa'); expect(testo(rigaDi('Voce nuova'))).toContain('+100,00 €');
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' })); expect(indietro).toHaveBeenCalledOnce();
  });
});

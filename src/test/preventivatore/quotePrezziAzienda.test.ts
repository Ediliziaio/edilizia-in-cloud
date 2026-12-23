import { describe, expect, it, vi } from 'vitest';
import { basePrezzoPassato, cercaPrezziPassati, corrispondenzaSicura, type PrezzoPassato } from '../../../supabase/functions/_shared/quotePrezziAzienda';
import { QUOTE_LISTINO_SOURCES, searchListinoSource } from '../../../supabase/functions/_shared/quoteListinoSource';
import { readQuoteChatResult, runQuoteChat, type QuoteChatProposal, type QuoteChatReference, type QuoteChatRequest, type QuoteChatTurn } from '../../../supabase/functions/_shared/quoteConversation';
import { applyChatResult, emptyChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { quoteHasIndicativePrices, quotePriceLabel } from '@/lib/preventivi/quoteProposalReview';

/**
 * Prima i prezzi dell'azienda, poi la stima. Il 23/12/2026 nelle bozze c'erano 93 voci stimate da Silvio contro 57 di
 * listino: il listino si apriva solo se il modello decideva da sé di cercare, e i preventivi già fatti mai.
 */
const AZIENDA = 'd2000000-0000-4000-a000-000000000002';
const ALTRA = 'c2000000-0000-4000-a000-000000000009';
const LISTINO = QUOTE_LISTINO_SOURCES.ristrutturazione.id;
const OGGI = new Date('2026-12-23T10:00:00Z');
const uid = (n: number) => `a0000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const voce = (p: Partial<QuoteChatProposal> = {}): QuoteChatProposal => ({ id: 'dem', title: 'Demolizione tramezzi interni', description: '', unit: 'm²', quantity: 12,
  quantityBasis: '4 m x 3 m', referenceId: null, ...p });
const rif = (n: number, p: Partial<QuoteChatReference> = {}): QuoteChatReference => ({ id: uid(n), sourceId: LISTINO, code: `L-${n}`, description: 'Demolizione di tramezzi interni', unit: 'mq',
  price: 32.2, sourceName: 'Listino aziendale · Ristrutturazione', edition: null, ...p });

type Riga = Record<string, unknown>;
function dbFinto(tabelle: Record<string, Riga[]>, errore?: string) {
  const letture: Array<{ tabella: string; eq: Array<[string, unknown]> }> = [];
  return { letture, from: (tabella: string) => {
    const l = { tabella, eq: [] as Array<[string, unknown]> }; letture.push(l);
    let dentro: [string, unknown[]] | null = null;
    const q: Record<string, unknown> = {
      select: () => q, abortSignal: () => q, order: () => q, limit: () => q, is: () => q, gt: () => q, gte: () => q,
      eq: (k: string, v: unknown) => { l.eq.push([k, v]); return q; },
      in: (k: string, v: unknown[]) => { dentro = [k, v]; return q; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(errore === tabella ? { data: null, error: { message: 'boom' } }
        : { data: (tabelle[tabella] ?? []).filter(r => l.eq.every(([k, v]) => r[k] === v) && (!dentro || dentro[1].includes(r[dentro[0]]))), error: null }).then(ok),
    };
    return q;
  } };
}
const bozza = (n: number, giorno: string, voci: Riga[], company = AZIENDA): Riga => ({ id: uid(n), company_id: company, updated_at: `${giorno}T09:00:00Z`, voci });
const vecchia = (p: Riga = {}): Riga => ({ id: 'v1', descrizione: 'Demolizione tramezzi interni', unita: 'mq', prezzo: '28,50', fonte: '', ...p });
const cerca = (tabelle: Record<string, Riga[]>, targets = [voce()], errore?: string) => cercaPrezziPassati(dbFinto(tabelle, errore), AZIENDA, targets, { adesso: OGGI });

describe('prezzi già usati nei preventivi dell’azienda', () => {
  it('ritrova la stessa lavorazione in una bozza, col prezzo scritto all’italiana e la data', async () => {
    const [p] = await cerca({ computo_preventivo_drafts: [bozza(1, '2026-12-07', [vecchia()])] });
    expect(p.riferimento).toMatchObject({ price: 28.5, unit: 'mq' });
    expect(basePrezzoPassato(p)).toMatch(/^Storico preventivo del 07\/12\/2026/);
    expect(basePrezzoPassato(p)).toContain('28,50');
  });
  it('legge anche i preventivi classici, al netto dello sconto di riga', async () => {
    const [p] = await cerca({ quotes: [{ id: uid(5), company_id: AZIENDA, status: 'accettata', created_at: '2026-10-01T09:00:00Z' }],
      quote_items: [{ id: uid(6), company_id: AZIENDA, quote_id: uid(5), name: 'Demolizione tramezzi interni', description: null, unit_of_measure: 'mq', unit_price: 40, discount_percent: 10, is_optional: false }] });
    expect(p.riferimento.price).toBe(36);
  });
  it.each([
    ['una stima di Silvio', { fonte: 'Stima AI indicativa. Intervallo netto: 20 - 30' }],
    ['una stima non ancora confermata', { progressione_dati: { vendita: { stato: 'indicativo' } } }],
    ['un prezzo stimato di origine', { provenienza_prezzo: { origin: 'estimate' } }],
    ['il computo di gara di altri', { fonte: 'Importato da progetto.cme.pdf' }],
    ['un modello generico', { fonte: 'Modello di lavoro' }],
    ['un listino dimostrativo', { fonte: 'Listino dimostrativo' }],
    ['un prezzo a corpo, che vale solo per quel lavoro', { unita: 'a corpo' }],
    ['una voce facoltativa', { opzionale: true }],
    ['una voce senza prezzo', { prezzo: '' }],
  ])('non ricicla %s', async (_nome, p) => {
    expect(await cerca({ computo_preventivo_drafts: [bozza(1, '2026-12-07', [vecchia(p)])] }, [voce({ unit: 'unita' in p ? 'corpo' : 'm²' })])).toEqual([]);
  });
  it('un prezzo di oltre due anni fa non vale più', async () => {
    expect(await cerca({ computo_preventivo_drafts: [bozza(1, '2024-06-01', [vecchia()])] })).toEqual([]);
  });
  it('mai i prezzi di un’altra azienda', async () => {
    const db = dbFinto({ computo_preventivo_drafts: [bozza(1, '2026-12-07', [vecchia()], ALTRA)] });
    expect(await cercaPrezziPassati(db, AZIENDA, [voce()], { adesso: OGGI })).toEqual([]);
    expect(db.letture.every(l => l.eq.some(([k, v]) => k === 'company_id' && v === AZIENDA))).toBe(true);
  });
  it('usato più volte: vale il più recente e si dichiara quanto è variato', async () => {
    const [p, ...altri] = await cerca({ computo_preventivo_drafts: [bozza(1, '2026-03-01', [vecchia({ prezzo: '24' })]), bozza(2, '2026-12-07', [vecchia({ prezzo: 30 })]), bozza(3, '2026-06-01', [vecchia({ prezzo: '35' })])] });
    expect(altri).toEqual([]);
    expect(p).toMatchObject({ usi: 3, min: 24, max: 35 }); expect(p.riferimento.price).toBe(30);
    expect(basePrezzoPassato(p)).toMatch(/3 volte.*24,00.*35,00/);
  });
  it('se una delle due letture non riesce si usa l’altra', async () => {
    expect(await cerca({ computo_preventivo_drafts: [bozza(1, '2026-12-07', [vecchia()])] }, [voce()], 'quotes')).toHaveLength(1);
  });
});

describe('corrispondenza sicura, senza chiedere all’AI', () => {
  it('stessa lavorazione, stessa unità: sì', () => { expect(corrispondenzaSicura(voce(), [rif(1)])?.id).toBe(uid(1)); });
  it.each([
    ['materiale diverso', voce({ title: 'Demolizione tramezzi in cartongesso' }), rif(1)],
    ['unità diversa', voce({ unit: 'cad' }), rif(1)],
    ['costruire non è demolire', voce({ title: 'Realizzazione tramezzi interni' }), rif(1)],
    ['misura diversa', voce({ title: 'Porta interna laccata 80x210', unit: 'cad' }), rif(1, { description: 'Porta interna laccata 90x210', unit: 'cad' })],
    ['misura non dichiarata nella richiesta', voce({ title: 'Porta interna laccata', unit: 'cad' }), rif(1, { description: 'Porta interna laccata 90x210', unit: 'cad' })],
    ['una sola parola in comune', voce({ title: 'Demolizione' }), rif(1)],
    ['voce senza prezzo', voce(), rif(1, { price: null })],
  ])('%s: no', (_n, p, r) => { expect(corrispondenzaSicura(p, [r])).toBeNull(); });
  it('le parole di contorno non contano: «Formazione di…», «Nuovo…»', () => {
    expect(corrispondenzaSicura(voce({ title: 'Drenaggio perimetrale', unit: 'm' }), [rif(1, { description: 'Formazione di drenaggio perimetrale', unit: 'm', price: 22 })])?.price).toBe(22);
  });
  it('due voci uguali con prezzi diversi: non sceglie a caso', () => { expect(corrispondenzaSicura(voce(), [rif(1), rif(2, { price: 45 })])).toBeNull(); });
});

const turno = (proposals: QuoteChatProposal[], p: Partial<QuoteChatTurn> = {}): QuoteChatTurn => ({ version: 1, message: 'Ecco le voci', title: 'Bagno', questions: [], proposals, warnings: [], searches: [], ...p });
const richiesta = (testo = 'Prepara il preventivo del bagno', p: Partial<QuoteChatRequest> = {}): QuoteChatRequest => ({ version: 1, companyId: AZIENDA, sessionId: uid(90), turnId: uid(91), revision: 0, sourceId: LISTINO,
  messages: [{ role: 'user', text: testo }], lines: [], ...p });
const passato = (n: number, p: Partial<QuoteChatReference> = {}): PrezzoPassato => ({ riferimento: rif(n, { sourceId: '00000000-0000-4000-b000-0000000000ff', price: 28.5, sourceName: 'Storico preventivo del 07/12/2026', ...p }), usi: 1, min: 28.5, max: 28.5 });
const servizi = (turni: QuoteChatTurn[], listino: QuoteChatReference[] = [], storico: PrezzoPassato[] = []) => {
  const complete = vi.fn(); turni.forEach(t => complete.mockResolvedValueOnce({ content: JSON.stringify(t), model: 'finto' }));
  return { complete, decode: JSON.parse, search: vi.fn().mockResolvedValue(listino), history: vi.fn().mockResolvedValue(storico) };
};
const MERCATO = 'Usa prezzi indicativi di mercato per le voci senza prezzo';
const stimata = (p: Partial<QuoteChatProposal> = {}) => voce({ marketPrice: { low: 20, high: 30, basis: 'solo demolizione' }, ...p });

describe('nella chat: listino, poi preventivi già fatti, poi la stima', () => {
  it('apre il listino anche se il modello non l’ha chiesto, senza una seconda chiamata a pagamento', async () => {
    const io = servizi([turno([voce()])], [rif(1), rif(2, { description: 'Tinteggiatura pareti', price: 9 })]);
    const r = await runQuoteChat(richiesta(), io);
    expect(r.turn.proposals[0].referenceId).toBe(uid(1)); expect(io.complete).toHaveBeenCalledTimes(1);
    expect(r.references.map(x => x.id)).toEqual([uid(1)]);
    expect(applyChatResult(emptyChatDocument(), r, uid(91), LISTINO).document.lines[0].price).toBe(32.2);
  });
  it('chi chiede prezzi di mercato riceve prima i suoi: la stima resta solo dove non c’è altro', async () => {
    const io = servizi([turno([stimata(), stimata({ id: 'pul', title: 'Pulizia finale cantiere', unit: 'm²' })])], [rif(1)]);
    const r = await runQuoteChat(richiesta(MERCATO), io);
    expect(r.turn.proposals[0]).toMatchObject({ referenceId: uid(1), marketPrice: null });
    expect(r.turn.proposals[1]).toMatchObject({ referenceId: null, marketPrice: { low: 20, high: 30 } });
  });
  it('senza listino usa il prezzo di un preventivo già fatto e dice da dove viene', async () => {
    const r = await runQuoteChat(richiesta(MERCATO, { sourceId: null }), servizi([turno([stimata()])], [], [passato(7)]));
    expect(r.turn.proposals[0]).toMatchObject({ referenceId: null, marketPrice: null, companyPrice: { amount: 28.5 } });
    expect(r.references).toEqual([]);
    const letto = readQuoteChatResult(JSON.parse(JSON.stringify(r)));
    const doc = applyChatResult(emptyChatDocument(), letto, uid(91), null).document;
    expect(doc.lines[0].price).toBe(28.5); expect(quotePriceLabel(doc.lines[0])).toBe('Prezzo storico · da verificare'); expect(quoteHasIndicativePrices(doc)).toBe(false);
  });
  it('il listino vince sul preventivo passato', async () => {
    const r = await runQuoteChat(richiesta(), servizi([turno([voce()])], [rif(1)], [passato(7)]));
    expect(r.turn.proposals[0].referenceId).toBe(uid(1)); expect(r.turn.proposals[0].companyPrice ?? null).toBeNull();
  });
  it('voce simile ma non identica: decide il modello, il prezzo lo mette il server', async () => {
    const simile = passato(7, { description: 'Demolizione tramezzi in laterizio con carico delle macerie' });
    const io = servizi([turno([voce()]), turno([voce({ referenceId: uid(7) })])], [], [simile]);
    const r = await runQuoteChat(richiesta(), io);
    expect(io.complete).toHaveBeenCalledTimes(2); expect(JSON.stringify(io.complete.mock.calls[1][0])).toContain('laterizio');
    expect(r.turn.proposals[0]).toMatchObject({ referenceId: null, companyPrice: { amount: 28.5 } }); expect(r.references).toEqual([]);
  });
  it('anche un lavoro di una parola sola arriva al modello, che sceglie', async () => {
    const massetto = voce({ id: 'mas', title: 'Nuovo massetto' });
    const io = servizi([turno([massetto]), turno([{ ...massetto, referenceId: uid(4) }])], [rif(4, { description: 'Fornitura e posa massetto di sottofondo', price: 25.2 })]);
    const r = await runQuoteChat(richiesta(), io);
    expect(io.complete).toHaveBeenCalledTimes(2); expect(r.turn.proposals[0].referenceId).toBe(uid(4));
  });
  it('nessun candidato sensato: nessuna seconda chiamata', async () => {
    const io = servizi([turno([voce()])], [rif(2, { description: 'Tinteggiatura pareti', price: 9 })]);
    await runQuoteChat(richiesta(), io); expect(io.complete).toHaveBeenCalledTimes(1);
  });
  it('un «prezzo aziendale» inventato dal modello non entra', async () => {
    const r = await runQuoteChat(richiesta(), servizi([turno([voce({ companyPrice: { amount: 1, basis: 'Storico preventivo finto' } })])]));
    expect(r.turn.proposals[0].companyPrice ?? null).toBeNull();
  });
  it('il prezzo scritto dall’utente vince su tutto e non si cerca altro', async () => {
    const io = servizi([turno([voce({ userPrice: { amount: 50, quote: 'demolizione a 50 euro al mq' } })])], [rif(1)], [passato(7)]);
    const r = await runQuoteChat(richiesta('Fai la demolizione a 50 euro al mq'), io);
    expect(r.turn.proposals[0]).toMatchObject({ referenceId: null, userPrice: { amount: 50 } }); expect(io.history).not.toHaveBeenCalled();
  });
  it('se l’utente dice di non usare il listino, non lo usa', async () => {
    const io = servizi([turno([stimata()])], [rif(1)], [passato(7)]);
    const r = await runQuoteChat(richiesta('Non usare il listino, metti prezzi di mercato'), io);
    expect(r.turn.proposals[0]).toMatchObject({ referenceId: null, marketPrice: { low: 20 } }); expect(io.search).not.toHaveBeenCalled();
  });
  it('«non ho il listino» invece non lo vieta', async () => {
    const io = servizi([turno([stimata()])], [], [passato(7)]);
    expect((await runQuoteChat(richiesta('Non ho il listino, metti prezzi di mercato'), io)).turn.proposals[0].companyPrice).toMatchObject({ amount: 28.5 });
  });
  it('se la ricerca automatica non riesce, il preventivo arriva lo stesso', async () => {
    const io = servizi([turno([stimata()])]); io.search.mockRejectedValue(new Error('giù')); io.history.mockRejectedValue(new Error('giù'));
    expect((await runQuoteChat(richiesta(MERCATO), io)).turn.proposals[0].marketPrice).toMatchObject({ low: 20 });
  });
  it('una riga protetta dall’utente non fa cercare niente', async () => {
    const io = servizi([turno([voce()])], [rif(1)]);
    await runQuoteChat(richiesta('Aggiorna le voci', { lines: [voce()], context: { protectedLineIds: ['dem'] } as QuoteChatRequest['context'] }), io);
    expect(io.search).not.toHaveBeenCalled(); expect(io.history).not.toHaveBeenCalled();
  });
});

describe('listino grande', () => {
  it('cerca per ciascuna voce, non solo con le prime sei parole', async () => {
    const filtri: string[] = [];
    const trovata = { id: uid(3), codice: 'Z-9', descrizione: 'Demolizione di tramezzi interni', unita_misura: 'mq', prezzo_unitario: 32.2, note: '' };
    const db = { from: () => { let filtro = ''; const q: Record<string, unknown> = { select: () => q, eq: () => q, order: () => q, abortSignal: () => q, limit: () => q, in: () => q,
      or: (f: string) => { filtro = f; filtri.push(f); return q; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: null, data: filtro ? /demoli/.test(filtro) && /trame/.test(filtro) ? [trovata] : [] : Array.from({ length: 401 }, (_, i) => ({ ...trovata, id: uid(100 + i), descrizione: `Voce ${i}` })) }).then(ok) };
      return q; } };
    const refs = await searchListinoSource(db, AZIENDA, LISTINO, ['tinteggiatura pareti'], [], [voce({ id: 'tin', title: 'Tinteggiatura pareti' }), voce()]);
    expect(refs.map(r => r.id)).toEqual([uid(3)]);
    expect(filtri.length).toBeLessThanOrEqual(13);
    expect(filtri.every(f => /^[a-z0-9_.%,()]+$/.test(f))).toBe(true);
  });
});

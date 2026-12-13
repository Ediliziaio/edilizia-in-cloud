import { describe, expect, it } from 'vitest';
import { listQuoteHistory, readQuoteHistoryDocument, reuseQuoteHistoryLines, HISTORY_ITEM_COLUMNS, type HistoryDocument, type HistoryReader } from '@/lib/preventivi/quoteHistoryReuse';
import { quotePriceLabel } from '@/lib/preventivi/quoteProposalReview';
import { readQuoteChatRequest } from '../../../supabase/functions/_shared/quoteConversation';
import { readLocalQuoteSnapshot } from '@/lib/preventivi/localQuoteMemory';
import { emptyChatDocument } from '@/lib/preventivi/quoteChatDocument';
const source: HistoryDocument = { id: 'a', key: 'classic:a', source: 'classic', title: 'Bagno', date: '2024-01-01', status: 'accepted', warnings: [], rows: [{ id: 'row', title: 'Posa', description: 'Posa pavimento', unit: 'mq', price: 72 }] };
function db(data: Record<string, unknown[]>): HistoryReader {
  return { from(table: string) { const result = { data: data[table] ?? [], error: null as null }; const builder = { select: () => builder, eq: () => builder, is: () => builder, order: () => builder, limit: () => builder, abortSignal: () => builder, then: (resolve: (v: typeof result) => unknown) => Promise.resolve(result).then(resolve) }; return builder; } };
}
describe('riuso preventivi', () => {
  it('legge soltanto colonne reali e pubbliche di quote_items', () => { expect(HISTORY_ITEM_COLUMNS).toEqual(['id','company_id','quote_id','name','description','unit_of_measure','unit_price','discount_percent','is_optional','item_category']); });
  it('copia struttura ma mai quantità, costi, riferimenti o prezzi impliciti', () => {
    const result = reuseQuoteHistoryLines(emptyChatDocument(), source, ['row']); const line = result.document.lines[0];
    expect(line).toMatchObject({ quantity: null, price: null, included: false, manual: true, reference: null, referenceId: null });
    expect(line.draftIncluded).toBeUndefined(); expect(line.pricing).toBeUndefined(); expect(line.id).toMatch(/^[a-zA-Z0-9_-]{1,80}$/);
    expect(line).not.toHaveProperty('costo'); expect(source.rows[0].price).toBe(72);
  });
  it('richiede opt-in e conserva provenienza storica senza trasformarla in listino', () => {
    const line = reuseQuoteHistoryLines(emptyChatDocument(), source, ['row'], true).document.lines[0];
    expect(line.quantity).toBeNull(); expect(line.price).toBe(72); expect(line.pricing?.origin).toBe('company'); expect(line.pricing?.basis).toContain('Storico preventivo'); expect(line.pricing?.basis).toContain('accepted'); expect(quotePriceLabel(line)).toBe('Prezzo storico · da verificare');
  });
  it('non sovrascrive e non duplica righe con identità stabile', () => {
    const first = reuseQuoteHistoryLines(emptyChatDocument(), source, ['row']).document;
    const again = reuseQuoteHistoryLines(first, source, ['row'], true); expect(again.document).toBe(first); expect(first.lines[0].price).toBeNull();
  });
  it('rifiuta righe fuori azienda e il documento corrente nella lista', async () => {
    const result = await listQuoteHistory(db({ quotes: [{ id: 'a', company_id: 'other' }, { id: 'current', company_id: 'tenant' }, { id: 'ok', company_id: 'tenant', quote_number: 'OK' }] }), 'tenant', 'current');
    expect(result.documents.map(d => d.id)).toEqual(['ok']);
  });
  it('legge prezzo unitario netto e ignora dati privati', async () => {
    const history = await readQuoteHistoryDocument(db({ quote_items: [{ id: 'r', company_id: 'tenant', quote_id: 'a', name: 'Posa', unit_of_measure: 'mq', unit_price: 80, discount_percent: 10, quantity: 90, costo: 15 }, { id: 'foreign', company_id: 'other', quote_id: 'a', name: 'x', unit_of_measure: 'mq' }] }), 'tenant', source);
    expect(history.rows).toEqual([{ id: 'r', title: 'Posa', description: '', unit: 'mq', price: 72 }]);
  });
  it('non copia prezzi di documenti rifiutati o bozze indicative', async () => {
    const classic = await readQuoteHistoryDocument(db({ quote_items: [{ id: 'r', company_id: 't', quote_id: 'a', name: 'Infisso', unit_of_measure: 'cad', unit_price: 300 }] }), 't', { ...source, status: 'rejected' }); expect(classic.rows[0].price).toBeNull();
    const native = await readQuoteHistoryDocument(db({ computo_preventivo_drafts: [{ id: 'a', company_id: 't', payload: { client: 'segreto', voci: [{ id: 'r', descrizione: 'Posa', unita: 'mq', prezzo: '80', quantita: '42', provenienza_prezzo: { origin: 'estimate' } }] } }] }), 't', { ...source, source: 'native' }); expect(native.rows[0]).toMatchObject({ price: null }); expect(JSON.stringify(native)).not.toContain('segreto');
  });
  it('annulla le letture senza restituire risultati obsoleti', async () => { const controller = new AbortController(); controller.abort(); await expect(listQuoteHistory(db({}), 't', undefined, controller.signal)).rejects.toThrow(); });
  it('mantiene righe riutilizzate leggibili da memoria locale e contratto AI', () => {
    const document = reuseQuoteHistoryLines(emptyChatDocument(), source, ['row'], true).document;
    const id = 'a1000000-0000-4000-a000-000000000001';
    const request = readQuoteChatRequest({ version: 1, companyId: id, sessionId: id, turnId: id, revision: document.revision, sourceId: null, messages: [{ role: 'user', text: 'Completa il bagno' }], lines: document.lines });
    expect(request.lines[0].id).toBe(document.lines[0].id);
    const snapshot = readLocalQuoteSnapshot({ version: 1, document, messages: [], input: '', sessionId: id, sourceId: null, model: null, interrupted: false, plan: null, rooms: [], selectedRoom: null, rectangle: null });
    expect(snapshot.document.lines[0].price).toBe(72);
  });

  it('esclude preventivi nel cestino anche se la risposta ignora il filtro', async () => {
    const result = await listQuoteHistory(db({ quotes: [{ id: 'deleted', company_id: 't', deleted_at: '2026-01-01' }, { id: 'visible', company_id: 't', deleted_at: null }] }), 't');
    expect(result.documents.map(d => d.id)).toEqual(['visible']);
  });
  it('non trasferisce prezzi oltre il limite salvabile nativo', () => {
    const result = reuseQuoteHistoryLines(emptyChatDocument(), { ...source, rows: [{ ...source.rows[0], price: 1000001 }] }, ['row'], true);
    expect(result.document.lines[0].price).toBeNull();
  });

});

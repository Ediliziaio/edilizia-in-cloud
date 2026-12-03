import type { AppDatabase } from '@/integrations/supabase/appDatabase';
import type { ChatDocument, ChatLine } from './quoteChatDocument';

export type HistoryQuote = { key: string; id: string; source: 'native' | 'classic'; title: string; date: string | null; status: string };
export type HistoryLine = { id: string; title: string; description: string; unit: string; price: number | null };
export type HistoryDocument = HistoryQuote & { rows: HistoryLine[]; warnings: string[] };
// Supabase's query builder is intentionally kept at this read-only boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HistoryReader = { from(table: string): any };
export const HISTORY_QUOTE_COLUMNS = ['id', 'company_id', 'quote_number', 'status', 'created_at', 'deleted_at'] satisfies Array<keyof AppDatabase['public']['Tables']['quotes']['Row']>;
export const HISTORY_ITEM_COLUMNS = ['id', 'company_id', 'quote_id', 'name', 'description', 'unit_of_measure', 'unit_price', 'discount_percent', 'is_optional', 'item_category'] satisfies Array<keyof AppDatabase['public']['Tables']['quote_items']['Row']>;
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const number = (v: unknown) => typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.replace(',', '.')) : NaN;
const price = (v: unknown) => { const n = number(v); return Number.isFinite(n) && n > 0 && n <= 1e6 ? n : null; };
const date = (v: unknown) => { const s = text(v, 40); return s && Number.isFinite(Date.parse(s)) ? s : null; };
async function read(query: ReturnType<HistoryReader['from']>, signal?: AbortSignal): Promise<unknown[]> {
  const controller = new AbortController();
  const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, 8000);
  try {
    const result = await (typeof query.abortSignal === 'function' ? query.abortSignal(controller.signal) : query);
    if (controller.signal.aborted) throw new Error('Lettura interrotta. Riprova.');
    if (result.error) throw new Error('Storico non disponibile. Riprova.');
    return Array.isArray(result.data) ? result.data : [];
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export async function listQuoteHistory(db: HistoryReader, companyId: string, excludeDraftId?: string, signal?: AbortSignal): Promise<{ documents: HistoryQuote[]; warnings: string[] }> {
  if (!companyId) throw new Error('Seleziona un’azienda.');
  const results = await Promise.allSettled([
    read(db.from('computo_preventivo_drafts').select('id,company_id,title,updated_at,items_count').eq('company_id', companyId).order('updated_at', { ascending: false }).limit(61), signal),
    read(db.from('quotes').select(HISTORY_QUOTE_COLUMNS.join(',')).eq('company_id', companyId).is('deleted_at', null).order('created_at', { ascending: false }).limit(61), signal),
  ]);
  if (signal?.aborted) throw new Error('Lettura interrotta.');
  if (results.every(r => r.status === 'rejected')) throw new Error('Storico non disponibile. Riprova.');
  const warnings: string[] = []; const documents: HistoryQuote[] = [];
  results.forEach((result, index) => {
    if (result.status === 'rejected') { warnings.push(index ? 'Preventivi classici non disponibili.' : 'Bozze non disponibili.'); return; }
    if (result.value.length > 60) warnings.push('Sono mostrati al massimo 60 documenti per tipo.');
    result.value.slice(0, 60).forEach(raw => {
      const row = record(raw); const id = text(row.id, 100);
      if (!id || row.company_id !== companyId || id === excludeDraftId || index === 1 && row.deleted_at != null) return;
      const source = index ? 'classic' : 'native';
      documents.push({ id, key: `${source}:${id}`, source, title: text(index ? row.quote_number : row.title) || 'Preventivo senza titolo', date: index ? date(row.created_at) : null, status: index ? text(row.status, 50) || 'Stato non disponibile' : 'Bozza salvata' });
    });
  });
  return { documents, warnings };
}
export async function readQuoteHistoryDocument(db: HistoryReader, companyId: string, quote: HistoryQuote, signal?: AbortSignal): Promise<HistoryDocument> {
  const warnings: string[] = []; const rows: HistoryLine[] = [];
  const native = quote.source === 'native';
  const data = await read(native
    ? db.from('computo_preventivo_drafts').select('id,company_id,payload').eq('company_id', companyId).eq('id', quote.id).limit(1)
    : db.from('quote_items').select(HISTORY_ITEM_COLUMNS.join(',')).eq('company_id', companyId).eq('quote_id', quote.id).limit(201), signal);
  let input: unknown[] = data;
  if (native) {
    const header = data.map(record).find(r => r.company_id === companyId && r.id === quote.id);
    if (!header) throw new Error('Documento non disponibile per questa azienda.');
    const payload = record(header.payload);
    input = Array.isArray(payload.voci) ? payload.voci : [];
    warnings.push('Bozza: i prezzi storici non sono prezzi accettati.');
  }
  if (input.length > 200) warnings.push('Documento parziale: prime 200 lavorazioni.');
  input.slice(0, 200).forEach((raw, index) => {
    const row = record(raw);
    if (!native && (row.company_id !== companyId || row.quote_id !== quote.id)) return;
    if (row.opzionale === true || row.is_optional === true || /^(nota|note|sconto|discount|subtotal|subtotale)$/i.test(text(row.item_category))) return;
    const description = text(native ? row.descrizione : row.description, 3000);
    const title = text(native ? description.split('\n')[0] : row.name);
    const unit = text(native ? row.unita : row.unit_of_measure, 24);
    if (!title || !unit) return;
    let historicalPrice = /rifiutat|rejected|cancel|annull/i.test(quote.status) ? null : price(native ? row.prezzo : row.unit_price);
    if (native) {
      const provenance = record(row.provenienza_prezzo);
      const progress = record(row.progressione_dati);
      if (['estimate', 'demo', 'ai-estimate'].includes(text(provenance.origin)) || /indicativ|stim/i.test(JSON.stringify(progress.vendita ?? ''))) historicalPrice = null;
    } else {
      const discount = row.discount_percent == null ? 0 : number(row.discount_percent);
      historicalPrice = !Number.isFinite(discount) || discount < 0 || discount >= 100 ? null : historicalPrice == null ? null : historicalPrice * (1 - discount / 100);
    }
    const rowId = text(row.id, 100) || `row-${index}`;
    if (rows.some(existing => existing.id === rowId)) return;
    rows.push({ id: rowId, title, description, unit, price: historicalPrice });
  });
  if (quote.date && Date.now() - Date.parse(quote.date) > 730 * 86400000) warnings.push('Prezzi di oltre due anni fa: verifica i valori attuali.');
  return { ...quote, rows, warnings };
}
const stableId = (value: string) => {
  let a = 2166136261; let b = 5381;
  for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ value.charCodeAt(i); }
  return `history_${(a >>> 0).toString(16)}_${(b >>> 0).toString(16)}`;
};
export function reuseQuoteHistoryLines(document: ChatDocument, source: HistoryDocument, selectedIds: string[], reusePrices = false): { document: ChatDocument; notice: string } {
  const ids = new Set(document.lines.map(row => row.id)); const selected = new Set(selectedIds); const added: ChatLine[] = [];
  for (const row of source.rows) {
    if (!selected.has(row.id) || document.lines.length + added.length >= 100) continue;
    const id = stableId(`${source.key}:${row.id}`); if (ids.has(id)) continue;
    ids.add(id);
    const proposal: ChatLine['original'] = { id, title: row.title, description: row.description, unit: row.unit, quantity: null, quantityBasis: `Ripreso da storico: ${source.title}. Quantità da definire per questo lavoro.`, referenceId: null };
    const p = reusePrices ? price(row.price) : null;
    added.push({ ...proposal, original: { ...proposal }, price: p, included: false, manual: true, reference: null, ...(p == null ? {} : { pricing: { origin: 'company' as const, basis: `Storico preventivo ${source.title} · ${source.id} · ${source.date ?? 'data non disponibile'} · ${source.status} · prezzo unitario netto di eventuali sconti originari, da verificare` } }) });
  }
  return { document: added.length ? { ...document, revision: document.revision + 1, lines: [...document.lines, ...added] } : document, notice: added.length ? `${added.length} ${added.length === 1 ? 'lavorazione ripresa' : 'lavorazioni riprese'}. Quantità da definire${reusePrices ? '; prezzi storici da verificare' : '; prezzi da definire'}. Scegli poi quali usare nel computo.` : 'Nessuna nuova lavorazione aggiunta: voci già presenti o limite di 100 raggiunto.' };
}

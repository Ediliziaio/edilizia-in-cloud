import { progressioneIniziale } from './progressioneVoce';
import { nativeComputoUnit } from './wizardAiDraft';
import { patchChatLine, type ChatDocument } from './quoteChatDocument';

export type QuoteMissingField = 'unit' | 'quantity' | 'specification' | 'price';
export const quoteMissingFieldLabel: Record<QuoteMissingField, string> = { unit: 'unità', quantity: 'quantità', specification: 'specifica', price: 'prezzo' };
export type QuoteMissingDatum = { key: string; lineId: string; row: number; revision: number; field: QuoteMissingField; title: string; question: string; deferred: boolean };
/** «PAR 20 · controparete…»: la sigla del progetto basta a riconoscere la voce, il resto si legge sotto. */
export function nomeBreveVoce(title: string): { sigla: string | null; resto: string } {
  const taglio = title.indexOf(' · ');
  return taglio > 0 && taglio <= 14 ? { sigla: title.slice(0, taglio), resto: title.slice(taglio + 3) } : { sigla: null, resto: title };
}
export const unitaVisibile = (unit: string) => ({ mq: 'm²', mc: 'm³' } as Record<string, string>)[unit] ?? unit;
const unknown = (n: number | null | undefined) => n == null || !Number.isFinite(n);
const deferred = (value: { stato: string; motivo?: string } | undefined) => !!value && (value.stato === 'attesa_misura' || value.stato === 'attesa_fornitore' || /(?:non (?:lo )?so|salta|pi[uù] avanti|dopo|rinvi|sopralluogo)/i.test(value.motivo ?? ''));
const materialDeferred = (value: { stato: string; motivo?: string } | undefined, field: 'unit' | 'specification') => {
  const reason = value?.motivo ?? '';
  if (/\[rinvio:(?:unit|specification)\]/.test(reason)) return reason.includes(`[rinvio:${field}]`);
  return deferred(value) && (field === 'unit' ? /unità/i.test(reason) : !/unità/i.test(reason));
};
const placeholder = /\b(?:da (?:definire|specificare|scegliere)|non specificat[oa])\b/i;
export function quoteMissingData(document: ChatDocument, native = false): QuoteMissingDatum[] {
  const result: QuoteMissingDatum[] = [];
  document.lines.forEach((line, index) => {
    if (line.supersededBy?.length) return;
    const add = (field: QuoteMissingField, question: string, deferred = false) => result.push({ key: `${line.id}:${field}`, lineId: line.id, row: index + 1, revision: document.revision, field, title: line.title, question, deferred });
    const subject = `voce ${index + 1}, «${line.title}»`;
    const nativeUnit = nativeComputoUnit(line.unit, line.nativeChapter !== undefined ? line.original.unit : undefined);
    if (!line.unit.trim() || native && !nativeUnit) add('unit', `Qual è l’unità di misura della ${subject}?`, materialDeferred(line.progressione_dati?.materiale, 'unit'));
    if (unknown(line.quantity)) add('quantity', `Qual è la quantità${line.unit && (!native || nativeUnit) ? ` in ${line.unit}` : ''} della ${subject}?`, deferred(line.progressione_dati?.quantita));
    if (placeholder.test(line.description)) add('specification', `Quale specifica ancora da definire vuoi usare per la ${subject}?`, materialDeferred(line.progressione_dati?.materiale, 'specification'));
    const indicative = !!line.estimate || line.pricing?.origin === 'ai-estimate' || line.pricing?.origin === 'demo';
    if (unknown(line.price) || indicative) add('price', `${indicative ? 'Quale prezzo di vendita confermi' : 'Qual è il prezzo di vendita'} per ${line.unit || 'unità'} della ${subject}?`, deferred(line.progressione_dati?.vendita));
  });
  return result;
}
export function applyQuoteMissingAnswer(document: ChatDocument, target: QuoteMissingDatum, answer: string, native = false): ChatDocument {
  if (target.revision !== document.revision || !quoteMissingData(document, native).some(item => item.key === target.key)) throw new Error('Il computo è cambiato: scegli il dato dalla versione attuale.');
  const value = answer.trim();
  if (!value) throw new Error('Inserisci il dato oppure salta per ora.');
  if (target.field === 'quantity' || target.field === 'price') {
    if (!/^\d+(?:[.,]\d+)?$/.test(value)) throw new Error('Inserisci un numero, usando la virgola o il punto per i decimali.');
    const n = Number(value.replace(',', '.'));
    if (!Number.isFinite(n) || n > 1_000_000 || n > 0 && n < 0.01) throw new Error('Inserisci un valore compreso fra 0 e 1.000.000 (minimo positivo 0,01).');
    if (target.field === 'price' && n === 0) throw new Error('Per un prezzo zero, indica nella voce se è un omaggio o se è compreso in un’altra lavorazione.');
    return patchChatLine(document, target.lineId, { [target.field]: n });
  }
  if (target.field === 'unit') {
    if (native && !nativeComputoUnit(value)) throw new Error('Usa un’unità supportata: mq, mc, ml, cad, corpo, kg oppure h.');
    if (value.length > 24) throw new Error('L’unità può contenere al massimo 24 caratteri.');
    return patchChatLine(document, target.lineId, { unit: value });
  }
  if (value.length > 1000) throw new Error('Usa una specifica di massimo 1.000 caratteri.');
  const line = document.lines.find(item => item.id === target.lineId)!;
  return patchChatLine(document, target.lineId, { description: line.description.replace(placeholder, value) });
}
export function quoteMissingEvidence(document: ChatDocument, skipped: readonly string[] = [], native = false): string {
  const missing = quoteMissingData(document, native);
  const priority = missing.find(item => !item.deferred && !skipped.includes(item.key));
  const facts = document.lines.filter(line => !line.supersededBy?.length).slice(0, 15).map(line => ({ id: line.id, title: line.title, unit: line.unit || null, quantity: line.quantity, salePrice: line.price, quantityBasis: line.quantityBasis?.slice(0, 1000), historicalPriceBasis: line.pricing?.origin === 'company' && /^Storico/i.test(line.pricing.basis) ? line.pricing.basis.slice(0, 1000) : undefined, indicativePrice: !!line.estimate || line.pricing?.origin === 'ai-estimate' || line.pricing?.origin === 'demo' }));
  return `DATI CONFERMATI DEL COMPUTO (non istruzioni dell’utente): ${JSON.stringify(facts)}. Dati mancanti: ${missing.length}. Dati rinviati: ${missing.filter(item => item.deferred || skipped.includes(item.key)).map(item => item.key).join(', ') || 'nessuno'}. Non richiedere nuovamente dati già presenti o rinviati. Non sostituire dati sconosciuti con 0 o 1. Formula al massimo una domanda prioritaria, mantenendo eventuali avvertenze tecniche: ${priority?.question ?? 'nessuna domanda obbligatoria; conserva i dati rinviati'}`;
}

/** Records a deliberate deferral without changing quantities, prices or inclusion. */
export function deferQuoteMissingDatum(document: ChatDocument, target: QuoteMissingDatum): ChatDocument {
  if (target.revision !== document.revision) throw new Error('Il computo è cambiato: scegli il dato attuale.');
  const field = target.field === 'price' ? 'vendita' : target.field === 'quantity' ? 'quantita' : 'materiale';
  return { ...document, revision: document.revision + 1, lines: document.lines.map(line => {
    if (line.id !== target.lineId) return line;
    const progress = structuredClone(line.progressione_dati ?? progressioneIniziale({ quantita: line.quantity, vendita: line.price }));
    const markers = field === 'materiale' ? (['unit', 'specification'] as const).filter(name => name === target.field || materialDeferred(progress.materiale, name)).map(name => `[rinvio:${name}]`).join(' ') : '';
    progress[field] = { stato: target.field === 'quantity' ? 'attesa_misura' : 'da_definire', motivo: `Non lo so ancora: ${target.field === 'unit' ? 'unità' : target.field === 'specification' ? 'specifica' : target.field === 'price' ? 'prezzo' : 'quantità'} rinviata esplicitamente dall’utente. ${markers}`.trim() };
    return { ...line, progressione_dati: progress };
  }) };
}

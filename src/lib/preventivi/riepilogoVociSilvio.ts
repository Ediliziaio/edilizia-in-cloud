import { formatCurrency } from '@/lib/formatters';
import { isListinoSourceId } from '../../../supabase/functions/_shared/quoteListinoSource';
import { chatDraftLineSelected, chatLineProgression, patchChatLine, type ChatDocument, type ChatLine } from './quoteChatDocument';
import { importoProgressivo } from './progressioneVoce';
import { provenienzaDaChat } from './provenienzaPrezzo';
import { quoteMissingData, type QuoteMissingDatum } from './quoteMissingData';
import { prezzoDalPrezzario } from './quoteProposalReview';

/**
 * Quello che la finestra «Silvio AI» dice delle voci del computo: importi di riga, somma,
 * prezzi ancora indicativi e dati mancanti (23/12/2026). La tabella, il totale e il messaggio
 * di apertura leggono da qui, così non si contraddicono.
 */
export type ComputoLineMetadata = { codice: string; capitolo: string; detrazione?: boolean; scontoPct?: number };
/** Il totale calcolato dall'editor del computo: sconto, capitoli esclusi e IVA compresi. */
export type TotaliComputo = { imponibile: number | null; iva: number | null; totale: number; sconto: number };
export type StatoVoceComputo = 'completa' | 'prezzo' | 'dati';

export const PREZZO_CONFERMATO = 'Prezzo indicativo confermato dall’utente.';

export const prezzoIndicativo = (line: ChatLine): boolean =>
  line.price != null && line.price > 0 && (line.pricing?.origin === 'ai-estimate' || line.pricing?.origin === 'demo');

export type OrigineVoce = { tipo: 'listino' | 'storico' | 'stima'; data?: string };
/** Da dove viene il prezzo, quando si può dire in due parole. Un prezzo ritoccato a mano è di chi l'ha scritto: niente. */
export function origineVoceComputo(line: ChatLine): OrigineVoce | null {
  if (line.price == null) return null;
  if (prezzoIndicativo(line)) return { tipo: 'stima' };
  if (line.pricing?.origin === 'company' && line.pricing.basis.includes('Storico preventivo')) {
    const data = /Storico preventivo del (\d\d\/\d\d\/\d{4})/.exec(line.pricing.basis)?.[1];
    return { tipo: 'storico', ...(data ? { data } : {}) };
  }
  return line.reference && isListinoSourceId(line.reference.sourceId) && line.price === line.reference.price ? { tipo: 'listino' } : null;
}

export function importoVoceComputo(line: ChatLine, meta?: ComputoLineMetadata): number | null {
  if (!line.unit.trim()) return null;
  const quantita = line.proposedCalculation ? null : line.unit.trim() === '%' && line.quantity != null ? line.quantity / 100 : line.quantity;
  return importoProgressivo({ quantita, prezzo: line.price, progressione: chatLineProgression(line), detrazione: meta?.detrazione, scontoPct: meta?.scontoPct });
}

const centesimi = (n: number) => Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100;

/** Somma delle sole voci nella bozza; quelle senza importo si contano a parte, non valgono zero. */
export function sommaVociComputo(lines: readonly ChatLine[], metadata?: Record<string, ComputoLineMetadata>) {
  let netto = 0, senzaImporto = 0, indicativi = 0;
  for (const line of lines) {
    if (!chatDraftLineSelected(line)) continue;
    const importo = importoVoceComputo(line, metadata?.[line.id]);
    if (importo === null) senzaImporto++;
    else netto += importo;
    if (prezzoIndicativo(line)) indicativi++;
  }
  return { netto: centesimi(netto), senzaImporto, indicativi };
}

/** Prezzi già scritti ma indicativi e dati che non ci sono proprio: due cose diverse da dire. */
export function contaDatiDaCompletare(document: ChatDocument, missing: readonly QuoteMissingDatum[]) {
  const lines = new Map(document.lines.map(line => [line.id, line]));
  const daConfermare = (item: QuoteMissingDatum) => item.field === 'price' && prezzoIndicativo(lines.get(item.lineId)!);
  const prezzi = missing.filter(daConfermare).length;
  return { prezzi, dati: missing.length - prezzi };
}

export function statiVociComputo(document: ChatDocument, missing: readonly QuoteMissingDatum[]): Map<string, StatoVoceComputo> {
  const stati = new Map<string, StatoVoceComputo>(document.lines.map(line => [line.id, 'completa']));
  const lines = new Map(document.lines.map(line => [line.id, line]));
  for (const item of missing) {
    if (stati.get(item.lineId) === 'dati') continue;
    stati.set(item.lineId, item.field === 'price' && prezzoIndicativo(lines.get(item.lineId)!) ? 'prezzo' : 'dati');
  }
  return stati;
}

/**
 * L'utente accetta i prezzi indicativi così come sono. Quantità e importi non cambiano: cambia solo
 * chi risponde del prezzo. Una modifica sola, così si annulla in un colpo.
 */
export function confermaPrezziIndicativi(document: ChatDocument, ids: readonly string[]): ChatDocument {
  const scelti = new Set(ids);
  let next = document;
  for (const line of document.lines) {
    if (!scelti.has(line.id) || line.supersededBy?.length || !prezzoIndicativo(line)) continue;
    next = patchChatLine(next, line.id, { price: line.price });
    next = { ...next, lines: next.lines.map(riga => {
      if (riga.id !== line.id) return riga;
      // Il prezzo calcolato dal prezzario tiene codici e conto: anche dopo la conferma si sa da dove viene.
      const conto = prezzoDalPrezzario(line) ? ` ${line.pricing!.basis.replace(' Da confermare: ', ' Da controllare: ')}` : '';
      const pricing = { origin: 'manual' as const, basis: `${PREZZO_CONFERMATO}${conto}`.slice(0, 1000) };
      return { ...riga, pricing, provenienza_prezzo: provenienzaDaChat({ ...riga, pricing }, line.provenienza_prezzo) };
    }) };
  }
  return next === document ? document : { ...next, revision: document.revision + 1 };
}

const conta = (n: number, uno: string, molti: string) => `${n} ${n === 1 ? uno : molti}`;

/** La prima frase di Silvio quando il computo ha già delle voci: dice a che punto è, non «descrivi i lavori». */
export function messaggioAperturaComputo(document: ChatDocument, netto: number): string | null {
  const voci = document.lines.filter(line => !line.supersededBy?.length).length;
  if (!voci) return null;
  const { prezzi, dati } = contaDatiDaCompletare(document, quoteMissingData(document, true));
  const frasi = [`Nel computo ${voci === 1 ? 'c’è' : 'ci sono'} già **${conta(voci, 'lavorazione', 'lavorazioni')}**${netto ? ` per **${formatCurrency(netto)}** netti` : ''}.`];
  if (dati) frasi.push(`${dati === 1 ? 'Manca' : 'Mancano'} ancora **${conta(dati, 'dato', 'dati')}** tra quantità, unità, specifiche e prezzi.`);
  if (prezzi) frasi.push(`**${prezzi === 1 ? '1 prezzo è indicativo' : `${prezzi} prezzi sono indicativi`}**: ${prezzi === 1 ? 'confermalo o correggilo' : 'confermali o correggili'} prima di mandare il preventivo.`);
  if (!dati && !prezzi) frasi.push('Quantità e prezzi ci sono tutti.');
  return `${frasi.join(' ')}\n\nDimmi cosa aggiungere, togliere o cambiare.`;
}

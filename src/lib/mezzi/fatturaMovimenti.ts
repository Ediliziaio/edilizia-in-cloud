/**
 * Dal file dei pedaggi (o del carburante) alla divisione della fattura (22/12/2026).
 *
 * Il costo è uno solo, la fattura: il file dice in che proporzione va sulle commesse. Le quote sono quindi sempre una
 * parte dell'imponibile, anche quando il file porta gli importi con l'IVA. Quello che nel file è «Spese generali» non
 * diventa una quota: resta sulla fattura, che senza commessa è già spesa generale.
 */
import { quoteDelCosto, type QuotaCommessa } from "@/lib/fatturazione/ripartizioneFattura";
import type { TipoMovimento } from "@/lib/mezzi/pedaggi";

export interface FatturaMezzi {
  id: string; numero: string | null; data: string | null; fornitore: string | null; imponibile: number; totale: number; suOrdine: boolean;
  costo: { order_id: string | null; allocations: unknown; quota_magazzino: number | null } | null;
}
const euro = (n: number) => Math.round(n * 100) / 100;

const FORNITORI: Record<TipoMovimento, RegExp> = {
  pedaggio: /telepass|autostrad|unipol(move|tech)|tangenzial|\bdkv\b|\buta\b/i,
  carburante: /\beni\b|enilive|\bq8\b|kuwait|italiana petroli|\bip\b|tamoil|shell|\besso\b|repsol|petrol|carburant|\bdkv\b|\buta\b/i,
};
export const fornitoreTipico = (nome: string | null, tipo: TipoMovimento) => FORNITORI[tipo].test(nome ?? "");

/** Il file può essere con o senza IVA: vale il confronto che ci va più vicino. Differenza positiva = fattura più alta. */
export function confrontaTotale(file: number, fatture: Pick<FatturaMezzi, "imponibile" | "totale">[]) {
  const lordo = euro(fatture.reduce((s, f) => s + f.totale, 0)), netto = euro(fatture.reduce((s, f) => s + f.imponibile, 0));
  const conIva = Math.abs(lordo - file) <= Math.abs(netto - file);
  const fattura = conIva ? lordo : netto;
  const differenza = euro(fattura - file);
  // Il file arrotonda ogni passaggio, la fattura una volta sola: pochi centesimi non sono una differenza.
  return { fattura, conIva, differenza, torna: fatture.length > 0 && Math.abs(differenza) <= Math.max(0.5, file * 0.002) };
}

/** Le quote di una fattura, al centesimo: la loro somma non supera mai la parte che spetta alle commesse. */
export function quoteFattura(commesse: { order_id: string; importo: number }[], totaleFile: number, imponibile: number): QuotaCommessa[] {
  const base = Math.abs(imponibile), valide = commesse.filter((c) => c.importo > 0);
  if (!(totaleFile > 0) || !base || !valide.length) return [];
  const parte = Math.min(1, valide.reduce((s, c) => s + c.importo, 0) / totaleFile);
  const daDare = Math.round(base * parte * 100), somma = valide.reduce((s, c) => s + c.importo, 0);
  const quote = valide.map((c) => { const esatta = (daDare * c.importo) / somma; return { order_id: c.order_id, cent: Math.floor(esatta + 1e-6), resto: esatta - Math.floor(esatta + 1e-6) }; });
  let avanzo = daDare - quote.reduce((s, q) => s + q.cent, 0);
  for (const q of [...quote].sort((a, b) => b.resto - a.resto)) { if (avanzo <= 0) break; q.cent++; avanzo--; }
  return quote.filter((q) => q.cent > 0).map((q) => ({ order_id: q.order_id, importo: q.cent / 100 }));
}

/** «divisa» = già così; «diversa» = qualcuno l'ha già messa su altre commesse, e dividerla la sostituisce. */
export function statoDivisione(f: Pick<FatturaMezzi, "imponibile" | "costo">, attese: QuotaCommessa[]): "da_dividere" | "divisa" | "diversa" {
  const ora = quoteDelCosto(f.costo);
  if (!ora.length && !(Number(f.costo?.quota_magazzino) > 0)) return "da_dividere";
  const uguali = !(Number(f.costo?.quota_magazzino) > 0) && ora.length === attese.length && attese.every((a) => {
    const q = ora.find((x) => x.order_id === a.order_id);
    return !!q && Math.abs((q.importo ?? (Math.abs(f.imponibile) * q.pct) / 100) - a.importo) < 0.015;
  });
  return uguali ? "divisa" : "diversa";
}

/** Quali spuntare all'apertura: quelle già divise così, altrimenti l'unica che torna col file. Nel dubbio nessuna. */
export function fattureProposte(fatture: FatturaMezzi[], tipo: TipoMovimento, file: number, commesse: { order_id: string; importo: number }[]): string[] {
  const libere = fatture.filter((f) => !f.suOrdine);
  const divise = libere.filter((f) => fornitoreTipico(f.fornitore, tipo) || confrontaTotale(file, [f]).torna)
    .filter((f) => statoDivisione(f, quoteFattura(commesse, file, f.imponibile)) === "divisa");
  // Con una commessa sola «tutta sua» non prova niente (può essere il canone): devono tornare anche i conti.
  if (divise.length && (commesse.length > 1 || confrontaTotale(file, divise).torna)) return divise.map((f) => f.id);
  const tornano = libere.filter((f) => fornitoreTipico(f.fornitore, tipo) && confrontaTotale(file, [f]).torna);
  return tornano.length === 1 ? [tornano[0].id] : [];
}

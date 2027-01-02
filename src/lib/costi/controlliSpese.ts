import { centesimiSpesa, type VoceArchivio } from "./speseRicevute";
import { quoteCommesse, type QuotaCommessa } from "./usciteSenzaFattura";

export const normalizzaSpesa = (s: string) =>
  s
    .toLocaleLowerCase("it")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const totaleSpese = (v: VoceArchivio[]) => v.reduce((n, r) => n + centesimiSpesa(r), 0);

export function doppioni(v: VoceArchivio[]) {
  const primo = new Map<string, string>(),
    ids = new Set<string>();
  for (const r of v) {
    const chiave = [r.documento_data || r.due_date, normalizzaSpesa(r.name), centesimiSpesa(r)].join("|");
    const id = primo.get(chiave);
    if (id) {
      ids.add(id);
      ids.add(r.id);
    } else primo.set(chiave, r.id);
  }
  return ids;
}

export function riparti(quote: QuotaCommessa[]) {
  const punti = quote.map((q) => Math.round(Number(q.pct.replace(",", ".")) * 100));
  if (
    quote.some((q) => !q.id || !/^\d{1,3}([,.]\d{1,2})?$/.test(q.pct)) ||
    new Set(quote.map((q) => q.id)).size !== quote.length ||
    punti.some((n) => n <= 0) ||
    (quote.length && punti.reduce((a, b) => a + b, 0) !== 10000)
  )
    throw Error("Scegli commesse diverse con quote positive per un totale del 100%.");
  return quoteCommesse(quote);
}

export function imponibileDaTotale(totale: number, iva: number) {
  const n = Math.round((totale * 10000) / (100 + iva));
  if (!Number.isFinite(n) || n <= 0 || Math.round((n * (100 + iva)) / 100) !== Math.round(totale * 100))
    throw Error("Controlla il totale e l’aliquota IVA.");
  return n / 100;
}

export type Anticipo = {
  id: string;
  user_id: string;
  giorno: string;
  descrizione: string | null;
  importo: number;
  stato: string;
  company_cost_id: string | null;
  expense_report_id: string | null;
  pagata_con: string;
};
export function statoAnticipo(a: Anticipo, stato?: string) {
  if (a.stato === "rimborsata") return "Rimborsata";
  if (a.stato === "rifiutata") return "Rifiutata";
  if (a.stato !== "approvata") return "Da verificare";
  if (stato === "reimbursed") return "Rimborsata";
  if (stato === "rejected") return "Nota respinta";
  return ["draft", "submitted", "approved"].includes(stato ?? "") ? "Da rimborsare" : "Stato non disponibile";
}

export function riepilogoAnticipi(righe: (Anticipo & { esito: string; persona: string })[]) {
  const gruppi = new Map<
    string,
    { nome: string; aperto: number; pagato: number; attesa: number; incerto: number; righe: typeof righe }
  >();
  for (const r of righe) {
    if (r.pagata_con !== "soldi_miei") continue;
    const g = gruppi.get(r.user_id) ?? {
      nome: r.persona,
      aperto: 0,
      pagato: 0,
      attesa: 0,
      incerto: 0,
      righe: [] as typeof righe,
    };
    const n = Math.round(Number(r.importo) * 100);
    if (r.esito === "Rimborsata") g.pagato += n;
    else if (r.esito === "Da rimborsare") g.aperto += n;
    else if (r.esito === "Da verificare") g.attesa += n;
    else if (r.esito !== "Rifiutata") g.incerto += n;
    g.righe.push(r);
    gruppi.set(r.user_id, g);
  }
  return [...gruppi.values()];
}

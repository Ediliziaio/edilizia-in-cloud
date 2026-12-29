/**
 * Filtri, ricerca e ordinamento dell'elenco «Uscite senza fattura» (11/12/2026).
 * Puri: lavorano sulle righe già caricate (poche centinaia per azienda).
 */
import { totaleConIva, daClassificare, leggiNoteUscita } from "@/lib/costi/dettaglioUscita";
import { chiaveSimile, tipoUscita, TIPI_USCITA } from "@/lib/costi/tipiUscita";
import { costruisciCsv } from "@/lib/csv";
import { numeroScritto } from "@/lib/parseDecimalIT";

export const SOGLIA_PICCOLE = 5;
export const SENZA_COMMESSA = "__senza_commessa__";

export type OrdineUscite = "data_desc" | "data_asc" | "importo_desc" | "importo_asc" | "nome" | "protocollo";

export interface FiltriUscite {
  fornitore?: string; mezzo?: string; doppioni?: boolean; verifica?: boolean;
  cerca: string;
  /** «2026» oppure vuoto = tutti gli anni. */
  anno: string;
  /** «01»…«12» oppure vuoto. */
  mese: string;
  conto: string;
  /** Un id commessa, `SENZA_COMMESSA`, oppure vuoto. */
  commessa: string;
  origine: "" | "banca" | "mano";
  pagamento: "" | "pagate" | "da_pagare";
  soloDaClassificare: boolean;
  /**
   * Le uscite fino a `SOGLIA_PICCOLE`, le commissioni da pochi centesimi: toglierle dalla vista o vedere solo quelle.
   * Fino al 29/12/2026 c'era solo «vedi queste»: chi le voleva togliere premeva il pulsante e non vedeva cambiare niente.
   */
  piccole?: "" | "nascondi" | "solo";
  /** Il tipo di spesa riconosciuto dal nome: commissioni su bonifici, bolli… (chiave di `tipiUscita`). */
  tipo?: string;
  ordine: OrdineUscite;
  /** Importi come li scrive una persona («40», «1.250,50»): vuoti o illeggibili non filtrano. */
  importoDa?: string;
  importoA?: string;
}

export const FILTRI_VUOTI: FiltriUscite = { cerca: "", anno: "", mese: "", conto: "", commessa: "", origine: "", pagamento: "", soloDaClassificare: false, ordine: "data_desc" };

export interface RigaUscitaFiltrabile {
  riscontro?: ReturnType<typeof import("./riscontroUscite").verificaUscita>;
  payment_method?: string | null; vat_rate?: number | null; paid_date?: string | null; mese_competenza?: string | null;
  name: string; amount: number; category: string | null; documento_data: string | null; due_date: string; is_paid: boolean; notes: string | null;
  order_id: string | null; allocations: Array<{ order_id: string }> | null; documento_riferimento: string | null;
  suppliers?: { name: string } | null; orders?: { order_code: string | null } | null; mezzi?: { nome: string } | null;
}

const centesimi = (testo?: string) => {
  const n = testo?.trim() ? numeroScritto(testo) : null;
  return n == null || Number.isNaN(n) ? null : Math.round(Math.abs(n) * 100);
};

/** Il filtro per importo guarda il totale IVA inclusa, che è quello uscito dal conto, senza badare al segno. Estremi compresi. */
export function nellImporto(r: { amount: number; vat_rate?: number | null }, f: Pick<FiltriUscite, "importoDa" | "importoA">): boolean {
  const da = centesimi(f.importoDa), a = centesimi(f.importoA);
  if (da == null && a == null) return true;
  const totale = Math.round(Math.abs(totaleConIva(r.amount, r.vat_rate).totale) * 100);
  return (da == null || totale >= da) && (a == null || totale <= a);
}

/** Gli importi scelti restano sul dispositivo, per azienda e persona: solo la vista, mai i dati. */
export function leggiImportiUscite(chiave: string): Pick<FiltriUscite, "importoDa" | "importoA"> {
  try {
    const v = JSON.parse(localStorage.getItem(chiave) || "{}");
    const testo = (x: unknown) => (typeof x === "string" && centesimi(x) != null ? x : "");
    return { importoDa: testo(v?.importoDa), importoA: testo(v?.importoA) };
  } catch { return { importoDa: "", importoA: "" }; }
}

const giorno = (r: RigaUscitaFiltrabile) => r.documento_data ?? r.due_date;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Senza segno: uno storno da −500 € non è una spesa piccola. */
export const uscitaPiccola = (r: { amount: number }) => Math.abs(Number(r.amount)) <= SOGLIA_PICCOLE;

export function filtriAttivi(f: FiltriUscite): number {
  return [centesimi(f.importoDa) != null, centesimi(f.importoA) != null, f.tipo, f.piccole, f.verifica, f.fornitore, f.mezzo, f.doppioni, f.cerca.trim(), f.anno, f.mese, f.conto, f.commessa, f.origine, f.pagamento, f.soloDaClassificare ? "x" : ""].filter(Boolean).length;
}

export function commesseDellaRiga(r: RigaUscitaFiltrabile): string[] {
  if (Array.isArray(r.allocations) && r.allocations.length) return r.allocations.map((a) => a.order_id);
  return r.order_id ? [r.order_id] : [];
}

export function filtraUscite<T extends RigaUscitaFiltrabile>(righe: readonly T[], f: FiltriUscite, nomeCommessa: (id: string) => string = () => ""): T[] {
  const parole = norm(f.cerca).split(/[\s_]+/).filter(Boolean);
  const fuori = righe.filter((r) => {
    if (f.fornitore && r.suppliers?.name !== f.fornitore) return false;
    if (f.mezzo && r.mezzi?.nome !== f.mezzo) return false;
    const g = giorno(r);
    if (f.anno && g.slice(0, 4) !== f.anno) return false;
    if (f.mese && g.slice(5, 7) !== f.mese) return false;
    if (f.conto && (r.category ?? "") !== f.conto) return false;
    if (f.commessa) {
      const ids = commesseDellaRiga(r);
      if (f.commessa === SENZA_COMMESSA ? ids.length > 0 : !ids.includes(f.commessa)) return false;
    }
    const daBanca = !!leggiNoteUscita(r.notes).movimentoBancaId;
    if (f.origine === "banca" && !daBanca) return false;
    if (f.origine === "mano" && daBanca) return false;
    if (f.pagamento === "pagate" && !r.is_paid) return false;
    if (f.pagamento === "da_pagare" && r.is_paid) return false;
    if (f.verifica && !r.riscontro?.verifica) return false;
    if (f.tipo && tipoUscita(r)?.chiave !== f.tipo) return false;
    if (f.piccole && uscitaPiccola(r) !== (f.piccole === "solo")) return false;
    if (!nellImporto(r, f)) return false;
    if (f.soloDaClassificare && !daClassificare(r.category)) return false;
    if (parole.length) {
      const testo = norm([r.riscontro?.protocollo, r.riscontro?.cantiere, r.payment_method, r.riscontro?.scritture, r.name, r.documento_riferimento, r.category, r.suppliers?.name, r.mezzi?.nome, r.orders?.order_code, leggiNoteUscita(r.notes).testo, ...commesseDellaRiga(r).map(nomeCommessa)].filter(Boolean).join(" "));
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    return true;
  });
  const cmp: Record<OrdineUscite, (a: T, b: T) => number> = {
    protocollo: (a, b) => (b.riscontro?.protocollo ?? "").localeCompare(a.riscontro?.protocollo ?? "", "it", { numeric: true }),
    data_desc: (a, b) => giorno(b).localeCompare(giorno(a)),
    data_asc: (a, b) => giorno(a).localeCompare(giorno(b)),
    importo_desc: (a, b) => b.amount - a.amount,
    importo_asc: (a, b) => a.amount - b.amount,
    nome: (a, b) => a.name.localeCompare(b.name, "it"),
  };
  return [...fuori].sort(cmp[f.ordine]);
}

/** Totale in centesimi, per non portarsi dietro gli errori dei decimali. */
export const totaleUscite = (righe: readonly RigaUscitaFiltrabile[]) => righe.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0) / 100;

export function opzioniUscite(righe: readonly RigaUscitaFiltrabile[]) {
  return {
    anni: [...new Set(righe.map((r) => giorno(r).slice(0, 4)))].sort().reverse(),
    conti: [...new Set(righe.map((r) => r.category ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "it")),
    commesse: [...new Set(righe.flatMap(commesseDellaRiga))],
    daClassificare: righe.filter((r) => daClassificare(r.category)).length,
    tipi: TIPI_USCITA.map((x) => ({ ...x, n: righe.filter((r) => tipoUscita(r)?.chiave === x.chiave).length })).filter((x) => x.n > 0),
    piccole: righe.filter(uscitaPiccola).length,
    senzaCommessa: righe.filter((r) => commesseDellaRiga(r).length === 0).length,
  };
}

/** L'elenco filtrato come CSV per il commercialista: una riga per uscita, importi all'italiana. */
export function csvUscite(righe: readonly RigaUscitaFiltrabile[], nomeCommessa: (id: string) => string = () => ""): string {
  const euro = (n: number) => n.toFixed(2).replace(".", ",");
  return costruisciCsv(righe, [
    { label: "Data", valore: (r) => giorno(r) },
    { label: "Descrizione", valore: (r) => r.name },
    { label: "Conto di costo", valore: (r) => r.category },
    { label: "Imponibile", valore: (r) => euro(Number(r.amount)) },
    { label: "Fornitore o ente", valore: (r) => r.suppliers?.name },
    { label: "Commesse", valore: (r) => commesseDellaRiga(r).map(nomeCommessa).filter(Boolean).join(" + ") || r.orders?.order_code },
    { label: "Mezzo", valore: (r) => r.mezzi?.nome },
    { label: "Riferimento", valore: (r) => r.documento_riferimento },
    { label: "Origine", valore: (r) => (leggiNoteUscita(r.notes).movimentoBancaId ? "Banca" : "A mano") },
    { label: "Pagamento", valore: (r) => (r.is_paid ? "Pagata" : "Da pagare") },
    { label: "Protocollo interno", valore: r => r.riscontro?.protocollo },
    { label: "IVA", valore: r => euro(totaleConIva(r.amount, r.vat_rate).iva) },
    { label: "Totale", valore: r => euro(totaleConIva(r.amount, r.vat_rate).totale) },
    { label: "Scadenza", valore: r => r.due_date },
    { label: "Pagata il", valore: r => r.paid_date },
    { label: "Competenza", valore: r => r.mese_competenza },
    { label: "Prima nota", valore: r => r.riscontro?.prima },
    { label: "Saldo prima nota", valore: r => r.riscontro?.netto == null ? "" : euro(Number(r.riscontro.netto)) },
    { label: "Contabilità generale", valore: r => r.riscontro?.contabile },
    { label: "Prot. cantiere", valore: r => r.riscontro?.cantiere },
    { label: "Pagato", valore: r => r.riscontro?.pagato == null ? "" : euro(Number(r.riscontro.pagato)) },
    { label: "Residuo", valore: r => r.riscontro?.residuo == null ? "" : euro(Number(r.riscontro.residuo)) },
    { label: "Modalità", valore: r => r.payment_method },
    { label: "Stato", valore: r => r.riscontro?.stato },
    { label: "Lettura", valore: r => r.riscontro?.letta == null ? "" : r.riscontro.letta ? "Letta" : "Non letta" },
    { label: "Verifica", valore: r => r.riscontro?.esito },
    { label: "Allegati", valore: r => r.riscontro?.allegati?.toString() },
    { label: "Scritture", valore: r => r.riscontro?.scritture },
  ]);
}

/** Le altre uscite con lo stesso nome-tipo e ancora da classificare: candidate a prendere lo stesso conto. */
export function usciteSimili<T extends RigaUscitaFiltrabile & { id: string }>(righe: readonly T[], base: T): T[] {
  const chiave = chiaveSimile(base.name);
  if (!chiave) return [];
  return righe.filter((r) => r.id !== base.id && daClassificare(r.category) && chiaveSimile(r.name) === chiave);
}

export type PerConfronto = { fornitore_id?: string | null; numero_fattura: string; data_fattura: string; totale_documento: number | null; tipo_documento: string; stato: string };
type Importi = { amount: number; vat_rate?: number | null; is_paid: boolean };
export function totaliVista(righe: Importi[]) {
  let iva = 0, totale = 0, saldate = 0;
  for (const r of righe) {
    const v = totaleConIva(r.amount, r.vat_rate);
    iva += Math.round(v.iva * 100);
    totale += Math.round(v.totale * 100);
    if (r.is_paid) saldate += Math.round(v.totale * 100);
  }
  return { iva: iva / 100, totale: totale / 100, saldate: saldate / 100, aperte: (totale - saldate) / 100 };
}

// Solo avvisi, mai una compensazione automatica.
export function confrontaDocumenti(uscite: (Importi & { id: string; supplier_id: string | null; documento_data: string | null; due_date: string })[], fatture: PerConfronto[]) {
  const indice = new Map<string, string[]>();
  const chiave = (id: string, data: string, importo: number) => [id, data, Math.round(importo * 100)].join("|");
  for (const f of fatture) {
    if (!f.fornitore_id || !f.totale_documento || ["TD04", "TD08"].includes(f.tipo_documento) || f.stato === "rifiutata") continue;
    const k = chiave(f.fornitore_id, f.data_fattura, f.totale_documento);
    indice.set(k, [...(indice.get(k) ?? []), f.numero_fattura]);
  }
  const esiti = new Map<string, string[]>();
  for (const u of uscite) {
    if (!u.supplier_id) continue;
    const lista = indice.get(chiave(u.supplier_id, u.documento_data ?? u.due_date, totaleConIva(u.amount, u.vat_rate).totale));
    if (lista) esiti.set(u.id, lista);
  }
  return esiti;
}

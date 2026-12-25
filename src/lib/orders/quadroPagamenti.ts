import { leggiCreditiMisura } from './importiFinanziari';
/**
 * Quadro incassi e pagamenti della commessa (Economia → Incassi e Fatture e costi).
 * I dati li calcola commessa_quadro_pagamenti() nel database; qui solo totali,
 * etichette e filtri, senza regole nuove sui soldi.
 */

export type CategoriaUscita = "materiali" | "subappalti" | "professionisti" | "noleggi" | "extra";
export type StatoUscita = "scaduto" | "da_pagare" | "parziale" | "fattura_da_arrivare" | "da_maturare" | "pagato";

export interface RataCliente {
  id: string;
  label: string | null;
  type: string | null;
  amount: number;
  is_paid: boolean;
  paid_date: string | null;
  expected_date: string | null;
  fattura: string | null;
  scaduta: boolean;
  incassato?: number;
  residuo?: number;
}

export interface SalCliente {
  id: string;
  numero_sal: number | null;
  data_emissione: string | null;
  stato: string | null;
  /** Cumulativo senza IVA (com'è il SAL). */
  importo_totale: number | null;
  /** La quota di questo SAL (cumulativo meno il precedente), senza e con IVA. */
  importo_sal?: number | null;
  importo_sal_ivato?: number | null;
  iva_pct?: number | null;
  rata: string | null;
  incassato: boolean | null;
}

export interface Uscita {
  chiave: string;
  categoria: CategoriaUscita;
  controparte: string | null;
  descrizione: string | null;
  riferimento: string | null;
  importo: number;
  fatture: string | null;
  senza_fattura: boolean;
  ha_ricevuta: boolean;
  pagato: number;
  pagato_il: string | null;
  residuo: number;
  scadenza: string | null;
  stato: StatoUscita;
  ripartito: boolean;
  quota_pct: number;
  origine_tipo: "costo" | "oda" | "subappalto" | "ditta";
  origine_id: string;
  contratto: number | null;
  maturato_lordo: number | null;
  ritenute: number | null;
  /** Subappalti e ditte: l'IVA aggiunta all'importo, e se è in reverse charge (la versa l'impresa). */
  iva_pct?: number | null;
  reverse_charge?: boolean | null;
  /** Reverse charge: l'IVA che versa l'impresa, a parte (importo e pagato restano l'imponibile). */
  iva_da_versare?: number | null;
}

export interface QuadroPagamenti {
  incassi_unita?: {incassato:number;residuo:number;scaduto:number;generale_id:string|null;da_collegare:number} | null;
  crediti_misura?: import('./importiFinanziari').CreditiMisura | null;
  oggi: string;
  rate: RataCliente[];
  sal_cliente: SalCliente[];
  uscite: Uscita[];
  mezzi_stimati: { costo: number | null; mezzi: number | null; giorni: number | null } | null;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const tondo = (v: number) => Math.round(v * 100) / 100;

/** Numeri dal JSON del database (numeric arriva come numero o stringa). */
export function normalizzaQuadro(raw: unknown): QuadroPagamenti | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Partial<QuadroPagamenti>;
  return {
    incassi_unita:q.incassi_unita ? {...q.incassi_unita,incassato:n(q.incassi_unita.incassato),residuo:n(q.incassi_unita.residuo),scaduto:n(q.incassi_unita.scaduto),da_collegare:n(q.incassi_unita.da_collegare)} : null,
    crediti_misura: leggiCreditiMisura((raw as Record<string,unknown>).crediti_misura),
    oggi: String(q.oggi ?? ""),
    rate: (q.rate ?? []).map((r) => ({ ...r, amount: n(r.amount), is_paid: !!r.is_paid, scaduta: !!r.scaduta })),
    sal_cliente: (q.sal_cliente ?? []).map((s) => ({ ...s, importo_totale: s.importo_totale == null ? null : n(s.importo_totale),
      importo_sal: s.importo_sal == null ? null : n(s.importo_sal), importo_sal_ivato: s.importo_sal_ivato == null ? null : n(s.importo_sal_ivato),
      iva_pct: s.iva_pct == null ? null : n(s.iva_pct) })),
    uscite: (q.uscite ?? []).map((u) => ({
      ...u,
      importo: n(u.importo), pagato: n(u.pagato), residuo: n(u.residuo), quota_pct: n(u.quota_pct),
      contratto: u.contratto == null ? null : n(u.contratto),
      maturato_lordo: u.maturato_lordo == null ? null : n(u.maturato_lordo),
      ritenute: u.ritenute == null ? null : n(u.ritenute),
      iva_pct: u.iva_pct == null ? null : n(u.iva_pct),
      iva_da_versare: u.iva_da_versare == null ? null : n(u.iva_da_versare),
    })),
    mezzi_stimati: q.mezzi_stimati ?? null,
  };
}

export interface TotaliQuadro {
  incassato: number;
  daIncassare: number;
  incassoScaduto: number;
  pagato: number;
  daPagare: number;
  pagamentoScaduto: number;
  /** Ordini d'acquisto senza fattura: soldi impegnati che non sono ancora un debito. */
  impegnato: number;
  /** Incassato − pagato: quanto la commessa ha messo (o tolto) in cassa finora. */
  cassa: number;
}

export function totaliQuadro(q: Pick<QuadroPagamenti, "rate" | "uscite"> & Pick<QuadroPagamenti,'crediti_misura'|'incassi_unita'>): TotaliQuadro {
  const t = { incassato: 0, daIncassare: 0, incassoScaduto: 0, pagato: 0, daPagare: 0, pagamentoScaduto: 0, impegnato: 0 };
  for (const r of q.rate) {
    if (r.incassato != null) { t.incassato+=n(r.incassato);t.daIncassare+=n(r.residuo);if(r.scaduta)t.incassoScaduto+=n(r.residuo); }
    else if (r.is_paid) t.incassato += r.amount;
    else {
      t.daIncassare += r.amount;
      if (r.scaduta) t.incassoScaduto += r.amount;
    }
  }
  if(q.incassi_unita) {
    t.incassato=q.incassi_unita.incassato;t.daIncassare=q.incassi_unita.residuo;t.incassoScaduto=q.incassi_unita.scaduto;
  }
  if(q.crediti_misura) {
    t.incassato=q.crediti_misura.incassato;
    t.daIncassare=q.crediti_misura.residuo;
    t.incassoScaduto=q.crediti_misura.scaduto;
  }
  for (const u of q.uscite) {
    if (u.stato === "fattura_da_arrivare") { t.impegnato += u.importo; continue; }
    t.pagato += u.pagato;
    t.daPagare += u.residuo;
    if (u.stato === "scaduto") t.pagamentoScaduto += u.residuo;
  }
  const r = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, tondo(v)])) as Omit<TotaliQuadro, "cassa">;
  return { ...r, cassa: tondo(r.incassato - r.pagato) };
}

export const CATEGORIE: Array<{ value: CategoriaUscita; label: string }> = [
  { value: "materiali", label: "Materiali e fornitori" },
  { value: "subappalti", label: "Subappalti e ditte" },
  { value: "professionisti", label: "Professionisti" },
  { value: "noleggi", label: "Noleggi e mezzi" },
  { value: "extra", label: "Costi extra" },
];

export const STATO_USCITA: Record<StatoUscita, { label: string; classe: string }> = {
  scaduto: { label: "Scaduto", classe: "bg-red-100 text-red-800" },
  da_pagare: { label: "Da pagare", classe: "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" },
  parziale: { label: "Pagato in parte", classe: "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" },
  fattura_da_arrivare: { label: "Fattura da arrivare", classe: "bg-blue-50 text-blue-800" },
  da_maturare: { label: "Da maturare", classe: "bg-slate-100 text-slate-700" },
  pagato: { label: "Pagato", classe: "bg-green-50 text-green-800" },
};

export type FiltroUscite = "aperte" | "maturare" | "scadute" | "tutte" | CategoriaUscita;

const daMaturare = (u: Uscita) => u.stato === "da_maturare" && !(u.residuo > 0);
export function filtraUscite(uscite: Uscita[], filtro: FiltroUscite): Uscita[] {
  if (filtro === "tutte") return uscite;
  // Un contratto di subappalto senza SAL non è ancora un debito: sta in «Da maturare», non fra i «Da pagare».
  if (filtro === "aperte") return uscite.filter((u) => u.stato !== "pagato" && !daMaturare(u));
  if (filtro === "maturare") return uscite.filter(daMaturare);
  if (filtro === "scadute") return uscite.filter((u) => u.stato === "scaduto");
  return uscite.filter((u) => u.categoria === filtro);
}

/** Quante voci per categoria e quanto resta da pagare: per i pulsanti del filtro. */
export function riepilogoCategorie(uscite: Uscita[]) {
  return CATEGORIE.map((c) => {
    const righe = uscite.filter((u) => u.categoria === c.value);
    return { ...c, voci: righe.length, residuo: tondo(righe.reduce((s, u) => s + (u.stato === "fattura_da_arrivare" ? 0 : u.residuo), 0)) };
  }).filter((c) => c.voci > 0);
}

/** Che documento c'è dietro la riga, in parole. */
export function documentoUscita(u: Uscita): string {
  if (u.origine_tipo === "oda") return "Fattura da arrivare";
  if (u.origine_tipo === "subappalto") return u.fatture ?? "Nessun SAL";
  if (u.fatture) return `Fattura ${u.fatture}`;
  if (u.senza_fattura) return u.ha_ricevuta ? "Senza fattura · ricevuta allegata" : "Senza fattura";
  return "Fattura non collegata";
}

export function statoRata(r: RataCliente): { label: string; classe: string } {
  if (r.is_paid) return { label: "Incassata", classe: "bg-green-50 text-green-800" };
  if (r.scaduta) return { label: "Scaduta", classe: "bg-red-100 text-red-800" };
  return { label: "Da incassare", classe: "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" };
}

/** Le uscite sono finanziarie. In previsione serve il residuo imponibile prima delle ritenute. */
export function residuoSubappaltiNetto(uscite: readonly Uscita[]): number | null {
  let cent = 0;
  for (const u of uscite) {
    if (u.origine_tipo !== "subappalto" || u.contratto == null) continue;
    if (u.maturato_lordo == null || (!u.reverse_charge && (u.iva_pct == null || u.iva_pct < 0))) return null;
    const fattore = u.reverse_charge ? 1 : 1 + Number(u.iva_pct) / 100;
    const netto = (n: number) => Math.round(n * 100 / fattore);
    cent += Math.max(0, netto(u.contratto) - netto(u.maturato_lordo));
  }
  return Number.isSafeInteger(cent) ? cent / 100 : null;
}

// src/lib/orders/generali/pianoLettura.ts
// Dal database al piano economico, senza fidarsi della forma: righe di
// generale_piano_versioni / generale_piano_voci / generale_fotografie, la risposta di
// commessa_generale_piano_reale e, se il modulo Unità c'è già, unita_immobiliari.
import { prezzoCorrente } from "./unita";
import { isCategoriaPiano, type TipoVoce } from "@/lib/orders/generali/pianoCategorie";
import type { DatiUnita, Incasso, PagamentoRiga, RigaReale, ScadenzaIncassoPiano, VocePiano } from "@/lib/orders/generali/pianoConti";
import { closed as scadenzaChiusa } from "@/lib/finance/forecastLedger";
import { MOVIMENTO_PREVISTO } from "./movimentiFonti";
import { aliquotaValida, type IvaRiga } from "./pianoIva";

export type StatoVersione = "bozza" | "approvata" | "superata";

import type { Metodo } from "./verificaMargini";
export interface VersionePiano {
  criteri?: Record<string,Metodo>;
  id: string;
  numero: number;
  stato: StatoVersione;
  nota: string | null;
  approvataIl: string | null;
  creataIl: string | null;
}

/** «Versione 2 approvata», «Versione 3 in bozza», «Versione 1 superata»: nei PDF e negli storici. */
export function nomeVersionePiano(v: Pick<VersionePiano, "numero" | "stato">): string {
  return `Versione ${v.numero}${v.stato === "approvata" ? " approvata" : v.stato === "bozza" ? " in bozza" : " superata"}`;
}

export interface CategoriaAzienda { chiave: string; etichetta: string }

export interface RealePiano {
  oggi: string;
  permessi: { costi: boolean; importi: boolean };
  righe: RigaReale[];
  incassi: Incasso[];
  categorie: CategoriaAzienda[];
}

export interface FotografiaPiano {
  mese: string;
  aggiornataIl?: string | null;
  versioneNumero: number | null;
  versioneStato: string | null;
  ricaviPrevisti: number;
  costiPrevisti: number;
  ricaviReali: number;
  costiReali: number;
  ricaviStima: number;
  costiStima: number;
  capitaleMassimoPrevisto: number;
  capitaleInvestito: number;
  origine: "automatica" | "manuale";
}

type Riga = Record<string, unknown>;

const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const testo = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const tipoVoce = (v: unknown): TipoVoce | null => (v === "ricavo" || v === "costo" ? v : null);
/** «2027-03-01» → «2027-03». */
export const meseDaData = (v: unknown): string | null => {
  const t = testo(v);
  return t && !t.startsWith("9999") && /^\d{4}-(0[1-9]|1[0-2])(?:-|$)/.test(t) ? t.slice(0, 7) : null;
};
/** «2027-03» → «2027-03-01» (la colonna `mese` è una data, primo giorno del mese). */
export const dataDaMese = (mese: string | null): string | null => (mese && /^\d{4}-\d{2}$/.test(mese) ? `${mese}-01` : null);

const righe = (v: unknown): Riga[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Riga[]) : []);

export function leggiVersioni(data: unknown): VersionePiano[] {
  return righe(data)
    .filter((r) => typeof r.id === "string")
    .map((r): VersionePiano => ({
      id: r.id as string,
      ...(r.criteri_residui && typeof r.criteri_residui === "object" && !Array.isArray(r.criteri_residui)
        ? {criteri: r.criteri_residui as Record<string,Metodo>} : {}),
      numero: numero(r.numero) ?? 0,
      stato: r.stato === "approvata" || r.stato === "superata" ? r.stato : "bozza",
      nota: testo(r.nota),
      approvataIl: testo(r.approvata_at),
      creataIl: testo(r.created_at),
    }))
    .sort((a, b) => b.numero - a.numero);
}

export function leggiVoci(data: unknown): VocePiano[] {
  return righe(data)
    .filter((r) => typeof r.id === "string" && tipoVoce(r.tipo) && isCategoriaPiano(r.categoria))
    .map((r): VocePiano => ({
      id: r.id as string,
      tipo: tipoVoce(r.tipo)!,
      categoria: r.categoria as VocePiano["categoria"],
      descrizione: typeof r.descrizione === "string" ? r.descrizione : "",
      importo: numero(r.importo) ?? 0,
      mese: meseDaData(r.mese),
      durataMesi: Math.max(1, Math.round(numero(r.durata_mesi) ?? 1)),
      figliaId: testo(r.figlia_id),
      categorieCosto: Array.isArray(r.categorie_costo) ? r.categorie_costo.filter((c): c is string => typeof c === "string") : [],
      aFinire: numero(r.a_finire),
      nota: testo(r.nota),
      ordine: numero(r.ordine) ?? 0,
      origineId: testo(r.origine_id),
      stato: r.stato_voce === "provvisoria" ? "provvisoria" : r.stato_voce === "definitiva" ? "definitiva" : null,
      aliquotaIva: aliquotaValida(r.aliquota_iva),
    }))
    .sort((a, b) => a.ordine - b.ordine);
}

export function leggiReale(data: unknown): RealePiano {
  const d = (data && typeof data === "object" ? data : {}) as Riga;
  const p = (d.permessi && typeof d.permessi === "object" ? d.permessi : {}) as Riga;
  const oggi = testo(d.oggi) ?? new Date().toISOString().slice(0, 10);
  return {
    oggi,
    permessi: { costi: p.costi === true, importi: p.importi === true },
    righe: righe(d.righe)
      .filter((r) => typeof r.id === "string" && typeof r.order_id === "string" && tipoVoce(r.tipo) && numero(r.importo) !== null)
      .filter(r => r.fonte !== "debito" || (!(testo(r.descrizione) ?? "").includes(MOVIMENTO_PREVISTO) && (!testo(r.data) || String(r.data) <= oggi)))
      .map((r) => ({
        id: r.id as string,
        fonte: testo(r.fonte) ?? "spesa",
        rifId: testo(r.rif_id),
        orderId: r.order_id as string,
        data: testo(r.data),
        tipo: tipoVoce(r.tipo)!,
        chiave: testo(r.chiave) ?? "altro",
        categoria: testo(r.categoria),
        descrizione: testo(r.descrizione) ?? "",
        importo: numero(r.importo)!,
        voceId: testo(r.voce_id),
      })),
    incassi: righe(d.incassi)
      .filter((r) => numero(r.importo) !== null)
      .map((r) => ({ fatturaId: testo(r.fattura_id) ?? "", data: testo(r.data), importo: numero(r.importo)! })),
    categorie: righe(d.categorie)
      .filter((r) => testo(r.chiave) && testo(r.etichetta))
      .map((r) => ({ chiave: r.chiave as string, etichetta: r.etichetta as string })),
  };
}

/** La risposta di `commessa_generale_piano_pagato`: quanto è pagato di ogni riga del reale. */
export function leggiPagamenti(data: unknown): PagamentoRiga[] {
  const d = (data && typeof data === "object" ? data : {}) as Riga;
  return righe(d.pagamenti)
    .filter((r) => testo(r.riga_id) && tipoVoce(r.tipo) && numero(r.importo) !== null)
    .map((r) => ({
      rigaId: r.riga_id as string,
      fonte: testo(r.fonte) ?? "",
      tipo: tipoVoce(r.tipo)!,
      data: testo(r.data),
      importo: numero(r.importo)!,
    }));
}

/** La risposta di `commessa_generale_piano_iva`: l'IVA del fatturato, riga per riga. */
export function leggiIva(data: unknown): IvaRiga[] {
  const d = (data && typeof data === "object" ? data : {}) as Riga;
  return righe(d.iva)
    .filter((r) => testo(r.riga_id))
    .map((r) => ({ rigaId: r.riga_id as string, iva: numero(r.iva), quota: numero(r.quota) }))
    .filter((r) => r.iva !== null || r.quota !== null);
}

export interface FatturaConScadenza {
  id: string;
  due_date: string | null;
}

export interface RataIncassoPiano {
  invoice_id: string | null;
  due_date: string | null;
  amount: number | null;
  paid_amount: number | null;
  status: string;
  rata_numero: number | null;
}

/** I residui lordi delle rate distribuiscono il netto della fattura fra le sue date. */
export function leggiScadenzeIncasso(fatture: FatturaConScadenza[], rate: RataIncassoPiano[]) {
  const ratePerFattura = new Map<string, RataIncassoPiano[]>();
  for (const rata of rate) {
    if (!rata.invoice_id) continue;
    const gruppo = ratePerFattura.get(rata.invoice_id);
    if (gruppo) gruppo.push(rata);
    else ratePerFattura.set(rata.invoice_id, [rata]);
  }
  const scadenze = new Map<string, ScadenzaIncassoPiano[]>();
  for (const fattura of fatture) {
    const mese = meseDaData(fattura.due_date);
    const collegate = ratePerFattura.get(fattura.id) ?? [];
    const numerate = collegate.filter(rata => rata.rata_numero != null);
    const aperte = (numerate.length ? numerate : collegate).flatMap(rata => {
      const peso = (numero(rata.amount) ?? 0) - (numero(rata.paid_amount) ?? 0);
      return !scadenzaChiusa(rata.status) && peso > 0 ? [{ mese: meseDaData(rata.due_date) ?? mese, peso }] : [];
    });
    if (aperte.length) scadenze.set(fattura.id, aperte);
    else if (mese) scadenze.set(fattura.id, [{ mese, peso: 1 }]);
  }
  return scadenze;
}

export function leggiFotografie(data: unknown): FotografiaPiano[] {
  return righe(data)
    .filter((r) => meseDaData(r.mese))
    .map((r) => ({
      mese: meseDaData(r.mese)!,
      aggiornataIl: testo(r.updated_at),
      versioneNumero: numero(r.versione_numero),
      versioneStato: testo(r.versione_stato),
      ricaviPrevisti: numero(r.ricavi_previsti) ?? 0,
      costiPrevisti: numero(r.costi_previsti) ?? 0,
      ricaviReali: numero(r.ricavi_reali) ?? 0,
      costiReali: numero(r.costi_reali) ?? 0,
      ricaviStima: numero(r.ricavi_stima) ?? 0,
      costiStima: numero(r.costi_stima) ?? 0,
      capitaleMassimoPrevisto: numero(r.capitale_massimo_previsto) ?? 0,
      capitaleInvestito: numero(r.capitale_investito) ?? 0,
      origine: r.origine === "manuale" ? "manuale" as const : "automatica" as const,
    }))
    .sort((a, b) => a.mese.localeCompare(b.mese));
}

/** Le colonne che possono legare un'unità alla sua commessa: il modulo Unità ne usa una. */
const COLONNE_FIGLIA = ["order_id", "commessa_id", "figlia_id"] as const;

/** Millesimi e m² commerciali per commessa figlia, da unita_immobiliari (se la tabella c'è). */
export function leggiUnita(data: unknown): Map<string, DatiUnita> {
  const mappa = new Map<string, DatiUnita>();
  for (const r of righe(data)) {
    const chiave = COLONNE_FIGLIA.map((c) => testo(r[c])).find(Boolean);
    if (!chiave) continue;
    const prima = mappa.get(chiave);
    const mq = numero(r.mq_commerciali);
    const millesimi = numero(r.millesimi);
    const statoVendita = testo(r.stato_vendita);
    const meseRogito = statoVendita === "rogitata" ? null : meseDaData(r.rogito_previsto);
    const incassiIds = righe(r.movimenti).flatMap(m => typeof m.id === "string" ? [m.id] : []);
    // Una figlia con più righe (non dovrebbe: è 1:1) somma i suoi valori.
    mappa.set(chiave, {
      ...("prezzo_listino" in r ? { prezzoCorrente: prezzoCorrente({
        listino: numero(r.prezzo_listino), trattato: numero(r.prezzo_trattato), rogito: numero(r.prezzo_rogito),
      }) } : {}),
      mq: mq === null ? prima?.mq ?? null : (prima?.mq ?? 0) + mq,
      millesimi: millesimi === null ? prima?.millesimi ?? null : (prima?.millesimi ?? 0) + millesimi,
      ...(meseRogito ? { meseRogito } : {}),
      ...(statoVendita ? { statoVendita } : {}),
      ...(incassiIds.length ? { incassiIds } : {}),
    });
  }
  return mappa;
}

/**
 * Il conto di costo di un'uscita della commessa (18/12/2026).
 *
 * L'elenco delle uscite diceva solo la famiglia (materiali, subappalti…), decisa dal tipo di
 * fornitore: una fattura con calcestruzzo e pompaggio finiva tutta sotto «Materiali». Il conto
 * vero c'è già, riga per riga, sulla fattura ricevuta (`conti_righe`) e arriva sul costo come
 * `ripartizione_categorie`: qui lo si porta sull'uscita, in proporzione al suo importo.
 *
 * Modulo puro: niente React, niente Supabase.
 */
import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import type { Uscita } from "./quadroPagamenti";

export const SENZA_CONTO = "da_classificare";

export interface CostoConConto { id: string; category: string | null; ripartizione_categorie?: unknown }
export interface ParteConto { conto: string; importo: number }
export interface ContoUscita {
  parti: ParteConto[];
  /** La fattura ricevuta dietro il costo: da lì si corregge il conto riga per riga. */
  fatturaId: string | null;
  /** true = il conto viene dal costo o dalle righe della fattura; false = dedotto dal tipo di uscita. */
  letto: boolean;
}

const tondo = (v: number) => Math.round(v * 100) / 100;

/** Senza un costo dietro (ordine non fatturato, contratto di subappalto) il conto è quello del tipo di uscita. */
const DEDOTTO: Record<Uscita["origine_tipo"], string | null> = { oda: "materiali", subappalto: "subappalti", ditta: "subappalti", costo: null };

export function contoDiUscita(u: Uscita, costo?: CostoConConto | null, fatturaId: string | null = null): ContoUscita {
  if (u.origine_tipo !== "costo" || !costo) {
    return { parti: [{ conto: DEDOTTO[u.origine_tipo] ?? SENZA_CONTO, importo: tondo(u.importo) }], fatturaId: null, letto: false };
  }
  const parti = partiPerCategoria(costo, u.importo).map((p) => ({ conto: p.categoria ?? SENZA_CONTO, importo: tondo(p.importo) }));
  // L'arrotondamento delle parti non deve cambiare il totale della riga.
  const scarto = tondo(u.importo - parti.reduce((s, p) => s + p.importo, 0));
  if (scarto !== 0 && parti.length > 0) parti[0] = { ...parti[0], importo: tondo(parti[0].importo + scarto) };
  return { parti: parti.sort((a, b) => b.importo - a.importo), fatturaId, letto: true };
}

/** Quanto pesa ogni conto di costo sulle uscite mostrate: somma sempre al totale degli importi. */
export function riepilogoPerConto(uscite: Uscita[], conti: Record<string, ContoUscita | undefined>): Array<ParteConto & { voci: number }> {
  const per = new Map<string, { importo: number; voci: number }>();
  for (const u of uscite) {
    for (const p of (conti[u.chiave] ?? contoDiUscita(u)).parti) {
      const x = per.get(p.conto) ?? { importo: 0, voci: 0 };
      per.set(p.conto, { importo: x.importo + p.importo, voci: x.voci + 1 });
    }
  }
  return [...per.entries()].map(([conto, x]) => ({ conto, importo: tondo(x.importo), voci: x.voci })).sort((a, b) => b.importo - a.importo);
}

/** L'uscita tocca questo conto (anche solo con una parte). */
export const uscitaNelConto = (c: ContoUscita | undefined, conto: string) => !!c?.parti.some((p) => p.conto === conto);

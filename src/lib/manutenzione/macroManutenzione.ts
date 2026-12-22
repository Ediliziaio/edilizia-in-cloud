// src/lib/manutenzione/macroManutenzione.ts
// Le manutenzioni di una commessa «Manutenzioni»: mette insieme le commesse dentro (codice, costi)
// con la loro scheda (scadenza, contratto, interventi aperti). Solo conti: niente React né database.
import type { FigliaGenerale } from "@/lib/orders/commesseGenerali";
import { statoManutenzione, type StatoManutenzione } from "./statoManutenzione";

export interface ImpiantoMacro { id: string; commessa_manutenzione_id: string; attivo: boolean | null; cliente: string | null }
export interface PianoMacro { impianto_id: string; prossima_scadenza: string | null }
export interface ContrattoMacro { impianto_id: string; nome_contratto: string; stato: string | null; importo_canone: number | null; tipo_fatturazione: string | null }

export interface RigaMacro {
  commessa: FigliaGenerale;
  impiantoId: string;
  cliente: string | null;
  attiva: boolean;
  stato: StatoManutenzione;
  prossima: string | null;
  contratto: string | null;
  canoneAnno: number;
  aperti: number;
}

const VOLTE_ANNO: Record<string, number> = { mensile: 12, trimestrale: 4, semestrale: 2, annuale: 1 };

/** Quanto vale un contratto in un anno. Solo se è attivo: sospeso o cessato non porta canoni. */
export const canoneAllAnno = (c: Pick<ContrattoMacro, "stato" | "importo_canone" | "tipo_fatturazione">): number =>
  c.stato === "attivo" ? Number(c.importo_canone ?? 0) * (VOLTE_ANNO[c.tipo_fatturazione ?? "annuale"] ?? 1) : 0;

const URGENZA: Record<StatoManutenzione, number> = { scaduta: 0, in_scadenza: 1, in_regola: 2, senza_piano: 3 };

export function componiMacro(
  figlie: readonly FigliaGenerale[], impianti: readonly ImpiantoMacro[], piani: readonly PianoMacro[],
  contratti: readonly ContrattoMacro[], aperti: ReadonlyMap<string, number>,
) {
  const perCommessa = new Map(impianti.map((i) => [i.commessa_manutenzione_id, i]));
  const righe: RigaMacro[] = [];
  const extra: FigliaGenerale[] = [];
  for (const commessa of figlie) {
    const impianto = perCommessa.get(commessa.id);
    if (!impianto) { extra.push(commessa); continue; }
    const date = piani.filter((p) => p.impianto_id === impianto.id);
    const prossima = date.map((p) => p.prossima_scadenza).filter((d): d is string => !!d).sort()[0] ?? null;
    const suoi = contratti.filter((c) => c.impianto_id === impianto.id && c.stato === "attivo");
    righe.push({
      commessa, impiantoId: impianto.id, cliente: impianto.cliente, attiva: impianto.attivo !== false,
      stato: statoManutenzione(prossima, date.length > 0), prossima,
      contratto: suoi[0]?.nome_contratto ?? null,
      canoneAnno: suoi.reduce((s, c) => s + canoneAllAnno(c), 0),
      aperti: aperti.get(impianto.id) ?? 0,
    });
  }
  // Prima quello che scotta; le archiviate in fondo.
  righe.sort((a, b) => Number(b.attiva) - Number(a.attiva) || URGENZA[a.stato] - URGENZA[b.stato]
    || (a.prossima ?? "9").localeCompare(b.prossima ?? "9") || a.commessa.nome.localeCompare(b.commessa.nome, "it"));
  const vive = righe.filter((r) => r.attiva);
  return {
    righe, extra,
    attive: vive.length,
    scadute: vive.filter((r) => r.stato === "scaduta").length,
    inScadenza: vive.filter((r) => r.stato === "in_scadenza").length,
    prossima: vive.map((r) => r.prossima).filter((d): d is string => !!d).sort()[0] ?? null,
    canoniAnno: Math.round(vive.reduce((s, r) => s + r.canoneAnno, 0) * 100) / 100,
    aperti: vive.reduce((s, r) => s + r.aperti, 0),
  };
}

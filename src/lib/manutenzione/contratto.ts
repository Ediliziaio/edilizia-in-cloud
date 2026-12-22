// src/lib/manutenzione/contratto.ts
// Il contratto di manutenzione: a che cosa vale, quando scade, quanto rende in un anno. Solo conti.
export interface ContrattoManutenzione {
  id: string;
  nome_contratto: string;
  stato: string | null;
  importo_canone: number | null;
  tipo_fatturazione: string | null;
  data_inizio: string;
  data_scadenza: string | null;
  rinnovo_automatico: boolean | null;
  note: string | null;
  customer_id: string;
  impianto_id: string | null;
  /** Valorizzata: vale per tutte le manutenzioni della commessa. Manca dove la commessa non c'è ancora. */
  commessa_generale_id?: string | null;
  visite_comprese?: number | null;
}

export interface CanoneDaFatturare {
  contratto_id: string;
  nome_contratto: string;
  cliente_id: string;
  cliente: string | null;
  impianto_id: string | null;
  macro_id: string | null;
  dal: string;
  al: string;
  importo: number;
}

export interface CoperturaContratto { contratto_id: string; nome: string; tutta: boolean; comprese: number | null; usate: number; compreso: boolean }
export interface ContoMacro { canoni: number; bozze: number; extra: number; costi: number }

export const FATTURAZIONE: Record<string, { volte: number; nome: string }> = {
  mensile: { volte: 12, nome: "ogni mese" },
  trimestrale: { volte: 4, nome: "ogni 3 mesi" },
  semestrale: { volte: 2, nome: "ogni 6 mesi" },
  annuale: { volte: 1, nome: "ogni anno" },
};

/** Quanto prima della scadenza lo si ricorda. */
export const GIORNI_RINNOVO = 60;

export const dataIt = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Quanto vale un contratto in un anno. Solo se è attivo: sospeso o cessato non porta canoni. */
export const canoneAllAnno = (c: Pick<ContrattoManutenzione, "stato" | "importo_canone" | "tipo_fatturazione">): number =>
  c.stato === "attivo" ? Number(c.importo_canone ?? 0) * (FATTURAZIONE[c.tipo_fatturazione ?? "annuale"]?.volte ?? 1) : 0;

const ORDINE_STATO: Record<string, number> = { attivo: 0, sospeso: 1, terminato: 2 };
/** Quello che conta tra più contratti: prima l'attivo, poi il più recente. */
export const contrattoPrincipale = <C extends Pick<ContrattoManutenzione, "stato" | "data_inizio">>(righe: readonly C[]): C | null =>
  [...righe].sort((a, b) => (ORDINE_STATO[a.stato ?? ""] ?? 3) - (ORDINE_STATO[b.stato ?? ""] ?? 3) || b.data_inizio.localeCompare(a.data_inizio))[0] ?? null;

const giorni = (da: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${da}T12:00:00Z`)) / 86_400_000);

/** «scaduto», «vicino» (entro 60 giorni) o null. Un contratto senza scadenza non si rinnova. */
export function statoRinnovo(c: Pick<ContrattoManutenzione, "stato" | "data_scadenza">, oggi: string): "scaduto" | "vicino" | null {
  if (c.stato !== "attivo" || !c.data_scadenza) return null;
  const mancano = giorni(oggi, c.data_scadenza);
  return mancano < 0 ? "scaduto" : mancano <= GIORNI_RINNOVO ? "vicino" : null;
}

/** Un anno in più; il 29 febbraio diventa il 28, non il 1° marzo. */
export function unAnnoDopo(d: string): string {
  const anno = Number(d.slice(0, 4)) + 1;
  const resto = d.slice(4);
  const bisestile = (anno % 4 === 0 && anno % 100 !== 0) || anno % 400 === 0;
  return `${anno}${resto === "-02-29" && !bisestile ? "-02-28" : resto}`;
}

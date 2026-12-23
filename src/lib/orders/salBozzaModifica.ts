// src/lib/orders/salBozzaModifica.ts
// Riaprire una bozza di SAL nel modulo: le voci tornano come sono state salvate (descrizione, importo,
// percentuale, note, dettaglio per sottofase). Dalle fasi della commessa si riprende solo la forma del
// dettaglio (pesi, quantità del contratto), che la bozza non conserva: le percentuali restano quelle salvate.
import type { SottofaseSalDraft } from "./salSottofasi";
import type { VoceSalDraft } from "./salDaFasi";
import { campoSal } from "./salDraft";
import { campoQuantita } from "./salSottofasi";

export interface SottofaseBozza {
  sottofase_id: string | null;
  posizione?: number | null;
  descrizione: string;
  unita?: string | null;
  quantita_contratto?: number | string | null;
  quantita_a_oggi?: number | string | null;
  importo_contrattuale?: number | string | null;
  percentuale_avanzamento: number | string | null;
}

export interface VoceBozza {
  descrizione: string;
  importo_contrattuale: number | string | null;
  percentuale_avanzamento: number | string | null;
  note?: string | null;
  fase_id?: string | null;
  sal_voci_sottofasi?: ReadonlyArray<SottofaseBozza> | null;
}

const numeroDb = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** Il campo del modulo: «1234,5». Con la virgola: nel campo, «150.500» sono centocinquantamila euro. */
const campo = (v: unknown): string => {
  const n = numeroDb(v);
  return n === null ? "" : campoSal(n);
};

/**
 * Le voci della bozza nel formato del modulo. `daFasi` (facoltativo) sono le voci che il modulo
 * proporrebbe adesso dalle fasi: servono solo per i pesi delle sottofasi.
 */
export function vociDaBozza(voci: ReadonlyArray<VoceBozza>, daFasi: ReadonlyArray<VoceSalDraft> = []): VoceSalDraft[] {
  const formaPerFase = new Map(daFasi.filter((v) => v.fase_id).map((v) => [v.fase_id!, v]));
  return voci.map((v) => {
    const forma = v.fase_id ? formaPerFase.get(v.fase_id) : undefined;
    const pesoPerSottofase = new Map((forma?.sottofasi ?? []).filter((s) => s.sottofase_id).map((s) => [s.sottofase_id!, s.peso]));
    const sotto = [...(v.sal_voci_sottofasi ?? [])].sort((a, b) => (a.posizione ?? 0) - (b.posizione ?? 0));
    const sottofasi: SottofaseSalDraft[] = sotto.map((s) => {
      const quantitaContratto = numeroDb(s.quantita_contratto);
      const quantita = numeroDb(s.quantita_a_oggi);
      return {
        sottofase_id: s.sottofase_id,
        descrizione: s.descrizione,
        peso: (s.sottofase_id && pesoPerSottofase.get(s.sottofase_id)) || 1,
        unita: s.unita ?? null,
        quantita_contratto: quantitaContratto,
        quantita_a_oggi: quantitaContratto && quantita !== null ? campoQuantita(quantita) : "",
        importo_contrattuale: numeroDb(s.importo_contrattuale),
        percentuale_avanzamento: campo(s.percentuale_avanzamento),
      };
    });
    const voce: VoceSalDraft = {
      descrizione: v.descrizione,
      importo_contrattuale: campo(v.importo_contrattuale),
      percentuale_avanzamento: campo(v.percentuale_avanzamento),
      note: v.note ?? "",
    };
    if (v.fase_id) voce.fase_id = v.fase_id;
    if (sottofasi.length) voce.sottofasi = sottofasi;
    return voce;
  });
}

/** Le voci per la funzione `sal_bozza_aggiorna`: stesso controllo dell'inserimento, poi il dettaglio. */
export interface VoceAggiornamento {
  descrizione: string;
  importo_contrattuale: number;
  percentuale_avanzamento: number;
  note: string | null;
  fase_id: string | null;
  sottofasi: ReadonlyArray<Record<string, unknown>>;
}

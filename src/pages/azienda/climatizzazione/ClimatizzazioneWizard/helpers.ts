/**
 * ClimatizzazioneWizard — helpers.
 *
 * Stato-label del verticale + utilità di formatting e completezza step.
 * Nessuna logica fiscale/pricing: solo presenza dati per UX (badge step
 * completato vs incompleto). I calcoli economici stanno in
 * `@/lib/climatizzazione/calcoli`.
 */
import { passoDatiCompleto } from "@/lib/moduli/passoDati";
import type { ClmProgetto, ClmComputoVoce, ClmStato } from "@/types/climatizzazione";

export type ClmWizardStepKey =
  | "cliente"
  | "immobile"
  | "computo"
  | "media"
  | "economia"
  | "pdf";

export interface ClmWizardStepDef {
  key: ClmWizardStepKey;
  label: string;
}

/** Sequenza degli step del wizard (ordine = rendering nello stepper). */
export const CLM_WIZARD_STEPS: readonly ClmWizardStepDef[] = [
  { key: "cliente", label: "Cliente" },
  { key: "immobile", label: "Dati impianto" },
  { key: "media", label: "Foto" },
  { key: "computo", label: "Computo" },
  { key: "economia", label: "Economia" },
  { key: "pdf", label: "PDF" },
];

/** Etichette + classi badge per ciascuno stato del progetto. */
export const CLM_STATI_LABEL: Record<ClmStato, { label: string; className: string }> = {
  bozza: { label: "Bozza", className: "border-slate-300 bg-slate-50 text-slate-700" },
  da_consegnare: { label: "Pronto da inviare", className: "border-blue-300 bg-blue-50 text-blue-700" },
  consegnato: { label: "Consegnato", className: "border-indigo-300 bg-indigo-50 text-indigo-700" },
  in_valutazione: { label: "In valutazione", className: "border-amber-300 bg-amber-50 text-amber-700" },
  accettato: { label: "Accettato", className: "border-emerald-300 bg-emerald-50 text-emerald-700" },
  rifiutato: { label: "Rifiutato", className: "border-rose-300 bg-rose-50 text-rose-700" },
  scaduto: { label: "Scaduto", className: "border-rose-300 bg-rose-50 text-rose-700" },
  archiviato: { label: "Archiviato", className: "border-slate-300 bg-slate-100 text-slate-500" },
};

export const compactText = (...parts: Array<string | null | undefined>) =>
  parts.map((part) => part?.trim()).filter(Boolean).join(" ");

export const compactAddress = (...parts: Array<string | null | undefined>) =>
  parts.map((part) => part?.trim()).filter(Boolean).join(", ");

/**
 * Mappa di completezza degli step: dato il progetto + il computo corrente,
 * ritorna quali step hanno i dati minimi compilati. Usato per i badge "step
 * completato" (verde) — NON blocca l'avanzamento (che resta libero).
 */
export function stepCompletion(
  progetto: Partial<ClmProgetto> | null | undefined,
  computo: ClmComputoVoce[] | null | undefined,
): Record<ClmWizardStepKey, boolean> {
  const p = progetto ?? {};
  const righe = computo ?? [];
  return {
    cliente: Boolean(p.cliente_id || p.cliente_nome || p.cliente_cognome),
    // I dati che servono a quel lavoro (m², vani, unità…), non il solo tipo di immobile: le regole sono in passoDati.ts.
    immobile: passoDatiCompleto("climatizzazione", p),
    computo: righe.length > 0,
    media: false, // i media sono opzionali: completezza gestita nello StepMedia
    economia: Boolean(
      (p.totale_imponibile ?? 0) > 0 ||
        (p.sconto_pct ?? 0) > 0 ||
        (p.detrazione_pct ?? 0) > 0,
    ),
    pdf: false, // disponibile quando il computo non è vuoto (gestito nello StepPdf)
  };
}

/** Singolo step completo? Comodo per lo stepper. */
export function isStepComplete(
  step: ClmWizardStepKey,
  progetto: Partial<ClmProgetto> | null | undefined,
  computo: ClmComputoVoce[] | null | undefined,
): boolean {
  return stepCompletion(progetto, computo)[step];
}

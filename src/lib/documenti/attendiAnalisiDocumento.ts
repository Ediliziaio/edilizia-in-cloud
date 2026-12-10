type Risposta = { data: unknown; error: unknown };
type Motivo = "scaduta" | "annullata" | "stato_non_disponibile" | "analisi_fallita" | "risposta_non_valida" | "riconciliazione_richiesta";
export class ErroreAttesaAnalisi extends Error {
  constructor(readonly motivo: Motivo) { super(motivo); this.name = "ErroreAttesaAnalisi"; }
}
const oggetto = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};

/**
 * Il 202 non è una lettura pronta. Si controlla la sola riga autorizzata, senza
 * riscaricare il file né riavviare l'AI a ogni polling. Il server resta arbitro
 * del claim; l'ultimo invoke usa la cache completata e il contratto pubblico.
 */
export async function attendiAnalisiDocumento<R extends Risposta>(opzioni: {
  invoca: (cachedOnlyAnalysisId?: string) => Promise<R>;
  leggiStato: (id: string) => Promise<{ status: string | null; error: unknown; errorMessage?: string | null }>;
  attiva?: () => boolean;
  durataMassimaMs?: number;
  ora?: () => number;
  aspetta?: (ms: number) => Promise<void>;
}): Promise<R> {
  const ora = opzioni.ora ?? Date.now;
  const durata = opzioni.durataMassimaMs ?? 240_000;
  if (!Number.isFinite(durata) || durata <= 0) throw new ErroreAttesaAnalisi("scaduta");
  const scadenza = ora() + Math.min(durata, 240_000);
  const aspetta = opzioni.aspetta ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const controlla = () => {
    if (opzioni.attiva && !opzioni.attiva()) throw new ErroreAttesaAnalisi("annullata");
    if (ora() >= scadenza) throw new ErroreAttesaAnalisi("scaduta");
  };
  controlla();
  const iniziale = await opzioni.invoca();
  controlla();
  if (iniziale.error || oggetto(iniziale.data).status !== "processing") return iniziale;
  const pending = oggetto(iniziale.data), id = pending.analysis_id;
  if (typeof id !== "string" || !id.trim() || id.length > 128) throw new ErroreAttesaAnalisi("risposta_non_valida");
  const suggerita = pending.retry_after_seconds;
  const pausa = typeof suggerita === "number" && Number.isFinite(suggerita) ? Math.min(10_000, Math.max(1_000, suggerita * 1000)) : 3_000;
  for (;;) {
    controlla();
    await aspetta(Math.min(pausa, Math.max(0, scadenza - ora())));
    controlla();
    const stato = await opzioni.leggiStato(id);
    controlla();
    if (stato.error || !stato.status) throw new ErroreAttesaAnalisi("stato_non_disponibile");
    if (stato.errorMessage === "analysis_outcome_uncertain") throw new ErroreAttesaAnalisi("riconciliazione_richiesta");
    if (stato.status === "failed") throw new ErroreAttesaAnalisi("analisi_fallita");
    if (stato.status === "processing") continue;
    if (!["success", "review_required"].includes(stato.status)) throw new ErroreAttesaAnalisi("risposta_non_valida");
    // Modalità server esclusivamente di lettura: se nel frattempo la riga cambia,
    // viene rimossa o il file è sovrascritto, non deve partire un nuovo claim AI.
    const finale = await opzioni.invoca(id);
    controlla();
    // Una transizione concorrente non autorizza un ciclo di nuove invocazioni.
    if (!finale.error && (oggetto(finale.data).status === "processing"
      || oggetto(finale.data).analysis_id !== id || oggetto(finale.data).cached !== true)) throw new ErroreAttesaAnalisi("risposta_non_valida");
    return finale;
  }
}

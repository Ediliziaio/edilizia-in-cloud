/**
 * La correzione di un render infissi già pronto («1ª correzione entro 10 minuti inclusa»): parte dal render
 * precedente invece che dalla foto, e se non riesce il render precedente resta com'era.
 */
export const FINESTRA_CORREZIONE_INCLUSA_MS = 10 * 60_000;

type Sessione = Record<string, unknown>;

/**
 * Il file in `render-results` da cui parte la correzione; null = generazione normale.
 *
 * Conta che un risultato ci sia, non lo stato: una correzione interrotta dal server lascia la sessione «failed»
 * (o ancora «processing») col render buono dentro, e chi riprova chiede ancora una correzione. Una generazione
 * normale svuota `result_urls` prima di partire. Ai doppi invii pensa claim_render_session, col lock sulla riga.
 */
export function renderDaCorreggere(refine: unknown, sessione: Sessione): string | null {
  const urls = sessione.result_urls;
  if (refine !== true || !Array.isArray(urls) || urls.length === 0) return null;
  const match = String(urls[0]).match(/render-results\/(.+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function correzioniUsate(sessione: Sessione): number {
  return Number((sessione.meta as Sessione | null | undefined)?.refinements_used ?? 0) || 0;
}

/** La prima correzione entro 10 minuti dal render non scala crediti. */
export function correzioneInclusa(sessione: Sessione, adesso: number): boolean {
  const finito = sessione.processing_completed_at
    ? new Date(sessione.processing_completed_at as string).getTime()
    : 0;
  return correzioniUsate(sessione) === 0 && finito > 0 && adesso - finito < FINESTRA_CORREZIONE_INCLUSA_MS;
}

/**
 * I campi da rimettere se la correzione non arriva in fondo: la sessione torna pronta col render di prima.
 * `processing_completed_at` resta quello del render di prima: è così che chi aspetta capisce che non ce n'è uno
 * nuovo. `meta` va rimesso perché l'avanzamento lo sovrascrive, e con lui il conto delle correzioni già usate.
 */
export function ripristinoRenderPrecedente(sessione: Sessione): Sessione {
  return {
    status: "completed",
    processing_completed_at: sessione.processing_completed_at ?? null,
    idempotency_key: sessione.idempotency_key ?? null,
    meta: sessione.meta ?? {},
  };
}

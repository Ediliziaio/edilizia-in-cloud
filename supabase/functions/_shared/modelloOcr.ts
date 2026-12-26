import { aiRouterComplete, type AiRouterCompleteOptions, type AiRouterCompleteResult } from "./aiRouter.ts";

/** Scelta esplicita OCR, verificata nel benchmark DDT autorizzato del 30/11/2026. */
export const MODELLO_OCR = "anthropic/claude-haiku-5.5";
export const VERSIONE_MODELLO_OCR = "ocr-haiku-5.5-v1";

export function chiaveModelloOcr(key: string): string {
  return key.endsWith(`:${VERSIONE_MODELLO_OCR}`) ? key : `${key}:${VERSIONE_MODELLO_OCR}`;
}

/**
 * Stesso router, credito, budget, log e timeout del chiamante. Il documento OCR
 * usa Haiku anche se una vecchia configurazione o rilettura richiede Sonnet.
 * Nessun cambio globale ai task condivisi con planimetria, voce o altre AI.
 * Gli errori restano nel flusso di revisione, senza un ripiego silenzioso su
 * modelli diversi. Cache e addebito sono distinti dalle letture di altri modelli.
 */
export function aiOcrComplete(options: AiRouterCompleteOptions): Promise<AiRouterCompleteResult> {
  return aiRouterComplete({
    ...options,
    forceModel: MODELLO_OCR,
    disableModelFallback: true,
    // Haiku è già il modello economico: col budget del piano quasi finito si continua a leggere (25/12/2026).
    // Il tetto vero, il credito e la carta fermano come sempre.
    modelloUnico: true,
    ...(options.idempotencyKey ? { idempotencyKey: chiaveModelloOcr(options.idempotencyKey) } : {}),
    ...(options.cacheKey ? { cacheKey: chiaveModelloOcr(options.cacheKey) } : {}),
  });
}

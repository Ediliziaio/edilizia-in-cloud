/** One explainable projection for Regia, Programmazione and Mappa.
 * It never changes a plan, certifies safety or infers readiness from an empty query. */
export const READINESS_RULE_VERSION = "operations-readiness-v1" as const;
export const FONTI_PRONTEZZA = ["programma", "risorse", "materiali", "sicurezza", "prerequisiti"] as const;
export type FonteProntezza = typeof FONTI_PRONTEZZA[number];
export type StatoProntezza = "pronto" | "con_riserva" | "da_verificare" | "a_rischio" | "bloccato" | "dati_insufficienti";
export interface FonteStato { stato: "ready" | "loading" | "unknown" | "denied" | "error" | "partial"; updatedAt: string | null }
export interface MotivoProntezza { codice: string; fonte: FonteProntezza; livello: "info" | "verifica" | "rischio" | "blocco"; testo: string; azioneUrl?: string }
export interface ProntezzaCommessa {
  companyId: string; orderId: string; giorno: string; stato: StatoProntezza;
  ruleVersion: typeof READINESS_RULE_VERSION; evaluatedAt: string | null;
  fonti: Record<FonteProntezza, FonteStato>; motivi: MotivoProntezza[]; completa: boolean;
}
export interface ReadinessInput { companyId: string; orderId: string; giorno: string; evaluatedAt: string | null; fonti: Record<FonteProntezza, FonteStato>; motivi: MotivoProntezza[] }
export const UUID_OPERATIVO = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function giornoOperativoValido(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function fontiNonVerificate(stato: FonteStato["stato"] = "unknown"): Record<FonteProntezza, FonteStato> {
  return Object.fromEntries(FONTI_PRONTEZZA.map(key => [key, { stato, updatedAt: null as string | null }])) as Record<FonteProntezza, FonteStato>;
}
/** Sources older than the evaluation are not silently refreshed by re-rendering.
 * A source in partial state may carry positive evidence, but can never certify a pass. */
export function valutaProntezza(input: ReadinessInput, now = Date.now(), maxAgeMs = 120_000): ProntezzaCommessa {
  const evaluated = input.evaluatedAt ? Date.parse(input.evaluatedAt) : NaN;
  const validIdentity = UUID_OPERATIVO.test(input.companyId) && UUID_OPERATIVO.test(input.orderId) && giornoOperativoValido(input.giorno);
  const freshEvaluation = Number.isFinite(evaluated) && evaluated <= now + 5_000 && now - evaluated <= maxAgeMs;
  const fonti = Object.fromEntries(FONTI_PRONTEZZA.map(key => {
    const source = input.fonti[key];
    const timestamp = source?.updatedAt ? Date.parse(source.updatedAt) : NaN;
    const fresh = validIdentity && freshEvaluation && Number.isFinite(timestamp) && timestamp <= now + 5_000 && now - timestamp <= maxAgeMs;
    return [key, !source || !fresh && (source.stato === "ready" || source.stato === "partial") ? { stato: "unknown", updatedAt: null } : source];
  })) as Record<FonteProntezza, FonteStato>;
  const motivi = !validIdentity || !freshEvaluation ? [] : input.motivi.filter(reason => {
    const source = fonti[reason.fonte];
    return source && (source.stato === "ready" || source.stato === "partial") && reason.testo.trim()
      && (!reason.azioneUrl || /^\/azienda\/(?!\/)/.test(reason.azioneUrl));
  });
  const completa = validIdentity && freshEvaluation && FONTI_PRONTEZZA.every(key => fonti[key].stato === "ready");
  // Positive hard evidence dominates an incomplete score. Missing evidence never means a pass.
  const stato: StatoProntezza = motivi.some(r => r.livello === "blocco") ? "bloccato"
    : motivi.some(r => r.livello === "rischio") ? "a_rischio"
      : motivi.some(r => r.livello === "verifica") ? "da_verificare"
        : !completa ? "dati_insufficienti" : motivi.length ? "con_riserva" : "pronto";
  return { companyId: input.companyId, orderId: input.orderId, giorno: input.giorno, stato, ruleVersion: READINESS_RULE_VERSION,
    evaluatedAt: freshEvaluation && validIdentity ? input.evaluatedAt : null, fonti, motivi, completa };
}

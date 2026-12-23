import type { SurveyAreaRow } from "@/types/surveys";

/** JSONB normalizes object key order. Array order remains significant. */
export function sameSurveyJson(a: unknown, b: unknown): boolean {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, stable(v)]),
      );
    return value;
  };
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

/**
 * I campi dell'intestazione quando dal server arriva una versione nuova: ciò che ho cambiato io
 * (diverso dall'ultima versione vista) resta mio, il resto segue il server. Senza, la modifica di un
 * collega restava fuori dal modulo e l'autosalvataggio la riscriveva coi valori vecchi.
 */
export function unisciIntestazione(
  mia: Record<string, unknown>,
  vista: Record<string, unknown>,
  server: Record<string, unknown>,
): Record<string, unknown> {
  const esito = { ...server };
  for (const chiave of new Set([...Object.keys(mia), ...Object.keys(vista)])) {
    if (!sameSurveyJson(mia[chiave], vista[chiave])) esito[chiave] = mia[chiave];
  }
  return sameSurveyJson(esito, mia) ? mia : esito;
}

/** area_data from a field edit contains changed keys only, never a stale full JSON snapshot. */
export function mergeSurveyAreaEdit(
  current: Pick<SurveyAreaRow, "name" | "area_data" | "position">,
  patch: Partial<SurveyAreaRow>,
): Partial<SurveyAreaRow> {
  return {
    name: current.name,
    position: current.position,
    ...patch,
    area_data: { ...(current.area_data ?? {}), ...(patch.area_data ?? {}) },
  };
}

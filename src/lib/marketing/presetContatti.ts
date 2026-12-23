/**
 * Gli elenchi pronti dei Contatti che si aprono da un'altra pagina con `?filter=` (23/12/2026:
 * prima la regola stava dentro la pagina). «mai_contattati» è la stessa di `marketing_da_fare`:
 * chi clicca sul numero della dashboard deve trovare quelle righe, non un elenco simile.
 */
export const PRESET_CONTATTI = {
  stale: "lead non contattati da oltre 48 ore",
  stale_2h: "lead nuovi (≤ 7 giorni) non contattati da oltre 2 ore",
  mai_contattati: "lead arrivati negli ultimi 30 giorni e mai contattati",
} as const;

export type PresetContatti = keyof typeof PRESET_CONTATTI;

export const ePresetContatti = (valore: string | undefined): valore is PresetContatti =>
  !!valore && Object.keys(PRESET_CONTATTI).includes(valore);

const ORA = 3_600_000;
const GIORNO = 24 * ORA;

// La query di PostgREST cambia tipo a ogni filtro: qui conta solo che torni sé stessa.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applicaPresetContatti(query: any, preset: PresetContatti, adesso = Date.now()): any {
  const fa = (ms: number) => new Date(adesso - ms).toISOString();
  switch (preset) {
    case "mai_contattati":
      return query.gte("created_at", fa(30 * GIORNO)).lt("created_at", fa(2 * ORA)).is("last_activity_at", null);
    case "stale_2h":
      return query.gte("created_at", fa(7 * GIORNO)).lte("created_at", fa(2 * ORA)).is("last_activity_at", null);
    case "stale":
      return query.or(`last_activity_at.is.null,last_activity_at.lte.${fa(48 * ORA)}`);
  }
}

/**
 * `?mese=2026-12` o `?mese=2026-11-24..2026-12-23`: arrivati in quel mese, o in quei giorni estremi
 * compresi. `end` è il primo istante DOPO il periodo.
 */
export function leggiPeriodoArrivo(testo: string | undefined): { start: string; end: string; da: Date; a: Date; mese: boolean } | null {
  const giorno = (g: string) => {
    const [anno, mese, gg] = g.split("-").map(Number);
    const data = new Date(anno, mese - 1, gg);
    // «31 febbraio» diventerebbe il 3 marzo: un giorno che non esiste non filtra niente.
    return data.getMonth() === mese - 1 && data.getDate() === gg ? data : null;
  };
  const mese = /^\d{4}-\d{2}$/.test(testo ?? "");
  const [primo, ultimo] = mese ? [`${testo}-01`, `${testo}-01`] : /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(testo ?? "")?.slice(1) ?? [];
  const da = primo ? giorno(primo) : null;
  const finale = ultimo ? giorno(ultimo) : null;
  if (!da || !finale || finale < da) return null;
  const dopo = mese ? new Date(da.getFullYear(), da.getMonth() + 1, 1) : new Date(finale.getFullYear(), finale.getMonth(), finale.getDate() + 1);
  return { start: da.toISOString(), end: dopo.toISOString(), da, a: finale, mese };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `?assegnati=<id>,<id>`: i commerciali scelti nella dashboard da cui si arriva. */
export const leggiAssegnati = (testo: string | undefined): string[] =>
  (testo ?? "").split(",").map((v) => v.trim()).filter((v) => UUID.test(v));

/** `?assegnati=nessuno`: né un commerciale né un operatore del call center. */
export const DI_NESSUNO = "nessuno";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applicaAssegnati(query: any, testo: string | undefined): any {
  if (testo === DI_NESSUNO) return query.is("assigned_to", null).is("call_center_id", null);
  const persone = leggiAssegnati(testo);
  return persone.length > 0 ? query.in("assigned_to", persone) : query;
}

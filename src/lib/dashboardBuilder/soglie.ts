/**
 * Soglie e obiettivo dei widget numerici (scheda KPI, riquadro numero).
 *
 * Tutto qui è puro: nessuna lettura, nessun componente. Tre regole tengono fermi i numeri:
 *  - un valore che non c'è (`null`, non finito) non ha fascia, non ha percentuale, non ha
 *    avviso: resta «—» e neutro, mai verde;
 *  - le soglie valgono solo se ci sono TUTTE E DUE e sono in ordine: con una sola, o con
 *    due rovesciate, non si colora niente e il pannello dice perché;
 *  - la percentuale sull'obiettivo esiste solo con un obiettivo maggiore di zero.
 *
 * Verso normale (più alto è meglio): sotto la prima soglia «male», dalla seconda in su
 * «bene», in mezzo «attenzione». Con «più basso è meglio» (costi, scaduto, costo per
 * contatto) si rovescia: fino alla prima «bene», sopra la seconda «male».
 */
import { definizioneMetrica } from "./metricRegistry";
import type { WidgetConfig, WidgetThresholds } from "./types";

export type Fascia = "male" | "attenzione" | "bene";

/** Colore del numero per fascia (classi Tailwind). Senza fascia non si aggiunge niente. */
export const COLORE_FASCIA: Record<Fascia, string> = {
  bene: "text-emerald-700 dark:text-emerald-400",
  attenzione: "text-amber-700 dark:text-amber-400",
  male: "text-rose-700 dark:text-rose-400",
};

const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export interface EsitoControlloSoglie {
  /** Le soglie si possono applicare: ci sono tutte e due, finite, in ordine. */
  ok: boolean;
  /** Niente da controllare: nessuna soglia scritta. */
  vuote: boolean;
  /** Frase per `t()`, quando c'è qualcosa da correggere. */
  errore?: string;
}

/** Controlla le soglie scritte nel pannello. Non lancia mai. */
export function controllaSoglie(soglie: WidgetThresholds | null | undefined): EsitoControlloSoglie {
  const bassa = soglie?.low;
  const alta = soglie?.high;
  if (bassa == null && alta == null) return { ok: false, vuote: true };
  if ((bassa != null && !numero(bassa)) || (alta != null && !numero(alta))) {
    return { ok: false, vuote: false, errore: "Le soglie devono essere numeri." };
  }
  if (bassa == null || alta == null) {
    return { ok: false, vuote: false, errore: "Servono tutte e due le soglie: finché ne manca una il numero non si colora." };
  }
  if (bassa > alta) {
    return { ok: false, vuote: false, errore: "La prima soglia deve essere più bassa della seconda." };
  }
  return { ok: true, vuote: false };
}

/** Un obiettivo è valido se è un numero finito maggiore di zero. */
export function obiettivoValido(obiettivo: unknown): obiettivo is number {
  return numero(obiettivo) && obiettivo > 0;
}

/**
 * La fascia del valore. `null` quando non c'è niente da dire: valore assente, soglie
 * assenti o non valide.
 */
export function fasciaDelValore(
  valore: number | null | undefined,
  soglie: WidgetThresholds | null | undefined,
  piuBassoMeglio = false,
): Fascia | null {
  if (!numero(valore) || !controllaSoglie(soglie).ok) return null;
  const bassa = soglie!.low as number;
  const alta = soglie!.high as number;
  if (piuBassoMeglio) {
    if (valore <= bassa) return "bene";
    if (valore > alta) return "male";
    return "attenzione";
  }
  if (valore >= alta) return "bene";
  if (valore < bassa) return "male";
  return "attenzione";
}

/** Quanta parte dell'obiettivo è il valore, in percento. `null` se non si può dire. */
export function percentualeObiettivo(
  valore: number | null | undefined,
  obiettivo: number | null | undefined,
): number | null {
  if (!numero(valore) || !obiettivoValido(obiettivo)) return null;
  return (valore / obiettivo) * 100;
}

/**
 * Il verso del widget. Se nel pannello non è stato scelto, segue il senso della metrica
 * nel registro (lo scaduto e i costi nascono già «più basso è meglio»); una formula, che
 * un senso suo non ce l'ha, nasce «più alto è meglio».
 */
export function piuBassoMeglio(cfg: WidgetConfig | null | undefined): boolean {
  const scelto = cfg?.thresholds?.lowerIsBetter;
  if (typeof scelto === "boolean") return scelto;
  return definizioneMetrica(cfg?.metric)?.direzione === "su_male";
}

export interface EsitoSoglie {
  /** Fascia del valore, `null` se neutro. */
  fascia: Fascia | null;
  /** Percento dell'obiettivo, `null` se non c'è un obiettivo valido o un valore. */
  percentuale: number | null;
  /** Larghezza della barretta, fra 0 e 100. */
  barra: number | null;
  /** L'obiettivo, quando è valido. */
  obiettivo: number | null;
  /** La soglia superata in fascia «male», da scrivere nell'avviso. */
  sogliaSuperata: number | null;
  piuBassoMeglio: boolean;
}

/** Tutto quello che la scheda deve sapere, da valore e configurazione. */
export function esitoSoglie(valore: number | null | undefined, cfg: WidgetConfig | null | undefined): EsitoSoglie {
  const verso = piuBassoMeglio(cfg);
  const fascia = fasciaDelValore(valore, cfg?.thresholds, verso);
  const percentuale = percentualeObiettivo(valore, cfg?.target);
  return {
    fascia,
    percentuale,
    barra: percentuale == null ? null : Math.min(100, Math.max(0, percentuale)),
    obiettivo: percentuale == null ? null : (cfg!.target as number),
    sogliaSuperata: fascia === "male" ? ((verso ? cfg!.thresholds!.high : cfg!.thresholds!.low) as number) : null,
    piuBassoMeglio: verso,
  };
}

/** Toglie i campi vuoti: una configurazione senza soglie resta senza il campo. */
export function soglieDaSalvare(soglie: WidgetThresholds): WidgetThresholds | undefined {
  const pulite: WidgetThresholds = {};
  if (numero(soglie.low)) pulite.low = soglie.low;
  if (numero(soglie.high)) pulite.high = soglie.high;
  if (typeof soglie.lowerIsBetter === "boolean") pulite.lowerIsBetter = soglie.lowerIsBetter;
  return Object.keys(pulite).length > 0 ? pulite : undefined;
}

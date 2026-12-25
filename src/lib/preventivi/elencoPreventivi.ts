/**
 * Regole dell'elenco Preventivi (UnifiedPreventiviList), senza interfaccia:
 * quali righe sono «bozze vuote», quali vanno seguite, come si scrive «quanto
 * tempo fa». Stanno qui per poterle provare con dei test.
 */

/** Il minimo che serve a queste regole: la riga dell'elenco ne ha di più. */
export interface RigaElenco {
  stato_unif: string;
  totale: number | null;
  /** Ultimo aggiornamento (o creazione, se mai aggiornato). */
  data: string;
  /** Fin quando vale l'offerta (preventivo classico): null se non si sa. */
  scadenza?: string | null;
}

/** Oltre quanti giorni un preventivo in corso, fermo, va richiamato. */
export const GIORNI_DA_SEGUIRE = 7;
/** Un preventivo in corso che scade entro questi giorni (o è già scaduto) va richiamato prima che decada. */
export const GIORNI_IN_SCADENZA = 7;

export type VistaElenco = "tutte" | "da_seguire" | "in_scadenza" | "bozze_vuote";

export const VISTE_ELENCO: readonly VistaElenco[] = ["tutte", "da_seguire", "in_scadenza", "bozze_vuote"];

export function vistaDaTesto(v: string | null | undefined): VistaElenco {
  return (VISTE_ELENCO as readonly string[]).includes(v ?? "") ? (v as VistaElenco) : "tutte";
}

const GIORNO_MS = 86_400_000;

/** Giorni interi trascorsi; null se la data non è valida. Mai negativo. */
export function giorniDa(data: string, adesso: Date = new Date()): number | null {
  const t = new Date(data).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((adesso.getTime() - t) / GIORNO_MS));
}

/** Bozza senza un importo: non c'è niente da inviare, spesso è un tentativo abbandonato. */
export function eBozzaVuota(r: RigaElenco): boolean {
  return r.stato_unif === "bozza" && !(Number(r.totale) > 0);
}

/** In corso e fermo da almeno `soglia` giorni: è quello da richiamare. */
export function eDaSeguire(r: RigaElenco, adesso: Date = new Date(), soglia: number = GIORNI_DA_SEGUIRE): boolean {
  if (r.stato_unif !== "in_corso") return false;
  const g = giorniDa(r.data, adesso);
  return g != null && g >= soglia;
}

/** Giorni che mancano alla scadenza dell'offerta: 0 = scade oggi, negativo = già scaduta. Null se non c'è. */
export function giorniAllaScadenza(r: RigaElenco, adesso: Date = new Date()): number | null {
  if (!r.scadenza) return null;
  const t = new Date(r.scadenza).getTime();
  if (!Number.isFinite(t)) return null;
  const inizio = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((inizio(new Date(t)) - inizio(adesso)) / GIORNO_MS);
}

/** In corso, e l'offerta scade entro `soglia` giorni o è già scaduta: il cliente va richiamato adesso. */
export function eInScadenza(r: RigaElenco, adesso: Date = new Date(), soglia: number = GIORNI_IN_SCADENZA): boolean {
  if (r.stato_unif !== "in_corso") return false;
  const g = giorniAllaScadenza(r, adesso);
  return g != null && g <= soglia;
}

/** «scade oggi», «scade domani», «scade tra 5 giorni», «scaduto ieri», «scaduto da 12 giorni». */
export function etichettaScadenza(r: RigaElenco, adesso: Date = new Date()): string | null {
  const g = giorniAllaScadenza(r, adesso);
  if (g == null) return null;
  if (g === 0) return "scade oggi";
  if (g === 1) return "scade domani";
  if (g > 1) return `scade tra ${g} giorni`;
  if (g === -1) return "scaduto ieri";
  return `scaduto da ${-g} giorni`;
}

export function appartieneAllaVista(r: RigaElenco, vista: VistaElenco, adesso: Date = new Date()): boolean {
  if (vista === "da_seguire") return eDaSeguire(r, adesso);
  if (vista === "in_scadenza") return eInScadenza(r, adesso);
  if (vista === "bozze_vuote") return eBozzaVuota(r);
  return true;
}

/** «oggi», «ieri», «3 giorni fa», «2 sett. fa», «4 mesi fa»; null se la data non è valida. */
export function etichettaEta(data: string, adesso: Date = new Date()): string | null {
  const g = giorniDa(data, adesso);
  if (g == null) return null;
  if (g === 0) return "oggi";
  if (g === 1) return "ieri";
  if (g < 14) return `${g} giorni fa`;
  if (g < 60) return `${Math.floor(g / 7)} sett. fa`;
  if (g < 365) return `${Math.floor(g / 30)} mesi fa`;
  const anni = Math.floor(g / 365);
  return anni === 1 ? "1 anno fa" : `${anni} anni fa`;
}

/** Conta le righe per stato, «altro» compreso: la somma deve tornare col totale. */
export function contaPerStato<T extends { stato_unif: string }>(righe: readonly T[]): Record<string, number> & { all: number } {
  const out: Record<string, number> = {};
  for (const r of righe) out[r.stato_unif] = (out[r.stato_unif] ?? 0) + 1;
  return { ...out, all: righe.length };
}

/** Quello che serve per dire a che punto è un preventivo e cosa farne adesso. */
export interface RigaSituazione extends RigaElenco {
  fase?: string;
  /** Quando il cliente ha aperto il link (solo dove si sa). */
  apertoIl?: string | null;
  /** Il documento risulta scaduto, anche senza la data. */
  scaduto?: boolean;
  /** Accettato ma non ancora diventato commessa. */
  daTrasformare?: boolean;
}

export interface SituazionePreventivo {
  /** Nome da scrivere al posto dello stato, quando dice di più. È solo un'etichetta: lo stato salvato non cambia. */
  stato: string | null;
  /** Tocca a chi vende, e aspettare costa: si scrive in arancio. */
  urgente: boolean;
  /** La prossima cosa da fare; null se non c'è niente da fare. */
  cosa: string | null;
  /** Perché proprio adesso: «scade domani», «fermo da 12 giorni». */
  perche: string | null;
}

type Traduci = (frase: string, valori?: Record<string, string | number>) => string;

/**
 * Stato leggibile e prossima cosa da fare. Uno scaduto resta «in corso» nei dati (decisione del 22/12/2026):
 * qui si dice soltanto che la validità è passata, e che va rinnovata.
 */
export function situazionePreventivo(r: RigaSituazione, t: Traduci, adesso: Date = new Date()): SituazionePreventivo {
  if (r.stato_unif === "bozza") {
    return { stato: null, urgente: false, cosa: eBozzaVuota(r) ? t("Completa le voci") : t("Invia al cliente"), perche: null };
  }
  if (r.stato_unif === "vinto") return { stato: null, urgente: false, cosa: r.daTrasformare ? t("Crea la commessa") : null, perche: null };
  if (r.stato_unif !== "in_corso") return { stato: null, urgente: false, cosa: null, perche: null };

  const allaScadenza = giorniAllaScadenza(r, adesso);
  if (r.scaduto || (allaScadenza != null && allaScadenza < 0)) {
    const perche = allaScadenza == null || allaScadenza >= 0 ? null : allaScadenza === -1 ? t("scaduto ieri") : t("scaduto da {n} giorni", { n: -allaScadenza });
    return { stato: t("Scaduto"), urgente: true, cosa: t("Rinnova la validità"), perche };
  }
  const inScadenza = eInScadenza(r, adesso);
  const scade = !inScadenza ? null : allaScadenza === 0 ? t("scade oggi") : allaScadenza === 1 ? t("scade domani") : t("scade tra {n} giorni", { n: allaScadenza ?? 0 });
  const fermo = eDaSeguire(r, adesso) ? t("fermo da {n} giorni", { n: giorniDa(r.data, adesso) ?? 0 }) : null;
  // Pronto ma mai mandato: richiamare un cliente che non ha niente in mano non serve.
  if (r.fase === "pronto") return { stato: null, urgente: !!(scade || fermo), cosa: t("Invia al cliente"), perche: scade ?? fermo };
  if (scade || fermo) {
    // Una fase scelta a mano («In trattativa») resta scritta: la cosa da fare la dice la riga accanto.
    const aMano = r.fase === "trattativa" || r.fase === "attesa";
    return { stato: aMano ? null : t("Da richiamare"), urgente: true, cosa: t("Richiama il cliente"), perche: scade ?? fermo };
  }
  if (r.apertoIl) return { stato: r.fase === "trattativa" || r.fase === "attesa" ? null : t("Visto dal cliente"), urgente: false, cosa: t("Senti cosa ne pensa"), perche: null };
  return { stato: null, urgente: false, cosa: r.fase ? t("Aspetta la risposta") : null, perche: null };
}

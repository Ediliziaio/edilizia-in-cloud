/**
 * Definizioni comuni dei numeri che più dashboard mostrano.
 *
 * Cruscotto, Marketing e Call Center ricalcolavano ognuno i propri tassi, con
 * denominatori e arrotondamenti diversi: lo stesso nome dava numeri diversi da
 * una pagina all'altra. Qui c'è UNA formula per nome. Le pagine leggono i dati
 * come prima e passano da queste funzioni per il calcolo.
 *
 * Tre regole valgono per tutte:
 *  1. Se manca il dato o il divisore è zero il risultato è `null` («nessun
 *     dato»), mai 0: uno «show rate 0%» rosso senza appuntamenti è falso.
 *  2. Un tasso su più righe si calcola sui totali (somma dei numeratori diviso
 *     somma dei denominatori), mai come media dei tassi delle righe.
 *  3. La variazione rispetto a una base 0 non esiste: `null`, non +100%.
 *
 * Funzioni pure, senza letture: si provano con i numeri a mano
 * (`src/test/logic/kpiDefinizioniComuni.test.ts`).
 */

type Numero = number | null | undefined;

function valido(n: Numero): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** numeratore / denominatore. `null` se manca un dato o il divisore non è positivo. */
export function rapporto(numeratore: Numero, denominatore: Numero): number | null {
  if (!valido(numeratore) || !valido(denominatore) || denominatore <= 0) return null;
  return numeratore / denominatore;
}

/** numeratore su denominatore, in percentuale (30 = 30%). `null` come `rapporto`. */
export function percentuale(numeratore: Numero, denominatore: Numero): number | null {
  const r = rapporto(numeratore, denominatore);
  return r === null ? null : r * 100;
}

/**
 * Variazione percentuale rispetto al periodo prima (25 = +25%).
 * `null` se manca un dato o la base è 0: da zero a qualcosa non è «+100%».
 * Con base negativa il segno segue il verso reale (da −100 a −50 è +50%).
 */
export function variazionePercentuale(attuale: Numero, precedente: Numero): number | null {
  if (!valido(attuale) || !valido(precedente) || precedente === 0) return null;
  return ((attuale - precedente) / Math.abs(precedente)) * 100;
}

/** Tasso su più righe, calcolato sui totali. Le righe senza denominatore non pesano. */
export function tassoSuiTotali<T>(
  righe: ReadonlyArray<T>,
  numeratore: (r: T) => Numero,
  denominatore: (r: T) => Numero,
): number | null {
  let n = 0;
  let d = 0;
  for (const r of righe) {
    const dn = denominatore(r);
    if (!valido(dn) || dn <= 0) continue;
    const nn = numeratore(r);
    n += valido(nn) ? nn : 0;
    d += dn;
  }
  return percentuale(n, d);
}

/** Media pesata (es. ticket medio di più venditori pesato sui contratti). */
export function mediaPesata<T>(
  righe: ReadonlyArray<T>,
  valore: (r: T) => Numero,
  peso: (r: T) => Numero,
): number | null {
  let somma = 0;
  let pesi = 0;
  for (const r of righe) {
    const v = valore(r);
    const p = peso(r);
    if (!valido(v) || !valido(p) || p <= 0) continue;
    somma += v * p;
    pesi += p;
  }
  return rapporto(somma, pesi);
}

// ───────────────────────── Tassi commerciali ─────────────────────────

/** I conteggi di un imbuto commerciale sullo stesso periodo e sullo stesso universo. */
export interface ImbutoCommerciale {
  /** Contatti entrati nel periodo. */
  lead?: Numero;
  /** Contatti con cui si è parlato davvero (risposta, non tentativo). */
  contattati?: Numero;
  /** Appuntamenti fissati, esclusi gli slot bloccati. Gli annullati restano: erano stati fissati. */
  appuntamentiFissati?: Numero;
  /** Appuntamenti svolti. */
  appuntamentiSvolti?: Numero;
  /** Contratti firmati / opportunità vinte. */
  contratti?: Numero;
  /** Valore dei contratti, nello stesso trattamento IVA della spesa con cui lo si confronta. */
  valoreContratti?: Numero;
  /** Spesa pubblicitaria del periodo. */
  spesa?: Numero;
  /** Margine dei contratti, se si conosce: serve al ROI. */
  margineContratti?: Numero;
}

export interface TassiCommerciali {
  /** Contattati ogni 100 lead. */
  tassoContatto: number | null;
  /** Appuntamenti fissati ogni 100 lead. */
  tassoFissaggio: number | null;
  /** Appuntamenti svolti ogni 100 fissati. */
  showRate: number | null;
  /** Contratti ogni 100 appuntamenti svolti. */
  tassoChiusura: number | null;
  /** Contratti ogni 100 lead. */
  conversioneLeadContratto: number | null;
  /** Valore dei contratti diviso il loro numero. */
  ticketMedio: number | null;
  costoPerLead: number | null;
  costoPerAppuntamento: number | null;
  costoPerContratto: number | null;
  /** Valore dei contratti per ogni euro speso (3 = 3 € ogni euro). Un moltiplicatore, non una percentuale. */
  roas: number | null;
  /** (Margine − spesa) / spesa, in percentuale. Senza margine noto è `null`: col fatturato sarebbe un ROAS travestito. */
  roi: number | null;
}

/**
 * Tutti i tassi dell'imbuto, ognuno con UN denominatore:
 * contatto e fissaggio sui lead, show rate sui fissati, chiusura sugli svolti.
 * Caso di prova: 100 lead, 30 fissati, 24 svolti, 6 contratti, 1.000 € di spesa
 * → costo per lead 10, fissaggio 30%, show rate 80%, chiusura 25%,
 *   conversione 6%, costo per contratto 166,67.
 */
export function tassiCommerciali(i: ImbutoCommerciale): TassiCommerciali {
  const roiNetto = valido(i.margineContratti) && valido(i.spesa) ? i.margineContratti - i.spesa : null;
  return {
    tassoContatto: percentuale(i.contattati, i.lead),
    tassoFissaggio: percentuale(i.appuntamentiFissati, i.lead),
    showRate: percentuale(i.appuntamentiSvolti, i.appuntamentiFissati),
    tassoChiusura: percentuale(i.contratti, i.appuntamentiSvolti),
    conversioneLeadContratto: percentuale(i.contratti, i.lead),
    ticketMedio: rapporto(i.valoreContratti, i.contratti),
    costoPerLead: rapporto(i.spesa, i.lead),
    costoPerAppuntamento: rapporto(i.spesa, i.appuntamentiFissati),
    costoPerContratto: rapporto(i.spesa, i.contratti),
    roas: rapporto(i.valoreContratti, i.spesa),
    roi: percentuale(roiNetto, i.spesa),
  };
}

// ───────────────────────────── Margine ─────────────────────────────

/** Ricavi meno costi, nello stesso trattamento IVA. `null` se manca uno dei due. */
export function margine(ricavi: Numero, costi: Numero): number | null {
  if (!valido(ricavi) || !valido(costi)) return null;
  return ricavi - costi;
}

/** Margine sui ricavi, in percentuale. `null` senza ricavi: un margine % su 0 € non esiste. */
export function marginePercentuale(ricavi: Numero, costi: Numero): number | null {
  return percentuale(margine(ricavi, costi), ricavi);
}

export type FasciaMargine = "perdita" | "basso" | "medio" | "buono";

/** Soglie uniche del margine %, uguali in ogni pagina: sotto 0 perdita, sotto 10 basso, sotto 25 medio, da 25 buono. */
export const SOGLIE_MARGINE = { basso: 10, buono: 25 } as const;

export function fasciaMargine(percentuale: Numero): FasciaMargine | null {
  if (!valido(percentuale)) return null;
  if (percentuale < 0) return "perdita";
  if (percentuale < SOGLIE_MARGINE.basso) return "basso";
  if (percentuale < SOGLIE_MARGINE.buono) return "medio";
  return "buono";
}

// ───────────────────────────── Scaduto ─────────────────────────────

export interface VoceDaIncassare {
  /** Importo ancora da incassare (residuo, non il totale della rata). */
  residuo: Numero;
  /** Data di scadenza, `YYYY-MM-DD` o ISO. */
  scadenza: string | null | undefined;
}

/**
 * Scaduto: residuo delle voci con scadenza PRIMA di oggi (chi scade oggi non è
 * ancora scaduto). Le voci senza scadenza non sono scadute: vanno mostrate a
 * parte, non sommate qui.
 * `oggi` è il giorno di calendario locale, `YYYY-MM-DD`.
 */
export function scaduto(voci: ReadonlyArray<VoceDaIncassare>, oggi: string): { importo: number; quante: number } {
  let importo = 0;
  let quante = 0;
  for (const v of voci) {
    if (!v.scadenza || !valido(v.residuo) || v.residuo <= 0) continue;
    if (v.scadenza.slice(0, 10) < oggi) {
      importo += v.residuo;
      quante += 1;
    }
  }
  return { importo, quante };
}

/**
 * Finestra «prossimi N giorni»: da oggi compreso, N giorni di calendario
 * (7 giorni = oggi + i 6 successivi). Restituisce l'ultimo giorno compreso.
 */
export function fineFinestraGiorni(oggi: string, giorni: number): string {
  const [a, m, g] = oggi.slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, g + Math.max(1, Math.floor(giorni)) - 1));
  return d.toISOString().slice(0, 10);
}

/** Giorno di calendario locale di una data, `YYYY-MM-DD` (non UTC: a mezzanotte e mezza è già domani). */
export function giornoLocale(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

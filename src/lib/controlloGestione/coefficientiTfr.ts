/**
 * Coefficienti ISTAT di rivalutazione del TFR: lettura del numero inserito e
 * coefficiente dell'anno con la stessa regola di private.cg_tfr_coefficiente_anno
 * (migrazione 20290401200000): dicembre, oppure l'ultimo mese con la parte
 * fissa dell'1,5% per l'anno intero; senza mesi, 1,5% (stimato).
 */

/** «4,285617» o «4.285617» → 4.285617; null se non è un numero. */
export function parseCoefficiente(testo: string): number | null {
  const t = testo.trim().replace("%", "").replace(/\s/g, "");
  if (!t) return null;
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return /^\d+(\.\d+)?$/.test(n) ? Number(n) : null;
}

/** Coefficiente dell'anno come lo usa il database: dicembre, o la stima dall'ultimo mese. */
export function coefficienteAnno(righe: { mese: number; coefficiente_pct: number }[]): { valore: number; stimato: boolean; mese: number | null } {
  if (righe.length === 0) return { valore: 1.5, stimato: true, mese: null };
  const ultima = [...righe].sort((a, b) => b.mese - a.mese)[0];
  if (ultima.mese === 12) return { valore: ultima.coefficiente_pct, stimato: false, mese: 12 };
  return { valore: ultima.coefficiente_pct - (1.5 * ultima.mese) / 12 + 1.5, stimato: true, mese: ultima.mese };
}

export const MESI = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];

interface Mese { anno: number; mese: number; coefficiente_pct: number }

/** Finito il mese lo si può inserire: il giorno d'uscita non è fisso. */
export function meseFinito(anno: number, mese: number, oggi: Date): boolean {
  return oggi >= new Date(anno, mese, 1);
}

/** L'ISTAT pubblica verso metà del mese dopo: dal 16 lo si considera uscito. */
export function meseUscito(anno: number, mese: number, oggi: Date): boolean {
  return oggi >= new Date(anno, mese, 16);
}

/**
 * Il solo mese dell'anno che cambierebbe i conti: l'ultimo uscito, se non c'è
 * né lui né uno più recente. Quelli saltati prima non servono: il database
 * guarda sempre e solo l'ultimo. Null se l'anno è a posto.
 */
export function meseMancante(anno: number, righe: { mese: number }[], oggi: Date): number | null {
  const ultimoInserito = Math.max(0, ...righe.map((r) => r.mese));
  for (let mese = 12; mese > ultimoInserito; mese--) if (meseUscito(anno, mese, oggi)) return mese;
  return null;
}

/** Un anno per riga, dal più recente: anche quelli senza coefficienti, che altrimenti userebbero l'1,5% di nascosto. */
export function anniTfr<T extends Mese>(righe: T[], oggi: Date, dalPrimo?: number): { anno: number; righe: T[] }[] {
  const presenti = righe.map((r) => r.anno);
  const ultimo = Math.max(oggi.getFullYear(), ...presenti);
  const primo = Math.min(oggi.getFullYear(), ...presenti, dalPrimo ?? Infinity);
  return Array.from({ length: ultimo - primo + 1 }, (_, i) => ultimo - i)
    .map((anno) => ({ anno, righe: righe.filter((r) => r.anno === anno) }));
}

/** Errore da mostrare accanto al campo, oppure null. */
export function erroreCoefficiente(valore: number | null, mese: number): string | null {
  if (valore === null) return "Scrivi il numero in percentuale, per esempio 4,285617.";
  // Per legge si aggiunge solo l'aumento dei prezzi: sotto la parte fissa maturata non si può scendere.
  const fissa = (1.5 * mese) / 12;
  if (valore < fissa - 0.000001) return `Troppo basso: a ${MESI[mese - 1]} la sola parte fissa è ${formattaPct(fissa)}.`;
  if (valore > 30) return "Troppo alto: controlla la virgola.";
  return null;
}

/** Un salto di oltre due punti dal mese inserito più vicino è quasi sempre un errore di battitura. */
export function saltoSospetto(valore: number, mese: number, righe: { mese: number; coefficiente_pct: number }[]): string | null {
  const vicino = righe.filter((r) => r.mese !== mese).sort((a, b) => Math.abs(a.mese - mese) - Math.abs(b.mese - mese))[0];
  // A inizio anno non c'è ancora un mese vicino, ma due punti in un mese o due non si vedono.
  if (!vicino && mese <= 2 && valore > 2) return `Molto alto per ${MESI[mese - 1]}: controllalo prima di salvare.`;
  if (!vicino || Math.abs(valore - vicino.coefficiente_pct) <= 2) return null;
  return `Molto diverso da ${MESI[vicino.mese - 1]} (${formattaPct(vicino.coefficiente_pct)}): controllalo prima di salvare.`;
}

/** «set 4,285617 + 0,375 fissa»: da dove viene la stima dell'anno. */
export function spiegaStima(righe: { mese: number; coefficiente_pct: number }[]): string | null {
  const { stimato, mese, valore } = coefficienteAnno(righe);
  if (!stimato || mese === null) return null;
  const fissa = 1.5 - (1.5 * mese) / 12;
  return `${MESI[mese - 1].slice(0, 3)} ${formattaNumero(valore - fissa)} + ${fissa.toLocaleString("it-IT")} fissa`;
}

const seiDecimali = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 6, maximumFractionDigits: 6 });
export const formattaNumero = (n: number) => seiDecimali.format(n);
export const formattaPct = (n: number) => `${formattaNumero(n)}%`;

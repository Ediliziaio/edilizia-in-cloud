/**
 * La copertura bancaria: quali mesi la banca non copre (01/12/2026).
 *
 * PERCHÉ ESISTE. Il collegamento bancario di Impresa Vulcano parte dal 19
 * agosto. Da gennaio al 18 agosto la quadratura non poteva confrontare niente,
 * e taceva: nessuna distinta fuori soglia, nessuna uscita non abbinata, la
 * striscia gialla muta. Il silenzio sembrava «tutto a posto», ed è così che
 * 151.036,59 € di pagamenti sono cresciuti per otto mesi.
 *
 * Un controllo che non può guardare deve dirlo. Logica pura, separata dal
 * componente perché si possa provare da sola; la fonte è `banca_copertura`.
 */

/** Un periodo in cui in banca non c'è nessun movimento. */
export interface PeriodoScoperto {
  dal: string | null;
  /** Il giorno prima del primo movimento che la banca porta, non la fine del mese. */
  al: string | null;
  mesi: number;
}

/** Com'è fatta la copertura, come la dà `banca_copertura(azienda)`. */
export interface CoperturaBanca {
  /**
   * Falso quando chi guarda non ha il permesso sui costi. In quel caso NON
   * arrivano zeri: senza questo campo uno zero si leggerebbe «coperto», che è
   * la bugia da cui nasce tutto questo.
   */
  permesso?: boolean;
  dal?: string | null;
  al?: string | null;
  mesi?: number | null;
  mesi_scoperti?: number | null;
  movimenti?: number | null;
  primo_movimento?: string | null;
  ultimo_movimento?: string | null;
  conti?: number | null;
  conti_manuali?: number | null;
  periodi?: PeriodoScoperto[] | null;
}

const intero = (v: number | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Quanti mesi la banca non copre. Zero anche quando non si ha il permesso di sapere. */
export function mesiScoperti(c: CoperturaBanca | undefined | null): number {
  if (!c || c.permesso === false) return 0;
  return intero(c.mesi_scoperti);
}

/**
 * Se c'è qualcosa da dire. Senza permesso si tace: non si dice né «coperto» né
 * «scoperto», perché non lo si sa — ed è meglio non dire niente che dire una
 * cosa falsa in verde.
 */
export function coperturaDaDire(c: CoperturaBanca | undefined | null): boolean {
  return mesiScoperti(c) > 0;
}

/** I periodi scoperti, dal più vecchio. Vuoto se non c'è niente da dire. */
export function periodiScoperti(c: CoperturaBanca | undefined | null): PeriodoScoperto[] {
  if (!coperturaDaDire(c)) return [];
  return [...(c?.periodi ?? [])]
    .filter((p) => intero(p.mesi) > 0)
    .sort((a, b) => String(a.dal ?? "").localeCompare(String(b.dal ?? "")));
}

/**
 * Nessun conto bancario collegato è un'altra cosa da un periodo mancante: non
 * manca un pezzo del confronto, il confronto non esiste. Si dice con altre
 * parole, altrimenti si propone di «completare» una cosa che non è mai iniziata.
 */
export function senzaContoCollegato(c: CoperturaBanca | undefined | null): boolean {
  return coperturaDaDire(c) && intero(c?.conti) === 0;
}

/**
 * Dove può finire l'estratto conto caricato a mano: un conto creato a mano
 * (`is_manual`). Con i conti Open Banking non si può: i movimenti li scrive il
 * collegamento, e due fonti sullo stesso conto vorrebbero dire righe doppie.
 */
export function puoCaricareSubito(contiManuali: number | null | undefined): boolean {
  return intero(contiManuali) > 0;
}

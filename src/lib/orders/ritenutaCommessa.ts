/**
 * Quanto la banca ha trattenuto sugli incassi di una commessa, e quanto è arrivato davvero sul conto.
 *
 * Si vede solo nel conto economico, come costo senza fattura dopo i margini (Florin, 26/12/2026): fascia, cassa e
 * PDF restano al lordo. È un anticipo di imposte che si recupera in dichiarazione, perciò il margine diretto e
 * quello dopo struttura non cambiano: la voce sta sotto, col margine che resta tolta anche lei.
 * - Ciò che è nel registro dei bonifici parlanti vale com'è scritto sulla contabile.
 * - Sul resto dell'incassato, se la commessa è con bonus, si stima: lordo ÷ 1,22 × aliquota del giorno,
 *   sulla sola parte pagata con bonifico parlante. Una stima resta segnata come tale.
 */
import { aliquotaBonifico } from "@/lib/fatturazione/bonificiParlanti";
import { IVA_SCORPORO_BANCA, RITENUTA_BONIFICO_PARLANTE } from "@/lib/orders/bonusFiscali";
import { arrotondaCentesimi } from "@/lib/numberUtils";
import type { ColonnePrevisione, PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import type { riepilogoBonificiCommessa } from "@/lib/orders/quadraturaCassaCommessa";

export type RitenutaCommessa =
  | { stato: "registrata" | "stimata"; trattenuto: number; netto: number }
  /** Registro in lettura, non letto, o fattura divisa tra più commesse: il netto non si può dire. */
  | { stato: "in_caricamento" | "da_verificare"; trattenuto: null; netto: null };

type RataPagata = { type?: string | null; amount?: number | string | null; is_paid?: boolean | null; paid_date?: string | null };

/** L'aliquota del giorno in cui le rate sono state pagate, pesata sugli importi. Senza date vale quella di oggi. */
function aliquotaMedia(rate: ReadonlyArray<RataPagata>): number {
  let peso = 0, somma = 0;
  for (const r of rate) {
    const aliquota = r.is_paid && r.type !== "financing" && r.paid_date ? aliquotaBonifico(r.paid_date.slice(0, 10)) : null;
    if (aliquota == null) continue;
    // Il saldo può avere l'importo a zero sulla rata, perché si calcola per differenza: la sua data conta lo stesso.
    const p = Math.max(Number(r.amount) || 0, 0.01);
    peso += p;
    somma += p * aliquota;
  }
  return peso > 0 ? somma / peso / 100 : RITENUTA_BONIFICO_PARLANTE;
}

/** Le rate pagate dalla finanziaria: tutte, o solo quelle già incassate. */
const finanziato = (rate: ReadonlyArray<RataPagata>, soloIncassate: boolean) => rate.reduce((s, r) =>
  r.type === "financing" && (!soloIncassate || r.is_paid) ? s + Math.max(0, Number(r.amount) || 0) : s, 0);

export function ritenutaCommessa(input: {
  incassato: number;
  conBonus: boolean;
  /** Da `quotaBonificoParlante`; null = ripartizione non ancora letta. */
  quotaParlante: number | null;
  /** "riservato" = chi guarda non può leggere il registro (lo vede solo chi amministra): si stima. */
  registro: ReturnType<typeof riepilogoBonificiCommessa> | "riservato" | "in_caricamento" | "errore";
  rate: ReadonlyArray<RataPagata>;
}): RitenutaCommessa | null {
  const { incassato, conBonus, quotaParlante, registro, rate } = input;
  if (!Number.isFinite(incassato) || incassato <= 0) return null;
  const sospesa = (stato: "in_caricamento" | "da_verificare"): RitenutaCommessa => ({ stato, trattenuto: null, netto: null });
  // Senza bonus un bonifico parlante è un caso raro: finché il registro non risponde vale il lordo, come sempre.
  if (registro === "in_caricamento") return conBonus ? sospesa("in_caricamento") : null;
  if (registro === "errore") return conBonus ? sospesa("da_verificare") : null;
  const registrato = registro === "riservato" ? { da_verificare: false, lordo: 0, ritenuta: 0, commissioni: 0 } : registro;
  if (registrato.da_verificare || registrato.lordo == null) return sospesa("da_verificare");
  // Più bonifici registrati che incassi: uno dei due è sbagliato, e il saldo non si inventa.
  if (registrato.lordo > incassato + 0.01) return sospesa("da_verificare");

  // Quello che paga la finanziaria non è un bonifico parlante: arriva intero.
  const residuo = Math.max(0, incassato - finanziato(rate, true) - registrato.lordo);
  if (conBonus && residuo > 0.01 && quotaParlante == null) return sospesa("in_caricamento");
  const stima = conBonus && residuo > 0.01
    ? arrotondaCentesimi((residuo * (quotaParlante ?? 1) / (1 + IVA_SCORPORO_BANCA)) * aliquotaMedia(rate)) : 0;
  const trattenuto = arrotondaCentesimi(registrato.ritenuta + registrato.commissioni + stima);
  if (trattenuto <= 0) return null;
  return { stato: stima > 0 ? "stimata" : "registrata", trattenuto, netto: arrotondaCentesimi(incassato - trattenuto) };
}

/** La voce «Trattenuta bancaria» del conto economico. */
export interface TrattenutaConto { colonne: ColonnePrevisione; stimata: boolean; daVerificare: boolean }

/**
 * Budget: sul contratto iniziale. Ad oggi: sugli incassi. A finire: su quello che il cliente deve ancora pagare.
 * `null` quando la commessa non è con bonus e nessun bonifico parlante è registrato: la voce non c'è.
 */
export function trattenutaConto(input: {
  ritenuta: RitenutaCommessa | null;
  conBonus: boolean;
  quotaParlante: number | null;
  incassato: number;
  /** Contratto con varianti e IVA. */
  totaleLordo: number;
  /** Contratto iniziale diviso contratto con varianti. */
  quotaIniziale: number;
  rate: ReadonlyArray<RataPagata>;
}): TrattenutaConto | null {
  const { ritenuta, conBonus, quotaParlante, incassato, totaleLordo, quotaIniziale, rate } = input;
  if (!ritenuta && (!conBonus || quotaParlante === 0)) return null;
  const aliquota = !conBonus ? 0 : quotaParlante == null ? null : quotaParlante * RITENUTA_BONIFICO_PARLANTE / (1 + IVA_SCORPORO_BANCA);
  const consuntivo = ritenuta ? ritenuta.trattenuto : 0;
  const daFinanziaria = finanziato(rate, false);
  const residuo = Math.max(0, totaleLordo - incassato - (daFinanziaria - finanziato(rate, true)));
  const aFinire = aliquota == null ? null : arrotondaCentesimi(residuo * aliquota);
  const finale = consuntivo == null || aFinire == null ? null : arrotondaCentesimi(consuntivo + aFinire);
  const budget = aliquota == null ? null : arrotondaCentesimi(Math.max(0, totaleLordo * quotaIniziale - daFinanziaria) * aliquota);
  return {
    colonne: { budget, consuntivo, aFinire, finale, delta: budget == null || finale == null ? null : arrotondaCentesimi(finale - budget) },
    stimata: ritenuta?.stato !== "registrata" || !!aFinire,
    daVerificare: ritenuta?.stato === "da_verificare",
  };
}

/** «costo senza fattura», e quanto ci si può fidare della cifra. */
export const notaTrattenuta = (tr: TrattenutaConto, t: (testo: string) => string = (x) => x) =>
  tr.daVerificare ? t("Trattenuta della banca da verificare") : tr.stimata ? t("costo senza fattura · stima") : t("costo senza fattura");

/** Da quale margine si toglie: quello dopo struttura, o il diretto se la quota di struttura non c'è. */
export const baseTrattenuta = (p: PrevisioneAFinire) =>
  p.struttura.consuntivo != null || p.struttura.finale != null ? p.margineDopoStruttura : p.margineDiretto;

/** Il margine che resta tolta la trattenuta, colonna per colonna. */
export function margineDopoTrattenuta(m: ColonnePrevisione, tr: ColonnePrevisione): ColonnePrevisione {
  const meno = (a: number | null, b: number | null) => (a == null || b == null ? null : arrotondaCentesimi(a - b));
  const c = { budget: meno(m.budget, tr.budget), consuntivo: meno(m.consuntivo, tr.consuntivo), aFinire: meno(m.aFinire, tr.aFinire), finale: meno(m.finale, tr.finale) };
  return { ...c, delta: meno(c.finale, c.budget) };
}

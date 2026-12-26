/**
 * Quanto la banca ha trattenuto sugli incassi di una commessa, e quanto è arrivato davvero sul conto.
 *
 * L'incassato resta lordo: il cliente ha pagato tutto, e la ritenuta è un anticipo di imposte che l'impresa
 * recupera in dichiarazione. Non è un costo e non tocca i margini, ma sul conto non è arrivata: il saldo di
 * cassa parte quindi dal netto.
 * - Ciò che è nel registro dei bonifici parlanti vale com'è scritto sulla contabile.
 * - Sul resto dell'incassato, se la commessa è con bonus, si stima: lordo ÷ 1,22 × aliquota del giorno,
 *   sulla sola parte pagata con bonifico parlante. Una stima resta segnata come tale.
 */
import { aliquotaBonifico } from "@/lib/fatturazione/bonificiParlanti";
import { IVA_SCORPORO_BANCA, RITENUTA_BONIFICO_PARLANTE } from "@/lib/orders/bonusFiscali";
import { arrotondaCentesimi } from "@/lib/numberUtils";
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

  const residuo = Math.max(0, incassato - registrato.lordo);
  if (conBonus && residuo > 0.01 && quotaParlante == null) return sospesa("in_caricamento");
  const stima = conBonus && residuo > 0.01
    ? arrotondaCentesimi((residuo * (quotaParlante ?? 1) / (1 + IVA_SCORPORO_BANCA)) * aliquotaMedia(rate)) : 0;
  const trattenuto = arrotondaCentesimi(registrato.ritenuta + registrato.commissioni + stima);
  if (trattenuto <= 0) return null;
  return { stato: stima > 0 ? "stimata" : "registrata", trattenuto, netto: arrotondaCentesimi(incassato - trattenuto) };
}

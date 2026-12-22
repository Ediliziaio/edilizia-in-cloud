/**
 * I rapportini da approvare, settimana per settimana (22/12/2026): da una parte quelli in regola, che si approvano
 * insieme; dall'altra i pochi da guardare, ognuno col motivo in due parole.
 *
 * I controlli sono quelli dell'approvazione (reviewLaborReport), letti una volta per tutta la settimana. In più: tante
 * ore alla stessa persona sommando i cantieri (nei dati veri c'erano giornate da 16, 18 e 24 ore che nessuno segnalava),
 * giorni festivi, e ore di chi quel giorno risulta assente. L'approvazione rifà comunque i suoi controlli.
 */
import type { ParametriCostoAzienda } from "@/lib/costoPersonale";
import { domenicaDi, lunediDi } from "@/lib/finance/incassiSettimanali";
import { nomeCantiere } from "@/lib/orders/rapportiniMese";
import { italianHolidays, projectHoliday, type Holiday } from "@/lib/personale/calendarioLavorativo";
import { reviewLaborReport, type LaborEmployee, type LaborReport } from "./laborCostReview";

/** Oltre queste ore in un giorno, sommando tutti i cantieri, qualcuno deve dare un'occhiata. */
export const ORE_GIORNO_NORMALI = 10;

export interface RapportinoInAttesa extends LaborReport { order?: Parameters<typeof nomeCantiere>[0]["order"] }
export interface Motivo { testo: string; dati?: Record<string, string | number> }
export interface RapportinoVisto {
  id: string; orderId: string; data: string; cantiere: string; persone: string[]; ore: number;
  stato: string | null; approvato: boolean | null; updated_at: string; motivi: Motivo[];
  /** È di chi guarda: lo decide un altro dell'ufficio. */
  mio: boolean;
}
export interface Settimana { dal: string; al: string; daVedere: RapportinoVisto[]; inRegola: RapportinoVisto[]; ore: number }

export interface ContestoSettimane {
  /** Da approvare e già approvati degli stessi giorni: le ore di una persona si sommano su tutti. */
  giornate: readonly LaborReport[];
  dipendenti: LaborEmployee[];
  mostraCosti: boolean;
  parametri?: ParametriCostoAzienda | null;
  festivita: readonly Holiday[];
  /** «dipendente|giorno» → che cosa risulta in Presenze («ferie», «malattia»…). */
  assenze: ReadonlyMap<string, string>;
  puoDecidereSu: (autore: string | null | undefined) => boolean;
}

function festivo(giorno: string, festivita: readonly Holiday[]) {
  if (new Date(`${giorno}T12:00:00Z`).getUTCDay() === 0) return true;
  const anno = Number(giorno.slice(0, 4));
  return [...italianHolidays(anno), ...festivita].some((h) => projectHoliday(h, anno)?.projectedDate === giorno);
}

function guarda(r: RapportinoInAttesa, delGiorno: LaborReport[], c: ContestoSettimane): RapportinoVisto {
  const v = reviewLaborReport(r, delGiorno, c.dipendenti, c.mostraCosti, null, c.parametri);
  const motivi: Motivo[] = [];
  const ore = v.rows.reduce((s, x) => s + (x.hours ?? 0), 0);
  const mio = !c.puoDecidereSu(r.user_id);
  if (mio) motivi.push({ testo: "È tuo: lo approva un altro dell'ufficio" });
  if (ore <= 0) motivi.push({ testo: "Senza ore" });
  const visti = new Set<string>();
  for (const x of v.rows) {
    const nome = x.name;
    if (visti.has(x.key)) motivi.push({ testo: "{nome} compare due volte", dati: { nome } });
    visti.add(x.key);
    if (!x.hours) { if (ore > 0) motivi.push({ testo: "{nome} è senza ore", dati: { nome } }); continue; }
    // Senza elenco delle persone le ore sono di chi l'ha scritto: se non ha una scheda, non vanno a nessuno.
    if (x.kind === "unresolved") motivi.push(x.key.startsWith("user:") ? { testo: "Chi l'ha scritto non ha una scheda dipendente" } : { testo: "{nome} non è collegato a una scheda", dati: { nome } });
    if (x.kind === "external") continue; // le ore di una ditta sono di più persone
    if (x.hours + x.otherHours > ORE_GIORNO_NORMALI)
      motivi.push(x.otherHours ? { testo: "{nome}: {ore} ore quel giorno, contando gli altri cantieri", dati: { nome, ore: x.hours + x.otherHours } } : { testo: "{nome}: {ore} ore quel giorno", dati: { nome, ore: x.hours } });
    if (c.mostraCosti && x.kind === "employee" && x.rate?.amount == null) motivi.push({ testo: "{nome} non ha il costo orario", dati: { nome } });
    const assenza = x.employee && c.assenze.get(`${x.employee.id}|${r.data_lavoro}`);
    if (assenza) motivi.push({ testo: "{nome} quel giorno risulta assente", dati: { nome, assenza } });
  }
  for (const nome of new Set(v.overlaps.map((o) => o.participant))) motivi.push({ testo: "{nome} è anche in un altro rapportino dello stesso cantiere", dati: { nome } });
  if (ore > 0 && festivo(r.data_lavoro, c.festivita)) motivi.push({ testo: "Giorno festivo" });
  // Un controllo dell'approvazione che qui non ha ancora la sua frase: il rapportino non deve sembrare in regola.
  if (!motivi.length) for (const testo of [...v.blockers, ...v.warnings]) motivi.push({ testo });
  return {
    id: r.id, orderId: r.order_id, data: r.data_lavoro, cantiere: nomeCantiere({ order: r.order ?? null }),
    persone: v.rows.filter((x) => !(x.kind === "unresolved" && x.key.startsWith("user:"))).map((x) => x.name), ore: Math.round(ore * 100) / 100, stato: r.stato, approvato: r.approvato ?? null, updated_at: r.updated_at, motivi, mio,
  };
}

/** Dalla settimana più vecchia: è quella che tiene fermo il mese da chiudere. */
export function settimaneDaApprovare(inAttesa: readonly RapportinoInAttesa[], contesto: ContestoSettimane): Settimana[] {
  const perGiorno = new Map<string, LaborReport[]>();
  for (const r of contesto.giornate) perGiorno.set(r.data_lavoro, [...(perGiorno.get(r.data_lavoro) ?? []), r]);
  const settimane = new Map<string, Settimana>();
  for (const r of [...inAttesa].sort((a, b) => a.data_lavoro.localeCompare(b.data_lavoro) || a.id.localeCompare(b.id))) {
    const dal = lunediDi(r.data_lavoro);
    const s = settimane.get(dal) ?? { dal, al: domenicaDi(r.data_lavoro), daVedere: [], inRegola: [], ore: 0 };
    settimane.set(dal, s);
    const visto = guarda(r, perGiorno.get(r.data_lavoro) ?? [], contesto);
    (visto.motivi.length ? s.daVedere : s.inRegola).push(visto);
    s.ore = Math.round((s.ore + visto.ore) * 100) / 100;
  }
  return [...settimane.values()];
}

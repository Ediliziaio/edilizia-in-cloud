/**
 * I numeri della Pubblicità (25/12/2026): quanto si spende, quanti contatti arrivano, quanto costa ognuno.
 *
 * Prima «Spesa del mese» sommava tutto lo storico di `campaign_costs`, la spesa letta da Facebook non arrivava mai
 * all'elenco e un contatto poteva finire in due campagne dal nome simile. Qui:
 * - ogni numero vale per un periodo, scritto accanto;
 * - un contatto sta in una campagna sola, riconosciuta dal codice (o dal nome identico);
 * - ciò che non è stato letto è `null`, mai zero;
 * - sotto `MINIMO_PER_GIUDICARE` contatti non si dice se il costo è buono o cattivo.
 */
import { piattaformaDelContatto, type MetaAttributedContactLike } from "./crmAttribution";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";

/** Sotto questi contatti un costo medio cambia a ogni richiesta: si mostra, ma non si giudica. */
export const MINIMO_PER_GIUDICARE = 5;
/** Quanto sopra l'obiettivo un costo diventa «troppo»: la stessa soglia dei consigli del dettaglio. */
const SOPRA_OBIETTIVO = 1.35;
/** Giorni usati per dire «al massimo spendi»: un mese tondo. */
export const GIORNI_SPESA_MASSIMA = 30;

export type PiattaformaInserzione = "meta" | "google";

export interface CampagnaDaContare {
  id: string;
  nome: string;
  piattaforma: PiattaformaInserzione;
  /** Il codice che la campagna ha su Facebook o su Google; manca finché non è pubblicata. */
  codice: string | null;
  inCorso: boolean;
  /** Creata su Facebook o Google: solo allora una spesa può esserci. */
  pubblicata: boolean;
  pubblicataIl?: string | null;
  obiettivoCostoCent?: number;
}

export interface RigaSpesa {
  piattaforma: PiattaformaInserzione;
  /** `id` nostro per Facebook, codice Google per Google, vuoto per i costi scritti a mano. */
  campagna: string | null;
  nome: string | null;
  giorno: string;
  cent: number;
  /** Solo Google in diretta. Si arrotonda dopo la somma del periodo. */
  micros?: number;
  copertura?: Periodo;
}

export interface ContattoInserzione extends MetaAttributedContactLike {
  id: string;
  created_at: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  source_campaign_id?: string | null;
  attr_campaign?: string | null;
  meta_campaign_id?: string | null;
  google_campaign_id?: string | null;
}

export interface Periodo { da: string; a: string }

export interface NumeriInserzione {
  /** `null` = non letta: si scrive «—» col perché. */
  spesaCent: number | null;
  contatti: number | null;
  /** `null` anche con zero contatti: una divisione che non si può fare. */
  costoCent: number | null;
  spesaPrimaCent: number | null;
  contattiPrima: number | null;
  costoPrimaCent: number | null;
}

export type MotivoSpesaMancante = "non_pubblicata" | "non_letta";

export interface NumeriCampagna extends NumeriInserzione {
  motivo?: MotivoSpesaMancante;
}

const uguale = (v: string | null | undefined) => String(v ?? "").trim().toLowerCase();
const giornoDi = (iso: string) => format(new Date(iso), "yyyy-MM-dd");
const dentro = (giorno: string, p: Periodo) => giorno >= p.da && giorno <= p.a;

/** Gli stessi giorni, subito prima. */
export function periodoPrecedente({ da, a }: Periodo): Periodo {
  const inizio = parseISO(da);
  const giorni = differenceInCalendarDays(parseISO(a), inizio) + 1;
  return { da: format(addDays(inizio, -giorni), "yyyy-MM-dd"), a: format(addDays(inizio, -1), "yyyy-MM-dd") };
}

/** Fonte CRM e clic concordano, ma manca il codice della campagna Google. */
export function clicGoogleSenzaCodice(c: ContattoInserzione): boolean {
  return !uguale(c.google_campaign_id) && /^(google[ _-]?ads|adwords)$/.test(uguale(c.source))
    && [c.gclid, c.gbraid, c.wbraid].some(v => uguale(v) !== "");
}

/** La campagna di un contatto: prima il codice, poi il nome identico. Mai «il nome contiene». */
export function campagnaDelContatto(c: ContattoInserzione, campagne: readonly CampagnaDaContare[]): string | null {
  if (clicGoogleSenzaCodice(c) && (c.meta_campaign_id || c.meta_ad_id || c.meta_adset_id
    || /meta|facebook|instagram/.test(uguale(c.attr_source)) || /paid[_ ]social/.test(uguale(c.attr_medium)))) return null;
  const esplicito = uguale(c.google_campaign_id || c.meta_campaign_id);
  if (c.google_campaign_id && c.meta_campaign_id) return null;
  const piattaforma = c.google_campaign_id ? "google" : c.meta_campaign_id ? "meta"
    : piattaformaDelContatto({ ...c, source_campaign_id: null });
  const candidate = campagne.filter(x => x.pubblicata && (!piattaforma || x.piattaforma === piattaforma));
  const codici = [c.source_campaign_id, c.attr_campaign].map(uguale).filter(Boolean);
  for (const codice of esplicito ? [esplicito] : codici) {
    const elenco = candidate.filter(x => uguale(x.id) === codice || uguale(x.codice) === codice);
    if (elenco.length) return elenco.length === 1 ? elenco[0].id : null;
  }
  // Un codice della piattaforma sconosciuto non va sostituito col nome di un'altra campagna.
  if (esplicito) return null;
  const stessoNome = candidate.filter(x => uguale(x.nome).length >= 3 && codici.includes(uguale(x.nome)));
  return stessoNome.length === 1 ? stessoNome[0].id : null;
}

/** I contatti di una campagna nel periodo, dal più recente. */
export function contattiDellaCampagna(id: string, contatti: readonly ContattoInserzione[], campagne: readonly CampagnaDaContare[], periodo: Periodo): ContattoInserzione[] {
  return contatti.filter((c) => dentro(giornoDi(c.created_at), periodo) && campagnaDelContatto(c, campagne) === id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Il periodo a pezzi di sette giorni, dal più recente. L'ultimo può essere più corto. */
export function settimane({ da, a }: Periodo): Periodo[] {
  const v: Periodo[] = [];
  for (let fine = a; fine >= da;) {
    const inizio = format(addDays(parseISO(fine), -6), "yyyy-MM-dd");
    v.push({ da: inizio < da ? da : inizio, a: fine });
    fine = format(addDays(parseISO(inizio), -1), "yyyy-MM-dd");
  }
  return v;
}

const centesimi = (micros: number | null) => micros === null ? null : Math.round(micros / 10_000);
const costo = (micros: number | null, contatti: number | null) =>
  micros === null || !contatti ? null : centesimi(micros / contatti);

/** Una sola scansione delle spese, anche nei conti con molte campagne e mesi di dati. */
function indicizzaSpese(spese: readonly RigaSpesa[], campagne: readonly CampagnaDaContare[]) {
  const indice = new Map<string, RigaSpesa[]>();
  const ultimo = new Map<PiattaformaInserzione, string>();
  const nomi = new Map<string, number>();
  for (const c of campagne) {
    const chiave = c.piattaforma + ":" + uguale(c.nome);
    nomi.set(chiave, (nomi.get(chiave) ?? 0) + 1);
  }
  for (const r of spese) {
    const chiave = r.piattaforma + (r.campagna === null ? ":nome:" + uguale(r.nome) : ":id:" + uguale(r.campagna));
    const elenco = indice.get(chiave) ?? [];
    elenco.push(r);
    indice.set(chiave, elenco);
    if ((ultimo.get(r.piattaforma) ?? "") < r.giorno) ultimo.set(r.piattaforma, r.giorno);
  }
  return (c: CampagnaDaContare) => {
    const prefix = c.piattaforma + ":id:";
    const righe = indice.get(prefix + uguale(c.id)) ?? (c.codice ? indice.get(prefix + uguale(c.codice)) : undefined);
    const univoco = nomi.get(c.piattaforma + ":" + uguale(c.nome)) === 1;
    const manuali = univoco ? indice.get(c.piattaforma + ":nome:" + uguale(c.nome)) : undefined;
    return { righe: righe ?? manuali ?? [], ultimo: ultimo.get(c.piattaforma) ?? null };
  };
}

function microsNelPeriodo(righe: readonly RigaSpesa[], p: Periodo, ultimoGiorno: string | null): number | null {
  const nel = righe.filter((r) => dentro(r.giorno, p));
  if (nel.length) return nel.reduce((s, r) => s + (r.micros ?? r.cent * 10_000), 0);
  if (righe.some(r => r.copertura && r.copertura.da <= p.da && r.copertura.a >= p.a)) return 0;
  // Nessuna riga: è uno zero vero solo se quei giorni sono stati letti e la campagna ha già una storia.
  if (!righe.length || !ultimoGiorno || ultimoGiorno < p.da) return null;
  return righe.some((r) => r.giorno < p.da) ? 0 : null;
}

export function calcolaNumeri({ campagne, spese, contatti, periodo }: {
  campagne: readonly CampagnaDaContare[];
  /** `null` = lettura non riuscita. */
  spese: readonly RigaSpesa[] | null;
  contatti: readonly ContattoInserzione[] | null;
  periodo: Periodo;
}): { perCampagna: Map<string, NumeriCampagna>; totale: NumeriInserzione; senzaSpesa: string[]; contattiNonAbbinati: number; googleSenzaCampagna: number } {
  const prima = periodoPrecedente(periodo);
  const conta = new Map<string, { ora: number; prima: number }>();
  let googleSenzaCampagna = 0, googlePrima = 0;
  let contattiNonAbbinati = 0;
  const visti = new Set<string>();
  for (const c of contatti ?? []) {
    if (visti.has(c.id)) continue;
    visti.add(c.id);
    const g = giornoDi(c.created_at);
    const ora = dentro(g, periodo);
    if (!ora && !dentro(g, prima)) continue;
    const id = campagnaDelContatto(c, campagne);
    if (!id) {
      if (clicGoogleSenzaCodice(c)) {
        if (ora) googleSenzaCampagna++; else googlePrima++;
      } else if (ora) contattiNonAbbinati++;
      continue;
    }
    const n = conta.get(id) ?? { ora: 0, prima: 0 };
    if (ora) n.ora += 1; else n.prima += 1;
    conta.set(id, n);
  }

  const perCampagna = new Map<string, NumeriCampagna>();
  const senzaSpesa: string[] = [];
  const oggi = format(new Date(), "yyyy-MM-dd");
  const speseDi = indicizzaSpese(spese ?? [], campagne);
  let totaleMicros: number | null = null, primaMicros: number | null = null;
  let costoIncompleto = false, costoPrimaIncompleto = false;
  for (const c of campagne) {
    const { righe, ultimo } = speseDi(c);
    const micros = microsNelPeriodo(righe, periodo, ultimo);
    const precedenti = righe.some(r => r.giorno <= prima.da) ? microsNelPeriodo(righe, prima, ultimo) : null;
    if (micros !== null) totaleMicros = (totaleMicros ?? 0) + micros;
    if (precedenti !== null) primaMicros = (primaMicros ?? 0) + precedenti;
    const spesaCent = centesimi(micros);
    const spesaPrimaCent = centesimi(precedenti);
    const n = contatti ? conta.get(c.id) ?? { ora: 0, prima: 0 } : null;
    const contattiOra = n && (c.pubblicata || n.ora > 0) ? n.ora : null;
    if (contattiOra && spesaCent === null) costoIncompleto = true;
    if (n?.prima && spesaPrimaCent === null) costoPrimaIncompleto = true;
    perCampagna.set(c.id, {
      spesaCent, contatti: contattiOra, costoCent: costo(micros, contattiOra),
      spesaPrimaCent, contattiPrima: n ? n.prima : null, costoPrimaCent: costo(precedenti, n?.prima ?? null),
      motivo: spesaCent !== null ? undefined : c.pubblicata ? "non_letta" : "non_pubblicata",
    });
    // Appena partita: i primi dati arrivano dopo qualche ora, non è un guasto.
    const partitaOggi = !!c.pubblicataIl && giornoDi(c.pubblicataIl) >= oggi;
    if (c.inCorso && spesaCent === null && !partitaOggi) senzaSpesa.push(c.id);
  }

  const voci = [...perCampagna.values()];
  const somma = (leggi: (n: NumeriCampagna) => number | null) => {
    const note = voci.map(leggi).filter((v): v is number => v !== null);
    return note.length ? note.reduce((s, v) => s + v, 0) : null;
  };
  // Manca la spesa di una campagna in corso: una somma parziale sembrerebbe quella vera.
  const coperto = (p: Periodo) => spese?.some(r => r.piattaforma === "google" && r.copertura
    && r.copertura.da <= p.da && r.copertura.a >= p.a);
  if (senzaSpesa.length || (googleSenzaCampagna && !coperto(periodo))) totaleMicros = null;
  if (googlePrima && !coperto(prima)) primaMicros = null;
  if (totaleMicros === null || voci.some(n => n.spesaCent !== null && n.spesaPrimaCent === null)) primaMicros = null;
  const spesaCent = centesimi(totaleMicros);
  const spesaPrimaCent = centesimi(primaMicros);
  const contattiOra = googleSenzaCampagna ? googleSenzaCampagna + (somma(n => n.contatti) ?? 0) : somma(n => n.contatti);
  const contattiPrima = googlePrima ? googlePrima + (somma(n => n.contattiPrima) ?? 0) : somma(n => n.contattiPrima);
  return {
    perCampagna, senzaSpesa, contattiNonAbbinati, googleSenzaCampagna,
    totale: {
      spesaCent, contatti: contattiOra, costoCent: costoIncompleto ? null : costo(totaleMicros, contattiOra),
      spesaPrimaCent, contattiPrima, costoPrimaCent: costoPrimaIncompleto ? null : costo(primaMicros, contattiPrima),
    },
  };
}

export type GiudizioCosto = "pochi" | "alto" | "in_linea" | null;

/** Il costo per contatto contro l'obiettivo della campagna. `null` = non si può dire. */
export function giudicaCosto(n: Pick<NumeriInserzione, "contatti" | "costoCent">, obiettivoCent?: number): GiudizioCosto {
  if (n.costoCent === null || !n.contatti) return null;
  if (n.contatti < MINIMO_PER_GIUDICARE) return "pochi";
  if (!obiettivoCent) return null;
  return n.costoCent > obiettivoCent * SOPRA_OBIETTIVO ? "alto" : "in_linea";
}

/** Ha speso almeno cinque volte l'obiettivo per un contatto e non ne è arrivato nessuno. */
export function spendeSenzaContatti(n: Pick<NumeriInserzione, "spesaCent" | "contatti">, obiettivoCent?: number): boolean {
  return !!obiettivoCent && n.contatti === 0 && (n.spesaCent ?? 0) >= obiettivoCent * MINIMO_PER_GIUDICARE;
}

/** Il massimo che può uscire dal conto in un mese, col budget di oggi. Solo da leggere: niente di tutto questo si invia. */
export const spesaMassimaCent = (budgetGiornoCent: number, giorni = GIORNI_SPESA_MASSIMA) => Math.max(0, budgetGiornoCent) * giorni;

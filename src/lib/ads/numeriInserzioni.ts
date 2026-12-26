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
}

export interface ContattoInserzione {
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

/** La campagna di un contatto: prima il codice, poi il nome identico. Mai «il nome contiene». */
export function campagnaDelContatto(c: ContattoInserzione, campagne: readonly CampagnaDaContare[]): string | null {
  const codici = [c.meta_campaign_id, c.google_campaign_id, c.source_campaign_id, c.attr_campaign].map(uguale).filter(Boolean);
  const perCodice = campagne.find((x) => codici.includes(uguale(x.id)) || (!!x.codice && codici.includes(uguale(x.codice))));
  if (perCodice) return perCodice.id;
  const stessoNome = campagne.filter((x) => uguale(x.nome).length >= 3 && codici.includes(uguale(x.nome)));
  // Due campagne con lo stesso nome: non si sa quale, quindi nessuna.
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

const costo = (spesa: number | null, contatti: number | null) =>
  spesa === null || !contatti ? null : Math.round(spesa / contatti);

function righeDi(c: CampagnaDaContare, spese: readonly RigaSpesa[]): RigaSpesa[] {
  const letteDallaPiattaforma = spese.filter((r) => r.piattaforma === c.piattaforma && r.campagna !== null
    && (uguale(r.campagna) === uguale(c.id) || (!!c.codice && uguale(r.campagna) === uguale(c.codice))));
  if (letteDallaPiattaforma.length) return letteDallaPiattaforma;
  // I costi scritti a mano valgono solo se la piattaforma non ha dato niente: insieme conterebbero due volte.
  return spese.filter((r) => r.piattaforma === c.piattaforma && r.campagna === null && uguale(r.nome) === uguale(c.nome));
}

function spesaNelPeriodo(righe: readonly RigaSpesa[], p: Periodo, ultimoGiorno: string | null): number | null {
  const nel = righe.filter((r) => dentro(r.giorno, p));
  if (nel.length) return nel.reduce((s, r) => s + r.cent, 0);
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
}): { perCampagna: Map<string, NumeriCampagna>; totale: NumeriInserzione; senzaSpesa: string[]; contattiNonAbbinati: number } {
  const prima = periodoPrecedente(periodo);
  const conta = new Map<string, { ora: number; prima: number }>();
  let contattiNonAbbinati = 0;
  for (const c of contatti ?? []) {
    const g = giornoDi(c.created_at);
    const ora = dentro(g, periodo);
    if (!ora && !dentro(g, prima)) continue;
    const id = campagnaDelContatto(c, campagne);
    if (!id) { if (ora) contattiNonAbbinati += 1; continue; }
    const n = conta.get(id) ?? { ora: 0, prima: 0 };
    if (ora) n.ora += 1; else n.prima += 1;
    conta.set(id, n);
  }

  const perCampagna = new Map<string, NumeriCampagna>();
  const senzaSpesa: string[] = [];
  const oggi = format(new Date(), "yyyy-MM-dd");
  for (const c of campagne) {
    const righe = spese ? righeDi(c, spese) : [];
    const fonte = (spese ?? []).filter((r) => r.piattaforma === c.piattaforma);
    const ultimo = fonte.reduce<string | null>((m, r) => (!m || r.giorno > m ? r.giorno : m), null);
    const primoGiorno = righe.reduce<string | null>((m, r) => (!m || r.giorno < m ? r.giorno : m), null);
    const spesaCent = spese ? spesaNelPeriodo(righe, periodo, ultimo) : null;
    // Il confronto vale solo se i giorni di prima sono stati letti per intero.
    const spesaPrimaCent = primoGiorno && primoGiorno <= prima.da ? spesaNelPeriodo(righe, prima, ultimo) : null;
    const n = contatti ? conta.get(c.id) ?? { ora: 0, prima: 0 } : null;
    const contattiOra = n && (c.pubblicata || n.ora > 0) ? n.ora : null;
    perCampagna.set(c.id, {
      spesaCent, contatti: contattiOra, costoCent: costo(spesaCent, contattiOra),
      spesaPrimaCent, contattiPrima: n ? n.prima : null, costoPrimaCent: costo(spesaPrimaCent, n?.prima ?? null),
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
  const spesaCent = senzaSpesa.length ? null : somma((n) => n.spesaCent);
  const conStoria = voci.filter((n) => n.spesaCent !== null);
  const confrontabile = conStoria.length > 0 && conStoria.every((n) => n.spesaPrimaCent !== null);
  const spesaPrimaCent = confrontabile && spesaCent !== null ? somma((n) => n.spesaPrimaCent) : null;
  const contattiOra = contatti ? somma((n) => n.contatti) : null;
  const contattiPrima = contatti ? somma((n) => n.contattiPrima) : null;
  return {
    perCampagna, senzaSpesa, contattiNonAbbinati,
    totale: {
      spesaCent, contatti: contattiOra, costoCent: costo(spesaCent, contattiOra),
      spesaPrimaCent, contattiPrima, costoPrimaCent: costo(spesaPrimaCent, contattiPrima),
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

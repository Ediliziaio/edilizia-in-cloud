/** Il lavoro quotidiano dell'agenzia: lead, campagne, obiettivi, report, attività. Modulo puro. */
import type { DatiCommerciale } from "@/lib/agenzia/commerciale";
import { indici, type CampagnaAgenzia, type ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { formatCurrency } from "@/lib/formatters";
import { PERIODI, dataBreve, giornoIso, intervalloPeriodo, variazione, type PeriodoReport } from "@/lib/periodoReport";

// ─── Lead ───────────────────────────────────────────────────────────────────
export const STATI_LEAD = [
  { value: "senza_risposta", label: "Senza risposta" }, { value: "nuovo", label: "Nuovi" }, { value: "fermo", label: "Fermi" },
  { value: "in_lavorazione", label: "In lavorazione" }, { value: "vinto", label: "Vinti" }, { value: "perso", label: "Persi" },
] as const;
export type StatoLead = (typeof STATI_LEAD)[number]["value"];
export const CANALI = [{ value: "meta", label: "Facebook e Instagram" }, { value: "google", label: "Google" }, { value: "sito", label: "Sito e moduli" }, { value: "altro", label: "Altro" }] as const;
export const nomeCanale = (c: string) => CANALI.find((x) => x.value === c)?.label ?? "Altro";

export interface LeadAgenzia {
  contact_id: string; company_id: string; azienda: string; nome: string; telefono: string | null; email: string | null; citta: string | null;
  creato: string; canale: string; campagna: string | null; stato: StatoLead; prima_azione: string | null; ultima_azione: string | null; ha_scritto: string | null;
  fase: string | null; assegnato: string | null;
}
export interface PaginaLead {
  totale: number; per_stato: Partial<Record<StatoLead, number>>; per_azienda: { company_id: string; nome: string; lead: number }[];
  senza_permesso: { company_id: string; nome: string }[]; righe: LeadAgenzia[];
}

/** I lead di novembre ancora fermi contano anche il primo dicembre: qui si parte da 30 giorni, non dal mese. */
export const PERIODI_LEAD = [{ value: "30", label: "Ultimi 30 giorni" }, { value: "90", label: "Ultimi 90 giorni" }, ...PERIODI] as const;
export function intervalloLead(valore: string | null, oggi = new Date()): { periodo: string; dal: string; al: string } {
  const noto = PERIODI_LEAD.find((p) => p.value === valore)?.value ?? "30";
  if (noto !== "30" && noto !== "90") return { periodo: noto, ...intervalloPeriodo(noto as PeriodoReport, oggi) };
  return { periodo: noto, dal: giornoIso(new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - Number(noto) + 1)), al: giornoIso(oggi) };
}

const ORA = 3_600_000;
function da(iso: string, adesso: number): string {
  const ore = Math.max(0, Math.floor((adesso - Date.parse(iso)) / ORA));
  if (ore < 1) return "meno di un’ora";
  if (ore < 48) return ore === 1 ? "1 ora" : `${ore} ore`;
  return `${Math.floor(ore / 24)} giorni`;
}
/** Perché quel lead è in quello stato, detto per esteso. */
export function perche(l: LeadAgenzia, adesso = Date.now()): string {
  if (l.stato === "senza_risposta") return l.ha_scritto ? `Ha scritto da ${da(l.ha_scritto, adesso)} e aspetta risposta` : `Arrivato da ${da(l.creato, adesso)}, nessuno l’ha contattato`;
  if (l.stato === "nuovo") return `Arrivato da ${da(l.creato, adesso)}, da contattare`;
  if (l.ultima_azione) return `Ultimo contatto da ${da(l.ultima_azione, adesso)}`;
  return `Arrivato da ${da(l.creato, adesso)}`;
}

// ─── Campagne ───────────────────────────────────────────────────────────────
export interface CampagnaClienti extends CampagnaAgenzia {
  company_id: string; azienda: string; canale: string; notorieta: boolean; lead_prec: number; spesa_prec: number | null; ultima_spesa: string | null;
  /** Totali di tutte le righe, anche oltre le 1.000 mostrate (proposta 20300119110000). Assenti prima. */
  righe_totali?: number | string | null; lead_totali?: number | string | null; vendite_totali?: number | string | null; valore_totale?: number | string | null; spesa_totale?: number | string | null;
}

/**
 * Quante righe ci sono davvero quando il server ne manda meno (attività e report oltre 500,
 * campagne oltre 1.000): null se l'elenco è intero o il database non dice il totale.
 */
export function righeOltre(righe: readonly { totale?: number | string | null; righe_totali?: number | string | null }[] | undefined): number | null {
  const n = Number(righe?.[0]?.totale ?? righe?.[0]?.righe_totali);
  return righe && Number.isFinite(n) && n > righe.length ? n : null;
}
export interface Segnale { testo: string; grave: boolean }
export const costoLead = (spesa: number | null, lead: number) => (spesa && spesa > 0 && lead > 0 ? spesa / lead : null);

/** Costo per lead di ogni cliente, senza la notorietà: quella non è fatta per portare richieste. */
export function mediaPerCliente(campagne: CampagnaClienti[]): Map<string, number> {
  const somme = new Map<string, { spesa: number; lead: number }>();
  for (const c of campagne) {
    if (!c.spesa || c.notorieta) continue;
    const s = somme.get(c.company_id) ?? { spesa: 0, lead: 0 };
    somme.set(c.company_id, { spesa: s.spesa + c.spesa, lead: s.lead + c.lead });
  }
  return new Map([...somme].flatMap(([k, s]) => (s.lead > 0 ? [[k, s.spesa / s.lead] as const] : [])));
}

/** Cosa non va in una campagna. Sotto il doppio di un costo per lead normale non si giudica: è troppo presto. */
export function segnaliCampagna(c: CampagnaClienti, obiettivo: number | null, media: number | null): Segnale[] {
  if (c.notorieta || !c.spesa || c.spesa <= 0) return [];
  const riferimento = obiettivo ?? media;
  if (c.lead === 0) return c.spesa >= Math.max(30, 2 * (riferimento ?? 25)) ? [{ testo: `${formatCurrency(c.spesa)} spesi, nessun lead`, grave: true }] : [];
  const out: Segnale[] = [];
  const cpl = c.spesa / c.lead;
  if (obiettivo && cpl > obiettivo * 1.2 && c.spesa >= 2 * obiettivo) out.push({ testo: `Costo per lead ${formatCurrency(cpl)}, l’obiettivo è ${formatCurrency(obiettivo)}`, grave: cpl > obiettivo * 1.5 });
  else if (!obiettivo && media && cpl > media * 1.8 && c.spesa >= 2 * media) out.push({ testo: `Costo per lead ${formatCurrency(cpl)}, la media del cliente è ${formatCurrency(media)}`, grave: false });
  const prima = costoLead(c.spesa_prec, c.lead_prec);
  if (prima && c.lead >= 3 && c.lead_prec >= 3 && cpl > prima * 1.5) out.push({ testo: `Costo per lead salito da ${formatCurrency(prima)} a ${formatCurrency(cpl)}`, grave: false });
  return out;
}

// ─── Obiettivi ──────────────────────────────────────────────────────────────
export interface Obiettivi { lead: number | null; costo_lead: number | null; budget: number | null; vendite: number | null }
export interface SchedaCliente extends Obiettivi { company_id: string; azienda: string; obiettivo_mese: string | null; referente_id: string | null; referente: string | null; note: string | null }

export interface Misura {
  chiave: "lead" | "budget" | "costo_lead" | "vendite"; titolo: string; fatto: number | null; obiettivo: number; euro: boolean;
  /** Dove si arriva a fine mese col passo di oggi; null a mese chiuso o per il costo, che non si accumula. */
  previsione: number | null; quota: number | null; esito: "bene" | "attenzione" | "fuori" | "presto"; testo: string;
}

/** «1.250,50» e «1250.5» sono lo stesso numero. Vuoto = nessun obiettivo; NaN = scritto male. */
export function leggiNumero(testo: string): number | null {
  const t = testo.replace(/[€\s]/g, "");
  if (!t) return null;
  const pulito = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d+(\.\d+)?$/.test(pulito) ? Number(pulito) : NaN;
}

/** Quanti giorni del mese sono passati, compreso oggi; null se l'intervallo non è un mese solo. */
export function passoMese(dal: string, al: string): { fatti: number; totali: number; chiuso: boolean } | null {
  if (dal.slice(0, 7) !== al.slice(0, 7) || dal.slice(8, 10) !== "01") return null;
  const [a, m] = dal.split("-").map(Number);
  const totali = new Date(a, m, 0).getDate(), fatti = Number(al.slice(8, 10));
  return { fatti, totali, chiuso: fatti >= totali };
}

type Numeri = Pick<ClienteAgenzia, "lead" | "appuntamenti" | "vendite" | "valore_vendite" | "spesa_meta" | "spesa_google" | "spesa_altro">;
/** Le misure che hanno un obiettivo. Nei primi 5 giorni del mese la previsione non dice niente: si aspetta. */
export function avanzamento(c: Numeri, o: Obiettivi, dal: string, al: string): Misura[] {
  const passo = passoMese(dal, al);
  if (!passo) return [];
  const { spesa, cpl } = indici(c);
  const presto = !passo.chiuso && passo.fatti < 5;
  const proietta = (n: number) => (passo.chiuso ? n : (n / passo.fatti) * passo.totali);
  const out: Misura[] = [];
  if (o.budget) {
    const previsione = proietta(spesa), base: Omit<Misura, "esito" | "testo"> = { chiave: "budget", titolo: "Spesa del mese", fatto: spesa > 0 ? spesa : null, obiettivo: o.budget, euro: true, previsione: passo.chiuso || spesa === 0 ? null : previsione, quota: spesa / o.budget };
    if (spesa > o.budget) out.push({ ...base, esito: "fuori", testo: `Budget superato di ${formatCurrency(spesa - o.budget)}` });
    else if (presto) out.push({ ...base, esito: "presto", testo: "Troppo presto per dire dove si arriva" });
    else if (spesa === 0) out.push({ ...base, esito: "attenzione", testo: "Nessuna spesa registrata" });
    else if (previsione > o.budget * 1.1) out.push({ ...base, esito: "attenzione", testo: `A questo passo si sfora di ${formatCurrency(previsione - o.budget)}` });
    else if (previsione < o.budget * 0.8) out.push({ ...base, esito: "attenzione", testo: passo.chiuso ? `Non spesi ${formatCurrency(o.budget - spesa)}` : `A questo passo restano non spesi ${formatCurrency(o.budget - previsione)}` });
    else out.push({ ...base, esito: "bene", testo: passo.chiuso ? "Nel budget" : "In linea col budget" });
  }
  const conteggio = (chiave: "lead" | "vendite", titolo: string, fatto: number, obiettivo: number) => {
    const previsione = proietta(fatto), base: Omit<Misura, "esito" | "testo"> = { chiave, titolo, fatto, obiettivo, euro: false, previsione: passo.chiuso ? null : Math.round(previsione), quota: fatto / obiettivo };
    if (fatto >= obiettivo) out.push({ ...base, esito: "bene", testo: "Obiettivo raggiunto" });
    else if (passo.chiuso) out.push({ ...base, esito: fatto < obiettivo * 0.8 ? "fuori" : "attenzione", testo: `Ne sono mancati ${obiettivo - fatto}` });
    else if (presto) out.push({ ...base, esito: "presto", testo: "Troppo presto per dire dove si arriva" });
    else if (previsione < obiettivo * 0.8) out.push({ ...base, esito: "attenzione", testo: `A questo passo se ne fanno ${Math.round(previsione)}` });
    else out.push({ ...base, esito: "bene", testo: "In linea" });
  };
  if (o.lead) conteggio("lead", "Lead", c.lead, o.lead);
  if (o.costo_lead) {
    const base: Omit<Misura, "esito" | "testo"> = { chiave: "costo_lead", titolo: "Costo per lead", fatto: cpl, obiettivo: o.costo_lead, euro: true, previsione: null, quota: cpl === null ? null : cpl / o.costo_lead };
    if (cpl === null) out.push(spesa > o.costo_lead ? { ...base, esito: "fuori", testo: `${formatCurrency(spesa)} spesi, nessun lead` } : { ...base, esito: "presto", testo: spesa > 0 ? "Ancora nessun lead" : "Nessuna spesa registrata" });
    else if (cpl > o.costo_lead) out.push({ ...base, esito: cpl > o.costo_lead * 1.25 ? "fuori" : "attenzione", testo: `Sopra di ${formatCurrency(cpl - o.costo_lead)}` });
    else out.push({ ...base, esito: "bene", testo: "Sotto il tetto" });
  }
  if (o.vendite) conteggio("vendite", "Vendite", c.vendite, o.vendite);
  return out;
}

// ─── Report ─────────────────────────────────────────────────────────────────
export interface Imbuto { lead: number; contattati: number; appuntamenti: number; preventivi: number; vendite: number; persi: number }
export interface DatiReport { cliente: ClienteAgenzia; prima: ClienteAgenzia; imbuto: Imbuto; imbuto_prima: Imbuto; campagne: CampagnaAgenzia[]; obiettivi: Obiettivi | null; /** I report salvati prima di questa sezione non ce l’hanno. */ commerciale?: DatiCommerciale }
export interface ReportSalvato { id: string; company_id: string; azienda: string; dal: string; al: string; commento: string; salvato_il: string; salvato_da: string | null; lead: number; vendite: number; valore: number; periodo?: string; totale?: number }
export interface Marchio { nome: string; contatti: string | null; logo: string | null; salvato: boolean }

export function passiImbuto(adesso: Imbuto, prima: Imbuto) {
  return ([["lead", "Lead arrivati"], ["contattati", "Contattati"], ["appuntamenti", "Con appuntamento o sopralluogo"], ["preventivi", "Con preventivo"], ["vendite", "Diventati clienti"]] as const)
    .map(([chiave, titolo]) => ({ chiave, titolo, n: adesso[chiave], prima: prima[chiave], quota: adesso.lead > 0 ? adesso[chiave] / adesso.lead : 0, quotaPrima: prima.lead > 0 ? prima[chiave] / prima.lead : null }));
}

export interface Confronto { titolo: string; adesso: number | null; prima: number | null; euro: boolean; delta: number | null; /** null: né meglio né peggio, come la spesa. */ meglio: boolean | null }
export function confronti(d: DatiReport): Confronto[] {
  const a = indici(d.cliente), p = indici(d.prima);
  const riga = (titolo: string, adesso: number | null, prima: number | null, euro = false, verso: 1 | -1 | 0 = 1): Confronto => {
    const delta = adesso === null || prima === null ? null : variazione(adesso, prima);
    return { titolo, adesso, prima, euro, delta, meglio: !delta || verso === 0 ? null : delta * verso > 0 };
  };
  const spesa = (n: number) => (n > 0 ? n : null);
  return [riga("Lead", d.cliente.lead, d.prima.lead), riga("Appuntamenti", d.cliente.appuntamenti, d.prima.appuntamenti), riga("Vendite chiuse", d.cliente.vendite, d.prima.vendite),
    riga("Valore venduto", d.cliente.valore_vendite, d.prima.valore_vendite, true), riga("Spesa pubblicitaria", spesa(a.spesa), spesa(p.spesa), true, 0),
    riga("Costo per lead", a.cpl, p.cpl, true, -1), riga("Costo per vendita", a.costoVendita, p.costoVendita, true, -1)];
}

export function nomePeriodo(dal: string, al: string): string {
  const passo = passoMese(dal, al);
  if (passo?.chiuso) return new Date(`${dal}T12:00:00`).toLocaleDateString("it-IT", { month: "long", year: "numeric" });
  return `${dataBreve(dal)} – ${dataBreve(al)}`;
}

// ─── Attività ───────────────────────────────────────────────────────────────
export interface AttivitaAgenzia {
  id: string; company_id: string; azienda: string; titolo: string; note: string | null; scadenza: string | null; ripete: "mai" | "settimana" | "mese";
  assegnata_a: string | null; persona: string | null; creata_il: string; fatta_il: string | null;
  /** Dalla proposta 20300119110000: chi l'ha chiusa davvero, la segnalazione da cui è nata, quante sono in tutto. */
  fatta_da?: string | null; chi_ha_fatto?: string | null; segnalazione?: string | null; totale?: number;
}

/** La mia agenzia (agenzia_io): l'identità vera, mai dedotta dall'azienda di casa. */
export interface IoAgenzia {
  agenzia: { id: string; nome: string } | null;
  ruolo?: "titolare" | "membro";
  membri?: { id: string; nome: string; email: string | null; ruolo: "titolare" | "membro"; io: boolean }[];
  /** Senza agenzia: gli inviti da accettare. Al titolare: le email invitate che non hanno ancora risposto. */
  inviti?: { id: string; nome: string; ruolo: "titolare" | "membro" }[];
  in_attesa?: { email: string; scaduto: boolean }[] | null;
  clienti?: { company_id: string; nome: string; delegato: boolean; posso_delegare: boolean }[];
}
export interface PersonaAgenzia { id: string; nome: string; io: boolean; aziende: string[] }
export const RIPETIZIONI = [{ value: "mai", label: "Una volta sola" }, { value: "settimana", label: "Ogni settimana" }, { value: "mese", label: "Ogni mese" }] as const;

export function gruppiAttivita(attivita: AttivitaAgenzia[], oggi = new Date()) {
  const o = giornoIso(oggi), fra7 = giornoIso(new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() + 7));
  const prova: [string, (s: string | null) => boolean][] = [
    ["In ritardo", (s) => s !== null && s < o], ["Oggi", (s) => s === o], ["Prossimi 7 giorni", (s) => s !== null && s > o && s <= fra7],
    ["Più avanti", (s) => s !== null && s > fra7], ["Senza scadenza", (s) => s === null]];
  return prova.map(([titolo, ok]) => ({ titolo, righe: attivita.filter((a) => ok(a.scadenza)) })).filter((g) => g.righe.length > 0);
}
/** Indirizzo che apre il modulo già compilato. */
/** `resta`: il cliente scelto in alto, se c'è, così non si perde passando alle attività. */
/** `extra`: appunti e scadenza già scritti, per chi arriva da una segnalazione. */
export const linkAttivita = (companyId: string, titolo: string, resta = "", extra: { note?: string; entro?: string; segnalazione?: string } = {}) => `/agenzia/attivita?${new URLSearchParams({
  nuova: "1", per: companyId, titolo: titolo.slice(0, 200), ...(resta ? { cliente: resta } : {}),
  ...(extra.note ? { note: extra.note.slice(0, 4000) } : {}), ...(extra.entro && /^\d{4}-\d{2}-\d{2}$/.test(extra.entro) ? { entro: extra.entro } : {}),
  ...(extra.segnalazione && SEGNALAZIONE.test(extra.segnalazione) ? { seg: extra.segnalazione } : {}) })}`;
/** Il tipo di problema di una segnalazione («senza-risposta»): lo stesso CHECK della colonna sul database. */
export const SEGNALAZIONE = /^[a-z][a-z-]{1,40}$/;

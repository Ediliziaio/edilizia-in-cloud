/**
 * Dizionario dei KPI dell'area agenzia. Modulo puro.
 *
 * Regole che valgono per tutti:
 * - ogni rapporto porta con sé la sua base («12 su 40 · 30%»);
 * - denominatore zero → «n.d.» con il motivo; numeratore zero su base positiva → zero vero;
 * - su più campagne o aziende si dividono le SOMME, mai la media dei tassi;
 * - un costo unitario esiste solo se c'è una spesa registrata: spesa zero non vuol dire lead gratis.
 */

export type MotivoNd = "base_zero" | "senza_spesa" | "dato_mancante" | "riservato";

export interface Rapporto {
  /** null = non disponibile: guardare `motivo`. */
  valore: number | null;
  numeratore: number | null;
  denominatore: number | null;
  motivo?: MotivoNd;
}

export const TESTO_ND: Record<MotivoNd, string> = {
  base_zero: "n.d. · base zero",
  senza_spesa: "n.d. · nessuna spesa registrata",
  dato_mancante: "n.d. · dato mancante",
  riservato: "n.d. · dato non condiviso",
};

/** num / den. `null` in ingresso = dato che non si conosce (diverso da zero). */
export function rapporto(numeratore: number | null, denominatore: number | null): Rapporto {
  if (numeratore === null || denominatore === null) return { valore: null, numeratore, denominatore, motivo: "dato_mancante" };
  if (denominatore <= 0) return { valore: null, numeratore, denominatore, motivo: "base_zero" };
  return { valore: numeratore / denominatore, numeratore, denominatore };
}

/** Spesa / risultati. Senza spesa il costo non c'è; senza risultati nemmeno (non è infinito). */
export function costoPer(spesa: number | null, risultati: number | null): Rapporto {
  if (spesa === null || risultati === null) return { valore: null, numeratore: spesa, denominatore: risultati, motivo: "dato_mancante" };
  if (spesa <= 0) return { valore: null, numeratore: spesa, denominatore: risultati, motivo: "senza_spesa" };
  return rapporto(spesa, risultati);
}

/** Valore ordinato / spesa (ROAS su ordinato). */
export function ritorno(valore: number | null, spesa: number | null): Rapporto {
  if (spesa !== null && spesa <= 0) return { valore: null, numeratore: valore, denominatore: spesa, motivo: "senza_spesa" };
  return rapporto(valore, spesa);
}

const intero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 0 });
const decimale = (n: number, cifre = 1) => n.toLocaleString("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: cifre });

/** «12 su 40 · 30%». */
export function testoPercentuale(r: Rapporto, cifre = 0): string {
  if (r.valore === null) return r.motivo ? TESTO_ND[r.motivo] : "n.d.";
  return `${intero(r.numeratore ?? 0)} su ${intero(r.denominatore ?? 0)} · ${decimale(r.valore * 100, cifre)}%`;
}

/** Solo la percentuale, per le celle strette: la base va nel title. */
export function percentuale(r: Rapporto, cifre = 0): string {
  return r.valore === null ? "n.d." : `${decimale(r.valore * 100, cifre)}%`;
}

export function euroKpi(r: Rapporto): string {
  if (r.valore === null) return r.motivo ? TESTO_ND[r.motivo] : "n.d.";
  // it-IT non separa le migliaia sotto 10.000 («1000 €»): il punto si mette a mano.
  const cifre = r.valore >= 100 ? 0 : 2;
  const [intera, decimali] = r.valore.toFixed(cifre).split(".");
  return `${intera.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${decimali ? `,${decimali}` : ""} €`;
}

export function volte(r: Rapporto): string {
  if (r.valore === null) return r.motivo ? TESTO_ND[r.motivo] : "n.d.";
  return `${decimale(r.valore, 1)}×`;
}

/** Variazione relativa fra due costi o tassi, con segno: -0,6 = 60% in meno. */
export function scarto(nuovo: Rapporto, riferimento: Rapporto): number | null {
  if (nuovo.valore === null || riferimento.valore === null || riferimento.valore === 0) return null;
  return nuovo.valore / riferimento.valore - 1;
}

// ─── Il percorso dal lead all'ordine ──────────────────────────────────────
/** Una riga di percorso: campagna, canale o azienda. `null` = dato che la fonte non dà o non è condiviso. */
export interface Percorso {
  spesa: number | null;
  lead: number | null;
  validi?: number | null;
  contattati?: number | null;
  qualificati?: number | null;
  fissati?: number | null;
  svolti?: number | null;
  preventivi?: number | null;
  ordini: number | null;
  valore: number | null;
  /** Il valore manca perché chi legge non ha il diritto «Venduto e importi», non perché non c'è. */
  valoreRiservato?: boolean;
}

const CAMPI = ["spesa", "lead", "validi", "contattati", "qualificati", "fissati", "svolti", "preventivi", "ordini", "valore"] as const;

/**
 * Somma più righe. Un campo resta noto solo se è noto in TUTTE le righe: altrimenti il totale
 * mescolerebbe chi lo dà e chi no. La copertura dice quante righe lo davano.
 */
export function sommaPercorsi(righe: Percorso[]): { totale: Percorso; copertura: Record<(typeof CAMPI)[number], number> } {
  const totale = {} as Record<(typeof CAMPI)[number], number | null>;
  const copertura = {} as Record<(typeof CAMPI)[number], number>;
  for (const k of CAMPI) {
    const noti = righe.filter((r) => r[k] !== null && r[k] !== undefined);
    copertura[k] = noti.length;
    totale[k] = righe.length > 0 && noti.length === righe.length ? noti.reduce((t, r) => t + (r[k] as number), 0) : null;
  }
  return { totale: totale as Percorso, copertura };
}

export interface IndiciPercorso {
  cpl: Rapporto;
  costoSvolto: Rapporto;
  costoOrdine: Rapporto;
  conversione: Rapporto;
  ritorno: Rapporto;
  contattabilita: Rapporto;
  qualifica: Rapporto;
  fissaggio: Rapporto;
  presenza: Rapporto;
  preventivoDopoSvolto: Rapporto;
  chiusuraPreventivi: Rapporto;
  ticketMedio: Rapporto;
}

const n = (v: number | null | undefined) => (v === undefined ? null : v);

export function indiciPercorso(p: Percorso): IndiciPercorso {
  return {
    cpl: costoPer(p.spesa, p.lead),
    costoSvolto: costoPer(p.spesa, n(p.svolti)),
    costoOrdine: costoPer(p.spesa, p.ordini),
    conversione: rapporto(p.ordini, p.lead),
    ritorno: p.valoreRiservato ? { valore: null, numeratore: null, denominatore: p.spesa, motivo: "riservato" } : ritorno(p.valore, p.spesa),
    contattabilita: rapporto(n(p.contattati), n(p.validi)),
    qualifica: rapporto(n(p.qualificati), n(p.contattati)),
    fissaggio: rapporto(n(p.fissati), n(p.qualificati)),
    presenza: rapporto(n(p.svolti), n(p.fissati)),
    preventivoDopoSvolto: rapporto(n(p.preventivi), n(p.svolti)),
    chiusuraPreventivi: rapporto(p.ordini, n(p.preventivi)),
    ticketMedio: p.valoreRiservato ? { valore: null, numeratore: null, denominatore: p.ordini, motivo: "riservato" } : rapporto(p.valore, p.ordini),
  };
}

// ─── Dizionario: cosa vuol dire ogni numero ───────────────────────────────
export interface VoceKpi { nome: string; formula: string; origine: string; periodo: string; esclusioni: string }

export const DIZIONARIO_KPI: Record<string, VoceKpi> = {
  lead: { nome: "Lead", formula: "Contatti unici arrivati nel periodo (una persona = un lead, anche con più richieste)", origine: "CRM del cliente (marketing_contacts)", periodo: "Data di arrivo del contatto, fuso Europe/Rome", esclusioni: "Contatti cestinati e importati a mano senza data di arrivo" },
  spesa: { nome: "Spesa pubblicitaria", formula: "Somma della spesa giornaliera, contata una volta sola per campagna e giorno (il livello più fine disponibile)", origine: "Meta e Google sincronizzati (mkt_spesa_inserzione) + costi registrati a mano", periodo: "Giorno della spesa", esclusioni: "Account non scelti dal cliente" },
  cpl: { nome: "Costo per lead (CRM)", formula: "Spesa / lead unici del CRM. Diverso dal costo per risultato dichiarato da Meta o Google", origine: "Spesa e CRM", periodo: "Stesso periodo per spesa e lead", esclusioni: "Clienti senza spesa registrata: n.d., non zero" },
  appuntamenti: { nome: "Appuntamenti", formula: "Appuntamenti commerciali nel periodo, esclusi annullati e blocchi di calendario", origine: "Calendario del cliente (appointments)", periodo: "Data dell'appuntamento", esclusioni: "Slot bloccati, interventi di posa" },
  vendite: { nome: "Vendite", formula: "Opportunità vinte nel periodo; il valore è quello dell'opportunità vinta", origine: "Opportunità del CRM (marketing_opportunities)", periodo: "Data in cui è stata vinta", esclusioni: "Opportunità cestinate. Non sono ordini confermati né fatturato" },
  costoVendita: { nome: "Costo pubblicitario per vendita", formula: "Spesa / vendite attribuite. Non è il costo di acquisizione completo", origine: "Spesa e CRM", periodo: "Stesso periodo", esclusioni: "n.d. se non c'è spesa o non ci sono vendite" },
  ritorno: { nome: "Ritorno sulla spesa (ROAS su venduto)", formula: "Valore venduto / spesa, solo sui clienti che hanno spesa e importi visibili", origine: "Spesa e CRM", periodo: "Stesso periodo", esclusioni: "Clienti senza spesa o che non condividono gli importi, esclusi da numeratore E denominatore. Non è utile né incassato" },
  chiusura: { nome: "Tasso di chiusura", formula: "Vinte / (vinte + perse) nel periodo. Le aperte non contano, e si dice quante sono", origine: "Opportunità del CRM", periodo: "Data di chiusura", esclusioni: "Scartate" },
  conversione: { nome: "Conversione lead → cliente", formula: "Lead unici con almeno una vendita / lead unici acquisiti nel periodo (coorte)", origine: "CRM", periodo: "Data di arrivo del lead; la vendita può arrivare dopo", esclusioni: "Coorti non ancora mature: il numero può solo salire" },
  venduto: { nome: "Venduto", formula: "Somma del valore delle opportunità vinte nel periodo", origine: "Opportunità del CRM (marketing_opportunities)", periodo: "Data in cui è stata vinta", esclusioni: "Opportunità cestinate. Non è fatturato né incassato" },
  senzaRisposta: { nome: "Lead senza risposta", formula: "Lead senza un tentativo registrato da 48 ore, o che hanno scritto e aspettano da 24", origine: "Attività e opportunità del CRM", periodo: "Lead arrivati negli ultimi 30 giorni, stato di adesso, qualunque sia il periodo scelto", esclusioni: "Messaggi e note automatici non contano come risposta" },
  primoContatto: { nome: "Tempo al primo contatto", formula: "Mediana delle ore dall'arrivo del lead alla prima azione di una persona (chiamata, messaggio, cambio fase): metà dei lead è stata contattata prima", origine: "Attività del CRM", periodo: "Lead arrivati nel periodo", esclusioni: "Messaggi automatici. I lead senza ancora un tentativo si contano a parte" },
};

// ─── Percorso di un cliente (RPC agenzia_percorso) ────────────────────────
export type ModoPercorso = "coorte" | "periodo";
export const FINESTRE = [30, 60, 90, 180] as const;

export interface RigaPercorso {
  chiave: string | null; campagna: string; canale: string | null; spesa: number | null;
  lead: number; contattati: number; fissati: number; svolti: number; senza_esito: number;
  /** Nullo per chi non ha il diritto «Venduto e importi» sul cliente (orders.total_amount è protetto). */
  preventivi: number; ordini: number; clienti: number; valore_ordini: number | null; vinte: number; valore_vinte: number;
  /** Qualità dei lead (proposta 20300119111000): persi, non in target, appuntamenti a cui non si sono presentati. Assenti prima. */
  persi?: number; non_qualificati?: number; assenze?: number;
}

/** I tre numeri della qualità dei lead esistono solo se il database li dà. */
export const conQualita = (righe: readonly RigaPercorso[]) => righe.some((r) => r.persi !== undefined);
export interface DatiPercorso {
  modo: ModoPercorso; finestra: number; osservato_il: string; lead: number; maturi: number | null; ordini_scollegati: number; righe: RigaPercorso[];
  /** false: gli importi degli ordini non sono condivisi con chi legge. Assente sui database di prima. */
  importi_ordini?: boolean;
}

/** Somma che resta nulla se uno dei due non si conosce: un totale non mescola chi dà il dato e chi no. */
export const sommaNota = (a: number | null, b: number | null) => (a === null || b === null ? null : Number(a) + Number(b));

/**
 * Una riga del database come percorso. Spesa assente = nessuna spesa (0): i costi unitari
 * diventano «n.d. · nessuna spesa registrata», non zero. Validi e qualificati non sono
 * registrati in modo uniforme e restano non noti.
 */
export function percorsoDaRiga(r: RigaPercorso): Percorso & { clienti: number } {
  return { spesa: Number(r.spesa ?? 0), lead: r.lead, validi: null, contattati: r.contattati, qualificati: null, fissati: r.fissati, svolti: r.svolti,
    preventivi: r.preventivi, ordini: r.ordini, valore: r.valore_ordini === null ? null : Number(r.valore_ordini), valoreRiservato: r.valore_ordini === null, clienti: r.clienti };
}

/** Conversione lead → cliente sulle persone (lead con almeno un ordine), non sugli ordini. */
export const conversioneClienti = (p: { clienti: number; lead: number | null }) => rapporto(p.clienti, p.lead);

/** I passi in fila, ognuno sul precedente, per vedere dove si perde. */
export function passi(p: Percorso): { nome: string; n: number | null; sulPrima: Rapporto | null }[] {
  const fila: [string, number | null | undefined][] = [["Lead", p.lead], ["Contattati", p.contattati], ["Appuntamento fissato", p.fissati], ["Appuntamento svolto", p.svolti], ["Preventivo", p.preventivi]];
  return fila.map(([nome, n], i) => ({ nome, n: n ?? null, sulPrima: i === 0 ? null : rapporto(n ?? null, fila[i - 1][1] ?? null) }));
}

/**
 * Le righe del percorso raggruppate per canale: somme, mai medie delle percentuali delle campagne.
 * Il canale mancante resta un gruppo a sé («origine non nota»), non viene spalmato sugli altri.
 */
export function perCanale(righe: readonly RigaPercorso[]): RigaPercorso[] {
  const gruppi = new Map<string, RigaPercorso>();
  for (const r of righe) {
    const k = r.canale ?? "";
    const g = gruppi.get(k);
    if (!g) { gruppi.set(k, { ...r, chiave: k || null, campagna: k, spesa: r.spesa === null ? null : Number(r.spesa) }); continue; }
    g.spesa = g.spesa === null && r.spesa === null ? null : Number(g.spesa ?? 0) + Number(r.spesa ?? 0);
    for (const c of ["lead", "contattati", "fissati", "svolti", "senza_esito", "preventivi", "ordini", "clienti", "vinte"] as const) g[c] += r[c];
    for (const c of ["persi", "non_qualificati", "assenze"] as const) if (r[c] !== undefined) g[c] = (g[c] ?? 0) + Number(r[c]);
    g.valore_ordini = sommaNota(g.valore_ordini, r.valore_ordini);
    g.valore_vinte = Number(g.valore_vinte) + Number(r.valore_vinte);
  }
  return [...gruppi.values()].sort((a, b) => b.lead - a.lead || Number(b.spesa ?? 0) - Number(a.spesa ?? 0));
}

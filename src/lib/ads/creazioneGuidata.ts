/**
 * Le domande della creazione guidata (25/12/2026): cosa si chiede, cosa si propone e quando una risposta basta.
 * Le risposte restano sul dispositivo finché non si salva: chi chiude la pagina le ritrova.
 */
import { isValidHttpsUrl } from "./httpsUrl";

export interface RisposteGuidate {
  lavoro: string;
  offerta: string;
  zona: string;
  raggioKm: number;
  budget: number;
  /** Quanto si è disposti a pagare un contatto, in euro: da qui in poi si giudica il costo. */
  costoContatto: number;
  testi: string[];
  foto: { id: string; url: string }[];
  pagina: string;
  /** La pagina col modulo dove arriva chi tocca l'annuncio. */
  arrivo: string;
  privacy: string;
}

export const DOMANDE = ["lavoro", "offerta", "zona", "budget", "costo", "annuncio", "destinazione", "riepilogo"] as const;
export type Domanda = (typeof DOMANDE)[number];

export const LAVORI = ["Infissi e serramenti", "Ristrutturazione casa", "Rifacimento bagno", "Tetto e coperture", "Fotovoltaico", "Cappotto termico", "Impianti", "Pavimenti e rivestimenti"] as const;
export const OFFERTE = [
  "Sopralluogo gratuito e preventivo scritto, senza impegno",
  "Preventivo chiaro in 48 ore, con tempi e materiali scritti",
  "Consulenza gratuita con un tecnico per capire costi e detrazioni",
] as const;
export const RAGGI = [10, 25, 40, 60] as const;
export const BUDGET = [15, 25, 40] as const;
export const COSTI_CONTATTO = [15, 25, 40, 60] as const;
/** Quanti annunci escono: uno per pubblico, e i pubblici sono due. Un terzo testo non verrebbe mai pubblicato. */
export const ANNUNCI = 2;
/** Sotto, Facebook impara troppo lentamente e la pubblicazione viene fermata. */
export const BUDGET_MINIMO = 10;
export const BUDGET_MASSIMO = 500;

/** Il gruppo di lavoro usato dai testi e dagli interessi già pronti. */
const GRUPPI: Record<string, { gruppo: string; interessi: string }> = {
  "Infissi e serramenti": { gruppo: "serramenti", interessi: "ristrutturazione casa, infissi, arredamento, detrazioni fiscali" },
  "Rifacimento bagno": { gruppo: "bagno", interessi: "ristrutturazione casa, bagno, arredamento" },
  "Tetto e coperture": { gruppo: "tetto", interessi: "ristrutturazione casa, tetto, detrazioni fiscali" },
  "Fotovoltaico": { gruppo: "fotovoltaico", interessi: "energia solare, risparmio energetico, casa" },
};
export const gruppoLavoro = (lavoro: string) => GRUPPI[lavoro] ?? { gruppo: "ristrutturazione", interessi: "ristrutturazione casa, arredamento, detrazioni fiscali" };

export const RISPOSTE_VUOTE: RisposteGuidate = { lavoro: "", offerta: "", zona: "", raggioKm: 25, budget: 15, costoContatto: 25, testi: [], foto: [], pagina: "", arrivo: "", privacy: "" };

/** Due testi di partenza, scritti senza AI: si correggono prima di andare avanti. */
export function testiProposti({ lavoro, offerta, zona }: Pick<RisposteGuidate, "lavoro" | "offerta" | "zona">): string[] {
  const l = lavoro.trim(), o = offerta.trim().replace(/\.$/, ""), z = zona.trim();
  return [
    `${l} a ${z} e dintorni. ${o}. Lascia i tuoi dati e ti richiamiamo noi.`,
    `Stai pensando a un lavoro in casa? ${l}: ti diciamo prima quanto costa e quanto ci vuole. ${o}.`,
  ];
}

/** Cosa manca alla risposta, in parole. `null` = si può andare avanti. */
export function cosaManca(domanda: Domanda, r: RisposteGuidate, pagine: number): string | null {
  switch (domanda) {
    case "lavoro": return r.lavoro.trim().length >= 3 ? null : "Scegli un lavoro o scrivilo tu.";
    case "offerta": return r.offerta.trim().length >= 40 ? null : "Scrivi almeno una frase intera: cosa riceve chi ti contatta.";
    case "zona": return r.zona.trim().length >= 2 ? null : "Scrivi la città da cui parti.";
    case "budget": return r.budget >= BUDGET_MINIMO && r.budget <= BUDGET_MASSIMO ? null : "Scegli una cifra fra 10 e 500 euro al giorno.";
    case "costo": return r.costoContatto >= 1 && r.costoContatto <= 500 ? null : "Scegli una cifra fra 1 e 500 euro.";
    case "annuncio": return r.testi.length >= ANNUNCI && r.testi.every((x) => x.trim().length >= 35) ? null : "Servono due testi di almeno una frase.";
    case "destinazione":
      if (!isValidHttpsUrl(r.arrivo)) return "Serve la pagina dove arriva chi tocca l'annuncio: comincia con https://";
      if (!isValidHttpsUrl(r.privacy)) return "Serve il link alla tua informativa privacy: comincia con https://";
      return pagine > 1 && !r.pagina ? "Scegli la pagina Facebook." : null;
    default: return null;
  }
}

/** Il budget scritto dall'utente diviso fra i due pubblici, senza superarlo: la somma è sempre quella scelta. */
export function dividiBudget(budget: number): [number, number] {
  const secondo = Math.max(5, budget - Math.round(budget * 0.6));
  return [budget - secondo, secondo];
}

/**
 * Il link dell'annuncio col nome della campagna in coda: il modulo del sito lo registra sul contatto, e così si sa da quale
 * campagna arriva. Quello che c'era già nel link resta.
 */
export function linkConCampagna(link: string, nomeCampagna: string): string {
  const u = new URL(link.trim());
  for (const [k, v] of [["utm_source", "facebook"], ["utm_medium", "paid_social"], ["utm_campaign", nomeCampagna]]) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
  return u.toString();
}

export const nomeCampagna = (r: Pick<RisposteGuidate, "lavoro" | "zona">) => `${r.lavoro.trim()} - ${r.zona.trim()}`;

const chiave = (azienda: string) => `pubblicita-guidata-v1-${azienda}`;
export function leggiRisposte(azienda: string | undefined): { risposte: RisposteGuidate; passo: number } | null {
  if (!azienda) return null;
  try {
    const v = JSON.parse(localStorage.getItem(chiave(azienda)) ?? "null");
    if (!v?.risposte) return null;
    return { risposte: { ...RISPOSTE_VUOTE, ...v.risposte }, passo: Math.min(Math.max(0, Number(v.passo) || 0), DOMANDE.length - 1) };
  } catch { return null; }
}
export function salvaRisposte(azienda: string | undefined, risposte: RisposteGuidate, passo: number) {
  if (!azienda) return;
  try { localStorage.setItem(chiave(azienda), JSON.stringify({ risposte, passo })); } catch { /* memoria piena o spenta */ }
}
export function dimenticaRisposte(azienda: string | undefined) {
  if (!azienda) return;
  try { localStorage.removeItem(chiave(azienda)); } catch { /* memoria spenta */ }
}

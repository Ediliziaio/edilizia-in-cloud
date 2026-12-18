/** Letture dei numeri marketing di un cliente dell'agenzia. Modulo puro. */
import { spesaSenzaLead, type ContestoSegnalazioni } from "./segnalazioni";
export type LivelloAgenzia = "completo" | "limitato" | "senza_permesso";

export interface ClienteAgenzia {
  company_id: string; nome: string; logo_url: string | null; citta: string | null; propria: boolean; livello: LivelloAgenzia;
  lead: number; lead_prec: number; lead_meta: number; lead_google: number; lead_sito: number; lead_altri: number;
  opportunita: number; lavorate: number; ferme: number; ore_primo_contatto: number | null;
  appuntamenti: number; vendite: number; vendite_prec: number; valore_vendite: number; valore_vendite_prec: number;
  trattative_aperte: number; spesa_meta: number; spesa_google: number; spesa_altro: number;
  giorni_senza_lead: number | null; meta_stato: string | null;
  lead_giorni: { giorno: string; lead: number }[];
}

export interface CampagnaAgenzia { chiave: string; campagna: string; lead: number; vendite: number; valore: number; spesa: number | null }

export interface Indici { spesa: number; cpl: number | null; costoAppuntamento: number | null; costoVendita: number | null; ritorno: number | null }

/** I costi unitari esistono solo se c'è una spesa registrata: zero spesa non vuol dire lead gratis. */
export function indici(r: Pick<ClienteAgenzia, "lead" | "appuntamenti" | "vendite" | "valore_vendite" | "spesa_meta" | "spesa_google" | "spesa_altro">): Indici {
  const spesa = r.spesa_meta + r.spesa_google + r.spesa_altro;
  const per = (n: number) => (spesa > 0 && n > 0 ? spesa / n : null);
  return { spesa, cpl: per(r.lead), costoAppuntamento: per(r.appuntamenti), costoVendita: per(r.vendite), ritorno: spesa > 0 ? r.valore_vendite / spesa : null };
}

function ritornoSuChiSpende(clienti: ClienteAgenzia[]): number | null {
  const conSpesa = clienti.map((c) => ({ spesa: indici(c).spesa, valore: c.valore_vendite })).filter((c) => c.spesa > 0);
  const spesa = conSpesa.reduce((t, c) => t + c.spesa, 0);
  return spesa > 0 ? conSpesa.reduce((t, c) => t + c.valore, 0) / spesa : null;
}

export function totali(clienti: ClienteAgenzia[]) {
  const visibili = clienti.filter((c) => c.livello === "completo");
  const somma = (k: "lead" | "lead_prec" | "appuntamenti" | "vendite" | "vendite_prec" | "valore_vendite" | "valore_vendite_prec" | "spesa_meta" | "spesa_google" | "spesa_altro" | "ferme") =>
    visibili.reduce((t, c) => t + c[k], 0);
  return {
    clienti: visibili.length, lead: somma("lead"), lead_prec: somma("lead_prec"), appuntamenti: somma("appuntamenti"), ferme: somma("ferme"),
    vendite: somma("vendite"), vendite_prec: somma("vendite_prec"), valore_vendite: somma("valore_vendite"), valore_vendite_prec: somma("valore_vendite_prec"),
    spesa_meta: somma("spesa_meta"), spesa_google: somma("spesa_google"), spesa_altro: somma("spesa_altro"),
    // Il ritorno complessivo conta solo chi ha speso: il venduto degli altri lo gonfierebbe.
    ritorno: ritornoSuChiSpende(visibili),
  };
}

/** Il costo per lead di tutti insieme conta solo chi ha speso: i lead degli altri lo abbasserebbero per finta. */
export function costoLeadTotale(clienti: ClienteAgenzia[]): number | null {
  const conSpesa = clienti.filter((c) => c.livello === "completo" && indici(c).spesa > 0);
  const lead = conSpesa.reduce((t, c) => t + c.lead, 0);
  return lead > 0 ? conSpesa.reduce((t, c) => t + indici(c).spesa, 0) / lead : null;
}
/** I lead giorno per giorno di tutti i clienti visibili. */
export function leadDiTutti(clienti: ClienteAgenzia[]): { giorno: string; lead: number }[] {
  const giorni = new Map<string, number>();
  for (const c of clienti) if (c.livello === "completo") for (const g of c.lead_giorni) giorni.set(g.giorno, (giorni.get(g.giorno) ?? 0) + g.lead);
  return [...giorni].map(([giorno, lead]) => ({ giorno, lead })).sort((a, b) => a.giorno.localeCompare(b.giorno));
}

/** `pagina` comincia con /agenzia quando si resta nell'area agenzia, con /azienda quando si entra nel cliente. */
export interface AvvisoAgenzia { testo: string; grave: boolean; pagina: string }

/** Cosa guardare prima, con la pagina dell'azienda in cui si sistema. */
export function avvisiCliente(c: ClienteAgenzia, ctx: ContestoSegnalazioni = {}): AvvisoAgenzia[] {
  if (c.livello !== "completo") return [];
  const out: AvvisoAgenzia[] = [];
  if (c.meta_stato && c.meta_stato !== "connected") out.push({ testo: "Collegamento Meta da rifare", grave: true, pagina: "/azienda/marketing/pubblicita" });
  // Stesse soglie di «Da verificare oggi»: non il primo giorno, non per pochi euro.
  if (spesaSenzaLead(c, ctx)) out.push({ testo: "Spesa attiva, nessun lead nel periodo", grave: true, pagina: "/azienda/marketing/pubblicita" });
  if (c.ferme > 0) out.push({ testo: `${c.ferme} lead senza risposta`, grave: c.ferme >= 5, pagina: `/agenzia/lead?cliente=${c.company_id}&stato=senza_risposta` });
  if (c.giorni_senza_lead !== null && c.giorni_senza_lead >= 7) out.push({ testo: `Nessun lead da ${c.giorni_senza_lead} giorni`, grave: false, pagina: "/azienda/marketing" });
  if (c.lead_prec >= 10 && c.lead < c.lead_prec * 0.7) out.push({ testo: `Lead in calo: ${c.lead} contro ${c.lead_prec}`, grave: false, pagina: "/azienda/marketing/reportistica" });
  return out;
}

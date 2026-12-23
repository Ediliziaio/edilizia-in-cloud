/**
 * «Da verificare oggi»: segnalazioni calcolabili e verificabili, con regole scritte qui sotto.
 * Modulo puro, nessuna AI. Ogni segnalazione dice il dato osservato, il confronto, una possibile
 * spiegazione, cosa escludere prima, chi interviene e cosa fare.
 *
 * Regole di prudenza:
 * - un calo si segnala solo su una base di almeno SOGLIE.baseMinima lead: con pochi dati si dice
 *   che i dati sono pochi, non che il cliente rende male;
 * - un collegamento in errore viene prima di ogni giudizio sui numeri: i numeri potrebbero mancare;
 * - nessuna segnalazione dipende solo da un dato assente.
 */
import { giornoIso } from "@/lib/periodoReport";
import { indici, type ClienteAgenzia } from "./riepilogo";

export const SOGLIE = {
  baseMinima: 10,
  calo: 0.3,
  senzaRispostaGrave: 5,
  orePrimoContatto: 24,
  giorniSenzaLead: 7,
  /** «Spesa senza lead»: almeno il doppio di un costo per lead normale, mai sotto questa cifra… */
  spesaSenzaLeadMinima: 30,
  /** …e dopo almeno questi giorni di periodo: il primo del mese 8 € senza lead sono normali. */
  giorniSpesaSenzaLead: 3,
  /** Costo per lead di riferimento se il cliente non ne ha né un obiettivo né uno solito. */
  cplRiferimento: 25,
} as const;

/** Il contesto del cliente per le soglie: il suo costo per lead obiettivo o solito. */
export interface ContestoSegnalazioni { cplObiettivo?: number | null; cplSolito?: number | null; oggi?: Date }

/** Il contesto di ogni cliente dalle schede degli obiettivi: il costo per lead che ci si è dati. */
export function contestoDaSchede(schede: readonly { company_id: string; costo_lead: number | null }[] | undefined) {
  const per = new Map((schede ?? []).map((s) => [s.company_id, s.costo_lead] as const));
  return (c: Pick<ClienteAgenzia, "company_id">): ContestoSegnalazioni => ({ cplObiettivo: per.get(c.company_id) ?? null });
}

/** Quanta spesa senza nessun lead fa scattare l'allarme: come per le campagne (segnaliCampagna). */
export const sogliaSpesaSenzaLead = (ctx: ContestoSegnalazioni = {}) =>
  Math.max(SOGLIE.spesaSenzaLeadMinima, 2 * (ctx.cplObiettivo ?? ctx.cplSolito ?? SOGLIE.cplRiferimento));

/** I giorni del periodo già passati, dalla serie dei lead (che copre tutto il periodo, anche i giorni futuri). */
export function giorniPassati(c: Pick<ClienteAgenzia, "lead_giorni">, oggi = new Date()) {
  const o = giornoIso(oggi);
  return c.lead_giorni.filter((g) => g.giorno <= o).length;
}

/** Spesa attiva senza lead, con le soglie: non il primo giorno, non per pochi euro. */
export function spesaSenzaLead(c: ClienteAgenzia, ctx: ContestoSegnalazioni = {}) {
  const { spesa } = indici(c);
  return spesa > 0 && c.lead === 0 && spesa >= sogliaSpesaSenzaLead(ctx)
    && (c.lead_giorni.length === 0 || giorniPassati(c, ctx.oggi) >= SOGLIE.giorniSpesaSenzaLead);
}

export type Responsabile = "Integrazioni" | "Agenzia" | "Call center" | "Direzione vendite" | "Referente CRM";
export type TipoSegnalazione = "dati" | "operativo" | "rendimento";

export interface Segnalazione {
  id: string;
  company_id: string;
  cliente: string;
  tipo: TipoSegnalazione;
  grave: boolean;
  /** Più alto = prima. Gravità × casi coinvolti, con i problemi di dati davanti. */
  priorita: number;
  titolo: string;
  osservato: string;
  confronto: string | null;
  spiegazione: string;
  escludere: string;
  responsabile: Responsabile;
  azione: string;
  /** /agenzia… resta nell'area agenzia, /azienda… entra nel cliente. */
  pagina: string;
  casi: number | null;
}

export const STATI_META: Record<string, string> = { expired: "scaduto", error: "in errore", disconnected: "scollegato", revoked: "revocato", pending: "da completare" };

const fmt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 0 });
const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export function segnalazioniCliente(c: ClienteAgenzia, ctx: ContestoSegnalazioni = {}): Segnalazione[] {
  if (c.livello !== "completo") return [];
  const out: Segnalazione[] = [];
  const { spesa } = indici(c);
  const base = { company_id: c.company_id, cliente: c.nome };

  if (c.meta_stato && c.meta_stato !== "connected") {
    out.push({ ...base, id: `${c.company_id}:meta`, tipo: "dati", grave: true, priorita: 1000 + spesa / 100,
      titolo: "Collegamento Meta da rifare", osservato: `Collegamento Meta ${STATI_META[c.meta_stato] ?? c.meta_stato}`, confronto: null,
      spiegazione: "Accesso scaduto o revocato: spesa e lead dei moduli possono non arrivare più",
      escludere: "Prima di giudicare lead e spesa del periodo, verificare da quando i dati sono fermi",
      responsabile: "Integrazioni", azione: "Far ricollegare Meta al titolare del cliente", pagina: "/agenzia/collegamenti", casi: null });
  }
  if (spesaSenzaLead(c, ctx)) {
    out.push({ ...base, id: `${c.company_id}:spesa-senza-lead`, tipo: "dati", grave: true, priorita: 900 + spesa / 10,
      titolo: "Spesa attiva, nessun lead nel CRM", osservato: `${euro(spesa)} spesi, 0 lead nel periodo`, confronto: c.lead_prec > 0 ? `${fmt(c.lead_prec)} lead nel periodo prima` : null,
      spiegazione: "Moduli scollegati o lead che non arrivano nel CRM",
      escludere: "Ritardo di sincronizzazione, modulo nuovo non collegato, lead finiti in un'altra azienda",
      responsabile: "Integrazioni", azione: "Controllare moduli e collegamento dei lead", pagina: "/azienda/marketing/pubblicita", casi: null });
  }
  if (c.ferme > 0) {
    const grave = c.ferme >= SOGLIE.senzaRispostaGrave;
    out.push({ ...base, id: `${c.company_id}:senza-risposta`, tipo: "operativo", grave, priorita: (grave ? 500 : 200) + c.ferme * 10,
      titolo: `${fmt(c.ferme)} lead senza risposta`, osservato: `${fmt(c.ferme)} lead degli ultimi 30 giorni senza un tentativo registrato`,
      confronto: c.ore_primo_contatto !== null ? `Mediana del primo contatto: ${fmt(c.ore_primo_contatto)} ore` : null,
      spiegazione: "Lead non assegnati o carico del call center",
      escludere: "Chiamate fatte ma non registrate nel CRM (sincronizzazione del centralino)",
      responsabile: "Call center", azione: "Assegnare i lead scoperti e ricontrollare domani quanti restano", pagina: `/agenzia/lead?cliente=${c.company_id}&stato=senza_risposta`, casi: c.ferme });
  } else if (c.ore_primo_contatto !== null && c.ore_primo_contatto > SOGLIE.orePrimoContatto && c.lead >= SOGLIE.baseMinima) {
    out.push({ ...base, id: `${c.company_id}:lenti`, tipo: "operativo", grave: false, priorita: 150 + c.ore_primo_contatto,
      titolo: "Primo contatto lento", osservato: `${fmt(c.ore_primo_contatto)} ore di mediana dal lead al primo tentativo`, confronto: `Soglia: ${SOGLIE.orePrimoContatto} ore`,
      spiegazione: "Lead che arrivano fuori orario o senza assegnatario",
      escludere: "Lead arrivati nel fine settimana; tentativi registrati in ritardo",
      responsabile: "Call center", azione: "Vedere fascia oraria e assegnatario dei lead lenti", pagina: `/agenzia/lead?cliente=${c.company_id}`, casi: null });
  }
  if (c.lead_prec >= SOGLIE.baseMinima && c.lead < c.lead_prec * (1 - SOGLIE.calo) && c.lead > 0) {
    const persi = c.lead_prec - c.lead;
    out.push({ ...base, id: `${c.company_id}:calo-lead`, tipo: "rendimento", grave: false, priorita: 100 + persi,
      titolo: "Lead in calo", osservato: `${fmt(c.lead)} lead nel periodo`, confronto: `${fmt(c.lead_prec)} nel periodo prima (−${Math.round((persi / c.lead_prec) * 100)}%)`,
      spiegazione: spesa > 0 ? "Campagne in esaurimento o budget ridotto" : "Nessuna spesa registrata nel periodo: campagne ferme?",
      escludere: "Periodo più corto o festività; campagne messe in pausa di proposito",
      responsabile: "Agenzia", azione: "Confrontare campagne e spesa con il periodo prima", pagina: "/agenzia/campagne", casi: persi });
  }
  if (c.giorni_senza_lead !== null && c.giorni_senza_lead >= SOGLIE.giorniSenzaLead && c.lead_prec > 0) {
    out.push({ ...base, id: `${c.company_id}:fermo`, tipo: "rendimento", grave: spesa > 0, priorita: (spesa > 0 ? 400 : 80) + c.giorni_senza_lead,
      titolo: `Nessun lead da ${fmt(c.giorni_senza_lead)} giorni`, osservato: `Ultimo lead ${fmt(c.giorni_senza_lead)} giorni fa`, confronto: spesa > 0 ? `Intanto spesi ${euro(spesa)}` : null,
      spiegazione: spesa > 0 ? "I lead non arrivano nonostante la spesa" : "Campagne ferme",
      escludere: "Moduli scollegati (vedi Collegamenti)",
      responsabile: spesa > 0 ? "Integrazioni" : "Agenzia", azione: spesa > 0 ? "Verificare moduli e collegamento" : "Decidere col cliente se ripartire", pagina: "/agenzia/collegamenti", casi: null });
  }
  return out;
}

/** Tutte le segnalazioni del portafoglio, prima le più urgenti. Gli avvisi dello stesso cliente restano vicini a parità. */
export function daVerificareOggi(clienti: ClienteAgenzia[], contesto: (c: ClienteAgenzia) => ContestoSegnalazioni = () => ({})): Segnalazione[] {
  return clienti.flatMap((c) => segnalazioniCliente(c, contesto(c))).sort((a, b) => Number(b.grave) - Number(a.grave) || b.priorita - a.priorita || a.cliente.localeCompare(b.cliente, "it"));
}

/** I clienti su cui un giudizio non è possibile: pochi lead e nessuna spesa. Si dice, non si giudica. */
export function datiInsufficienti(clienti: ClienteAgenzia[]): ClienteAgenzia[] {
  return clienti.filter((c) => c.livello === "completo" && c.lead < SOGLIE.baseMinima && c.lead_prec < SOGLIE.baseMinima && indici(c).spesa === 0);
}

/**
 * Le tre criticità del report al cliente (§9): le stesse regole di «Da verificare oggi», le prime tre.
 * I dati del report non portano sempre il livello d'accesso (report salvati): chi ha il report li vede tutti.
 */
export function criticitaReport(cliente: ClienteAgenzia, quante = 3): Segnalazione[] {
  return daVerificareOggi([{ ...cliente, livello: "completo" }]).slice(0, quante);
}

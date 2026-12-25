/** Chi non ha ricevuto le email per colpa nostra o del credito: una riga per persona, senza React né database. */
import { causaEmail, type CausaEmail } from "./email";

export interface InvioMancato {
  recipient: string;
  company_id: string | null;
  template_type: string | null;
  stream: string | null;
  subject: string | null;
  sent_at: string;
  error_message: string | null;
  contatto: string | null;
  appuntamento: string | null;
}
export type InvioArrivato = Pick<InvioMancato, "recipient" | "company_id" | "template_type" | "subject" | "sent_at" | "appuntamento">;
export interface Appuntamento { id: string; contact_id: string | null; appointment_date: string | null; appointment_time: string | null; cancelled_at: string | null; status: string | null }
export interface Contatto { id: string; first_name: string | null; last_name: string | null; phone: string | null; deleted_at: string | null }

export interface LetturaPersone {
  mancati: InvioMancato[];
  arrivati: InvioArrivato[];
  appuntamenti: Appuntamento[];
  contatti: Contatto[];
  aziende: Array<{ id: string; name: string }>;
  troncato: boolean;
}

export type Categoria = "appuntamento" | "servizio" | "marketing" | "interna";
export const categorie: Record<Categoria, string> = {
  appuntamento: "Appuntamenti", servizio: "Altre email ai clienti", marketing: "Marketing", interna: "Avvisi interni",
};
const ordine: Categoria[] = ["appuntamento", "servizio", "marketing", "interna"];

/** Avvisi a titolari, venditori e operatori: non sono clienti da ricontattare. */
const INTERNE = /consulente|avvis[oi]|alert|mattino|internal|riepilogo|guasto|canarino|^attese_|^task_|^lead_agente|^admin_|^test_|whatsapp_canale|casella_scollegata/;

export function categoriaEmail(r: Pick<InvioMancato, "template_type" | "stream" | "appuntamento">): Categoria {
  const tipo = r.template_type ?? "";
  if (INTERNE.test(tipo)) return "interna";
  if (r.appuntamento || /appuntamento|booking/.test(tipo)) return "appuntamento";
  return r.stream === "marketing" ? "marketing" : "servizio";
}

function nomeEmail(tipo: string | null, categoria: Categoria) {
  if (categoria !== "appuntamento") return { servizio: "Email al cliente", marketing: "Email marketing", interna: "Avviso interno" }[categoria];
  if (/promemoria/.test(tipo ?? "")) return "Promemoria appuntamento";
  if (/spostat|spostamento/.test(tipo ?? "")) return "Appuntamento spostato";
  if (/annull|disdetta/.test(tipo ?? "")) return "Appuntamento annullato";
  return /conferma/.test(tipo ?? "") ? "Conferma appuntamento" : "Email di appuntamento";
}

export interface EmailPersa {
  chiave: string;
  nome: string;
  oggetto: string | null;
  categoria: Categoria;
  causa: CausaEmail;
  tentativi: number;
  primo: string;
  ultimo: string;
  /** Giorno dell'appuntamento collegato, AAAA-MM-GG. */
  giorno: string | null;
  ora: string | null;
  annullato: boolean;
}

export interface Persona {
  chiave: string;
  nome: string | null;
  indirizzo: string;
  telefono: string | null;
  /** Solo se la scheda esiste ancora. */
  contatto: string | null;
  aziendaId: string | null;
  azienda: string;
  categoria: Categoria;
  /** Il primo appuntamento non annullato da oggi in poi. */
  prossimo: { giorno: string; ora: string | null } | null;
  email: EmailPersa[];
  ultima: string;
  /** L'ultima email arrivata dopo quelle perse: la persona non è più al buio. */
  arrivataDopo: string | null;
}

const pulito = (indirizzo: string) => indirizzo.trim().toLowerCase();
const chiPersona = (r: { company_id: string | null; recipient: string }) => (r.company_id ?? "") + "|" + pulito(r.recipient);
const qualeEmail = (r: InvioArrivato) => [r.template_type, r.appuntamento, r.subject].join("|");
const dopo = (a: string, b: string) => Date.parse(a) > Date.parse(b);

/** `oggi` è il giorno locale, AAAA-MM-GG. */
export function personeSenzaEmail(lettura: LetturaPersone, oggi: string): Persona[] {
  const appuntamenti = new Map(lettura.appuntamenti.map((a) => [a.id, a]));
  const contatti = new Map(lettura.contatti.map((c) => [c.id, c]));
  const aziende = new Map(lettura.aziende.map((a) => [a.id, a.name]));
  const arrivati = new Map<string, InvioArrivato[]>();
  for (const riga of lettura.arrivati) {
    const chi = chiPersona(riga);
    arrivati.set(chi, [...(arrivati.get(chi) ?? []), riga]);
  }

  const persone = new Map<string, Persona>();
  for (const riga of lettura.mancati) {
    const causa = causaEmail(riga.error_message);
    // Caselle inesistenti o bloccate: lì l'email non può arrivare, non è un nostro mancato invio.
    if (causa === "indirizzo") continue;
    const chiave = chiPersona(riga);
    const quale = qualeEmail(riga);
    const ricevute = arrivati.get(chiave) ?? [];
    // Ritentata con successo: l'ha ricevuta.
    if (ricevute.some((r) => qualeEmail(r) === quale && dopo(r.sent_at, riga.sent_at))) continue;

    const categoria = categoriaEmail(riga);
    const appuntamento = riga.appuntamento ? appuntamenti.get(riga.appuntamento) : undefined;
    let persona = persone.get(chiave);
    if (!persona) {
      persona = {
        chiave, nome: null, indirizzo: riga.recipient.trim(), telefono: null, contatto: null, aziendaId: riga.company_id,
        azienda: riga.company_id ? aziende.get(riga.company_id) ?? "Azienda non trovata" : "Piattaforma",
        categoria, prossimo: null, email: [], ultima: riga.sent_at, arrivataDopo: null,
      };
      persone.set(chiave, persona);
    }
    // In un avviso interno il contatto è il cliente di cui si parla, non chi lo riceve.
    const contatto = categoria === "interna" ? undefined : contatti.get(riga.contatto ?? appuntamento?.contact_id ?? "");
    if (contatto) {
      persona.nome ??= [contatto.first_name, contatto.last_name].filter(Boolean).join(" ").trim() || null;
      persona.telefono ??= contatto.phone?.trim() || null;
      if (!contatto.deleted_at) persona.contatto ??= contatto.id;
    }
    if (ordine.indexOf(categoria) < ordine.indexOf(persona.categoria)) persona.categoria = categoria;
    if (dopo(riga.sent_at, persona.ultima)) persona.ultima = riga.sent_at;

    const annullato = !!appuntamento && (!!appuntamento.cancelled_at || appuntamento.status === "annullato");
    const giorno = appuntamento?.appointment_date ?? null;
    const ora = appuntamento?.appointment_time?.slice(0, 5) ?? null;
    if (categoria === "appuntamento" && giorno && giorno >= oggi && !annullato
      && (!persona.prossimo || giorno + (ora ?? "") < persona.prossimo.giorno + (persona.prossimo.ora ?? ""))) persona.prossimo = { giorno, ora };

    const gia = persona.email.find((e) => e.chiave === quale);
    if (gia) {
      gia.tentativi += 1;
      if (dopo(riga.sent_at, gia.ultimo)) { gia.ultimo = riga.sent_at; gia.causa = causa; }
      if (dopo(gia.primo, riga.sent_at)) gia.primo = riga.sent_at;
    } else {
      persona.email.push({
        chiave: quale, nome: nomeEmail(riga.template_type, categoria), oggetto: riga.subject, categoria, causa, tentativi: 1,
        primo: riga.sent_at, ultimo: riga.sent_at, giorno, ora, annullato,
      });
    }
  }

  for (const persona of persone.values()) {
    persona.email.sort((a, b) => ordine.indexOf(a.categoria) - ordine.indexOf(b.categoria) || Date.parse(b.ultimo) - Date.parse(a.ultimo));
    for (const r of arrivati.get(persona.chiave) ?? []) {
      if (dopo(r.sent_at, persona.ultima) && (!persona.arrivataDopo || dopo(r.sent_at, persona.arrivataDopo))) persona.arrivataDopo = r.sent_at;
    }
  }
  // Prima chi ha ancora un appuntamento davanti, il più vicino in testa.
  return [...persone.values()].sort((a, b) =>
    Number(!a.prossimo) - Number(!b.prossimo)
    || (a.prossimo && b.prossimo ? a.prossimo.giorno.localeCompare(b.prossimo.giorno) : 0)
    || ordine.indexOf(a.categoria) - ordine.indexOf(b.categoria)
    || Date.parse(b.ultima) - Date.parse(a.ultima));
}

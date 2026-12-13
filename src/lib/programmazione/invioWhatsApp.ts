/**
 * Mandare il programma della giornata su WhatsApp, persona per persona, dal numero dell'azienda scelto
 * da chi invia (WhatsApp Business di Meta oppure WhatsApp Locale). Passa sempre dalla funzione di invio
 * di sempre (`whatsapp-send`), coi permessi di chi è collegato: niente invii fatti dal browser verso Meta.
 *
 * Regole:
 *  - il numero del destinatario è quello della sua scheda (hr_profili.telefono), messo in forma internazionale;
 *  - con WhatsApp Business un testo libero arriva solo a chi ha scritto all'azienda nelle ultime 24 ore:
 *    agli altri parte il modello approvato scelto (il testo su una riga, come vuole Meta), altrimenti
 *    la persona resta «da mandare a mano» col link pronto;
 *  - la chiave di idempotenza dipende da giorno, persona e testo: premere due volte non manda due messaggi,
 *    un programma cambiato sì.
 */
import { supabase } from "@/integrations/supabase/client";

export type CanaleNumero = "meta" | "openwa";

export interface NumeroMittente {
  id: string;
  canale: CanaleNumero;
  etichetta: string;
}

export interface ModelloMeta {
  nome: string;
  lingua: string;
}

export interface Destinatario {
  personaId: string;
  nome: string;
  telefono: string | null;
  testo: string;
}

export type EsitoInvio =
  | { stato: "inviato"; conModello: boolean }
  | { stato: "da_mandare_a_mano"; motivo: string }
  | { stato: "senza_numero" }
  | { stato: "errore"; motivo: string };

/** Il numero in cifre internazionali (senza +): i cellulari italiani a 10 cifre prendono il 39 davanti. */
export function numeroWhatsApp(tel: string | null | undefined): string | null {
  const cifre = (tel ?? "").replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "");
  if (cifre.length < 8) return null;
  return cifre.length <= 10 && cifre.startsWith("3") ? `39${cifre}` : cifre;
}

/** Meta rifiuta parametri di modello con a capo, tabulazioni o più spazi di fila (errore #132018). */
export function testoPerModello(testo: string): string {
  const riga = testo.replace(/\s*\n+\s*/g, " · ").replace(/\t/g, " ").replace(/ {2,}/g, " ").trim();
  return riga.length > 1000 ? `${riga.slice(0, 997)}…` : riga;
}

export async function chiaveInvio(companyId: string, giorno: string, personaId: string, testo: string): Promise<string> {
  const dati = new TextEncoder().encode(`${companyId}|${giorno}|${personaId}|${testo}`);
  const hash = await crypto.subtle.digest("SHA-256", dati);
  const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
  return `programmazione:${giorno}:${personaId}:${hex}`;
}

/** Il link per mandarlo a mano dal proprio telefono, già scritto. */
export function linkManuale(telefono: string | null, testo: string): string {
  const n = numeroWhatsApp(telefono);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(testo)}`;
}

async function leggiErrore(error: unknown): Promise<{ codice?: string; messaggio: string }> {
  // Errore HTTP della funzione: il corpo (code, error) sta nella risposta allegata.
  const risposta = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (risposta && typeof risposta.json === "function") {
    const corpo = await risposta.json().catch((): null => null) as { code?: string; error?: string } | null;
    return { codice: corpo?.code, messaggio: corpo?.error ?? (error instanceof Error ? error.message : "Invio non riuscito") };
  }
  return { messaggio: error instanceof Error ? error.message : "Invio non riuscito" };
}

export async function inviaProgramma({ companyId, giorno, numero, modello, destinatario }: {
  companyId: string;
  giorno: string;
  numero: NumeroMittente;
  modello: ModelloMeta | null;
  destinatario: Destinatario;
}): Promise<EsitoInvio> {
  const to = numeroWhatsApp(destinatario.telefono);
  if (!to) return { stato: "senza_numero" };
  const chiave = await chiaveInvio(companyId, giorno, destinatario.personaId, destinatario.testo);
  const base = { company_id: companyId, wa_number_id: numero.id, to, idempotency_key: chiave, log_message: true };
  const testo = await supabase.functions.invoke("whatsapp-send", { body: { ...base, type: "text", text: destinatario.testo } });
  if (!testo.error) return { stato: "inviato", conModello: false };
  const e = await leggiErrore(testo.error);
  if (e.codice !== "window_closed") return { stato: "errore", motivo: e.messaggio };
  if (!modello) return { stato: "da_mandare_a_mano", motivo: "Non ha scritto all'azienda nelle ultime 24 ore: serve un modello approvato da Meta." };
  const conModello = await supabase.functions.invoke("whatsapp-send", { body: {
    ...base, type: "template",
    template: { name: modello.nome, language: modello.lingua, variables: { "1": testoPerModello(destinatario.testo) } },
  } });
  if (!conModello.error) return { stato: "inviato", conModello: true };
  return { stato: "errore", motivo: (await leggiErrore(conModello.error)).messaggio };
}

import { format, formatDistance } from "date-fns";
import { it } from "date-fns/locale";
import { partenzaPrecedente } from "./pianificazione";

export const prestazioniKey = ["admin-prestazioni"] as const;
export const segnalazioniKey = ["admin-errori-raggruppati"] as const;

export interface JobRiga {
  job: string;
  schedule?: string;
  attivo?: boolean;
  esecuzioni: number;
  falliti: number;
  ultima: string | null;
  ultimo_errore?: string | null;
  errore?: string | null;
  ultimo_esito?: string | null;
  guasto?: boolean;
}

export interface FunzioneRiga {
  funzione: string;
  chiamate: number;
  errori: number;
  latenza_media_ms: number | null;
  latenza_max_ms: number | null;
  ultima: string | null;
}

export interface Salute {
  riepilogo: {
    job_totali: number;
    job_attivi: number;
    job_con_errori: number;
    job_singhiozzi?: number;
    funzioni_strumentate: number;
    funzioni_totali_stimate: number;
    errori_edge_24h: number;
    aziende_attive_24h: number;
    trial_scaduti_da_gestire: number;
    insoluti_aperti: number;
    aziende_cancellate_in_attesa: number;
    disponibilita_24h_pct: number | null;
    segreti_cron_in_chiaro: number;
  };
  job_falliti: JobRiga[];
  job: JobRiga[];
  funzioni: FunzioneRiga[];
  battito?: {
    stato: {
      ultimo_esito: string | null;
      ultimo_controllo: string | null;
      ultima_durata_ms: number | null;
      falliti_di_fila: number;
      controlli_24h: number;
      falliti_24h: number;
      disponibilita_24h_pct: number | null;
    } | null;
    interruzioni: Array<{ inizio: string; fine: string; controlli_falliti: number }>;
  };
  calcolato_il: string;
}

export type StatoJob = "guasti" | "fermi" | "rientrati" | "regolari" | "senza-esecuzioni" | "disattivati";

export const statiJob = {
  guasti: "Da verificare",
  fermi: "Non partito",
  rientrati: "Errore isolato",
  regolari: "Regolare",
  "senza-esecuzioni": "In attesa",
  disattivati: "Disattivato",
} satisfies Record<StatoJob, string>;

export const ordineStatiJob: Record<StatoJob, number> = {
  guasti: 0, fermi: 1, rientrati: 2, regolari: 3, "senza-esecuzioni": 4, disattivati: 5,
};

const TOLLERANZA = 30 * 60_000;

/** Doveva partire (da almeno mezz'ora, nelle ultime 24) e non risulta partito. */
function saltato(job: JobRiga, storico: JobRiga | undefined, riferimento: string | undefined) {
  const adesso = Date.parse(riferimento ?? "");
  const attesa = partenzaPrecedente(job.schedule, adesso - TOLLERANZA)?.getTime();
  if (attesa == null || attesa < adesso - 86_400_000) return false;
  const ultima = Math.max(Date.parse(job.ultima ?? "") || 0, Date.parse(storico?.ultima ?? "") || 0);
  return ultima < attesa - 60_000;
}

export function statoJob(job: JobRiga, storico?: JobRiga, riferimento?: string): StatoJob {
  if (job.attivo === false) return "disattivati";
  if (saltato(job, storico, riferimento)) return "fermi";
  if (storico) return storico.guasto === false ? "rientrati" : "guasti";
  if (job.falliti > 0) return job.ultimo_esito === "succeeded" ? "rientrati" : "guasti";
  return job.esecuzioni > 0 ? "regolari" : "senza-esecuzioni";
}

const percentuale = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

export function formattaPercentuale(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : percentuale.format(value) + "%";
}

export function dataSalute(value: string | null | undefined, pattern = "d MMM yyyy · HH:mm") {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return format(new Date(value), pattern, { locale: it });
}

export function tempoSalute(value: string | null | undefined, riferimento: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  if (!Number.isFinite(Date.parse(riferimento))) return dataSalute(value);
  return formatDistance(new Date(value), new Date(riferimento), { addSuffix: true, locale: it });
}

export function latenzaSalute(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : value + " ms";
}

/** Righe scritte nella stessa tabella delle funzioni, ma che funzioni non sono. */
const NON_FUNZIONI = new Set(["ddl_trigger", "ErrorBoundary"]);
export const soloFunzioni = (righe: FunzioneRiga[]) => righe.filter((riga) => !NON_FUNZIONI.has(riga.funzione));

export interface RigaErrore {
  origine: string;
  id: string;
  avvenuto_il: string;
  componente: string | null;
  messaggio: string | null;
  codice: number | null;
  azienda_nome: string | null;
  gravita: string;
  categoria: "azione_richiesta" | "errore_tecnico";
  numero_eventi: number;
  primo_evento: string;
}

const nomi: Record<string, string> = {
  "elastic-email-esiti": "Esiti delle email Elastic",
  "openrouter-sonda": "Controllo dell’AI (OpenRouter)",
  "whatsapp-send": "Invio WhatsApp",
  "whatsapp-ai-recovery": "Recupero risposte WhatsApp",
  "process-automation": "Automazioni",
  "bank-distyra": "Collegamento banca",
  "google-calendar-sync": "Calendario Google",
  "outlook-calendar-sync": "Calendario Outlook",
  "apple-calendar-sync": "Calendario Apple",
  "ops-canarino": "Controllo interno della piattaforma",
  "email-poll-inbox": "Ricezione email",
  "email-sequenze-tick": "Sequenze email",
  "outreach-dispatch": "Invio email a freddo",
  "sdi-stato-tick": "Stato fatture SDI",
  "openapi-fatture-ricevute": "Fatture ricevute",
  "meta-leads-backfill": "Recupero contatti Meta",
  "meta-process-leads": "Contatti Meta",
  "company-backup": "Backup aziende",
  "create-checkout-session": "Pagamento abbonamento",
  "admin-codici-promo": "Codici promo",
  "sync-stripe-mrr": "Dati Stripe",
  "delete-company-user": "Eliminazione utente",
  "manage-totp": "Verifica in due passaggi",
  "push-notifica": "Notifiche push",
  "maps-proxy": "Mappe",
};
export const nomeFunzione = (nome: string) => nomi[nome] ?? null;

const codici: Record<number, string> = {
  400: "richiesta non valida", 401: "accesso non riconosciuto", 402: "credito o pagamento mancante", 403: "permesso negato",
  404: "elemento non trovato", 409: "richiesta in conflitto", 429: "troppe richieste", 500: "errore interno",
  502: "errore di un servizio collegato", 503: "servizio non raggiungibile", 504: "tempo scaduto",
};

/** Il motivo leggibile: estrae il testo dal JSON e spiega i codici nudi («HTTP 502»). */
export function messaggioLeggibile(messaggio: string | null, codice: number | null): string {
  const testo = messaggio?.trim() ?? "";
  const dalJson = /"(?:errore|error|message|messaggio)"\s*:\s*"((?:[^"\\]|\\.)+)/.exec(testo)?.[1];
  const pulito = (dalJson ?? testo).replaceAll('\\"', '"');
  if (pulito && !/^HTTP \d+$/.test(pulito)) return pulito;
  return codice == null ? pulito || "Nessun dettaglio registrato" : "Errore " + codice + (codici[codice] ? ": " + codici[codice] : "");
}

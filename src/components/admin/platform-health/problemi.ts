import {
  dataSalute, messaggioLeggibile, nomeFunzione, soloFunzioni, statoJob,
  type RigaErrore, type Salute, type StatoJob,
} from "./data";
import { CAUSE, causaEmail, chiaveFlusso, flussiEmail, GIORNI_INDIETRO, persone, servizioEmail, type Flusso, type LetturaEmail } from "./email";

export interface AllarmeAi {
  provider: string;
  motivo: string;
  aperto_il: string;
  ultima_vista: string;
  conteggio: number;
  funzioni: Record<string, number> | null;
}

export type Gravita = "urgente" | "da-sistemare" | "da-osservare";
export type Destinazione = { tab: "segnalazioni" | "email" | "job" | "funzioni" | "diagnostica"; filtro?: string; cerca?: string };

export interface Problema {
  id: string;
  gravita: Gravita;
  area: "app" | "lavori" | "funzioni" | "ai" | "email" | "schermate" | "sicurezza";
  titolo: string;
  /** Che cosa comporta, in parole semplici. */
  effetto: string;
  /** Chi se ne accorge: tutte le aziende, una sola, nessuno. */
  chi?: string;
  /** Il motivo registrato dal sistema, se c'è. */
  causa?: string;
  /** Che cosa fare adesso. */
  rimedio?: string;
  dal?: string | null;
  /** Dell’inizio non c’è traccia: l’ultima volta che è partito. */
  ultima?: string | null;
  volte?: number;
  vai?: Destinazione;
  link?: { url: string; testo: string };
}

const ordine: Record<Gravita, number> = { urgente: 0, "da-sistemare": 1, "da-osservare": 2 };
const PROVIDER: Record<string, string> = { openrouter: "OpenRouter", openai: "OpenAI", anthropic: "Anthropic" };
const SONDA_AI = "openrouter-sonda";
const effetti: Record<string, string> = {
  "elastic-email-esiti": "Consegne, rimbalzi e disiscrizioni delle email non vengono più registrati.",
  "email-poll-inbox": "Le email in arrivo non compaiono nella posta.",
  "whatsapp-send": "I messaggi WhatsApp non partono.",
  "sdi-stato-tick": "Lo stato delle fatture elettroniche non si aggiorna.",
  "company-backup": "I backup delle aziende non vengono completati.",
  "process-automation": "Le automazioni delle aziende non vengono eseguite.",
};

export function contaJob(salute: Salute) {
  const storico = new Map(salute.job_falliti.map((job) => [job.job, job]));
  const conta: Record<StatoJob, string[]> = { guasti: [], fermi: [], rientrati: [], regolari: [], "senza-esecuzioni": [], disattivati: [] };
  for (const job of salute.job) conta[statoJob(job, storico.get(job.job), salute.calcolato_il)].push(job.job);
  return conta;
}

/** Il giro di controllo passa ogni due minuti: oltre i dieci l'ultimo esito non dice più niente. */
export function sondaFerma(salute: Salute) {
  const ultimo = Date.parse(salute.battito?.stato?.ultimo_controllo ?? "");
  return !Number.isFinite(ultimo) || Date.parse(salute.calcolato_il) - ultimo > 10 * 60_000;
}

const elenco = (nomi: string[]) => nomi.slice(0, 3).join(", ") + (nomi.length > 3 ? " e altri " + (nomi.length - 3) : "");
const TUTTI = "Tutte le aziende";
/** Chi usa le funzioni di cui sappiamo a che cosa servono. */
const chiUsa: Record<string, string> = {
  "elastic-email-esiti": "Chi manda campagne email",
  "email-poll-inbox": "Chi legge la posta nell’app",
  "whatsapp-send": "Chi scrive su WhatsApp",
  "sdi-stato-tick": "Chi emette fatture elettroniche",
  "company-backup": "Nessuno adesso: manca la copia di sicurezza",
  "process-automation": "Chi usa le automazioni",
};
/** A chi serve un lavoro automatico, dal suo nome. Se nessuna regola lo riconosce non si indovina. */
const LAVORI: Array<[RegExp, string]> = [
  [/backup/, "nessuno adesso, manca la copia di sicurezza"], [/battito|canarino|sentinelle|cron-job|integrazioni-avviso|monitoraggio/, "nessuno, sono controlli interni"],
  [/email|outreach|imap/, "chi usa la posta e le campagne"], [/whatsapp|wa-|conversazioni/, "chi scrive su WhatsApp"], [/sdi|fattur|ddt/, "chi lavora con fatture e bolle"],
  [/bank|billing|riba|rate-|uscite|cassa|tesoreria/, "chi segue banca e scadenze"], [/automa|appuntament|promemoria|avvisi|task|digest/, "chi aspetta promemoria e automazioni"],
];
function chiJob(nomi: string[]) {
  const chi = [...new Set(nomi.map((nome) => LAVORI.find(([regola]) => regola.test(nome))?.[1]).filter((v): v is string => !!v))];
  if (!chi.length) return undefined;
  const testo = chi.slice(0, 3).join("; ");
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}
/** L'ultima partenza fra i lavori indicati, anche se è più vecchia delle 24 ore del giro. */
function ultimaDi(salute: Salute, nomi: string[]) {
  return [...salute.job, ...salute.job_falliti].filter((riga) => nomi.includes(riga.job) && riga.ultima).map((riga) => riga.ultima!).sort().at(-1);
}
const conAziende = (nomi: Array<string | null>) => elenco([...new Set(nomi.filter((nome): nome is string => !!nome))]);
const paginaAperta = (testo: string) => /dynamically imported module|Importing a module script|ChunkLoadError|preload CSS/i.test(testo);

const quante = (n: number) => n === 1 ? "1 email" : n.toLocaleString("it-IT") + " email";
/** «12 persone di 3 aziende»: le righe senza azienda sono invii della piattaforma. */
function chiEmail(righe: LetturaEmail["falliti"]) {
  const n = persone(righe);
  if (!n) return undefined;
  const aziende = new Set(righe.map((r) => r.company_id).filter(Boolean)).size;
  return (n === 1 ? "1 persona" : n.toLocaleString("it-IT") + " persone")
    + (aziende ? " di " + (aziende === 1 ? "un’azienda" : aziende + " aziende") : ", invii della piattaforma");
}
const primaVolta = (flussi: Flusso[]) => flussi.flatMap((f) => f.guasti)
  .reduce<string | undefined>((prima, riga) => !prima || Date.parse(riga.sent_at) < Date.parse(prima) ? riga.sent_at : prima, undefined);

function problemiEmail(email: LetturaEmail): Problema[] {
  const problemi: Problema[] = [];
  const flussi = flussiEmail(email);
  for (const stato of ["fermo", "errori", "ripartito"] as const) {
    const perServizio = new Map<string | null, Flusso[]>();
    for (const flusso of flussi.filter((f) => f.stato === stato)) perServizio.set(flusso.provider, [...(perServizio.get(flusso.provider) ?? []), flusso]);
    for (const [provider, suoi] of perServizio) {
      const { nome, url } = servizioEmail(provider);
      const righe = suoi.flatMap((f) => f.guasti);
      const principale = [...suoi].sort((a, b) => b.guasti.length - a.guasti.length)[0];
      const tipo = suoi.length === 1 && principale.stream === "marketing" ? " di marketing"
        : suoi.length === 1 && principale.stream === "transactional" ? " di servizio" : "";
      const conta = quante(righe.length) + " a " + persone(righe) + (persone(righe) === 1 ? " persona" : " persone");
      const ultimoOk = suoi.map((f) => f.ultimoOk).filter((v): v is string => !!v).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      const comune = {
        id: "email-" + stato + "-" + (provider ?? "ignoto"), chi: chiEmail(righe), area: "email" as const, volte: righe.length || undefined, vai: { tab: "email" as const },
        // Se è cominciato prima del periodo, «da quando» lo dice l'ultimo invio riuscito.
        dal: suoi.some((f) => f.daPrima) ? undefined : primaVolta(suoi),
      };
      const link = url ? { url, testo: "Apri " + nome } : undefined;
      if (stato === "fermo") {
        const chiavi = new Set(suoi.map(chiaveFlusso));
        const provato = email.falliti.some((r) => chiavi.has(chiaveFlusso(r)));
        const daQuando = ultimoOk ? "dal " + dataSalute(ultimoOk, "d MMM · HH:mm") : "negli ultimi " + GIORNI_INDIETRO + " giorni";
        problemi.push({
          ...comune, link, causa: CAUSE[principale.causa].causa, gravita: provider == null ? "da-sistemare" : "urgente",
          titolo: "Le email" + tipo + " con " + nome + " non partono",
          effetto: righe.length
            ? "Non sono arrivate " + conta + " nelle ultime 48 ore. "
              + (ultimoOk ? "Ultimo invio riuscito: " + dataSalute(ultimoOk, "d MMM · HH:mm") + "." : "Non risultano invii riusciti " + daQuando + ".")
            : "Non risultano invii riusciti " + daQuando + "; nelle ultime 48 ore "
              + (provato ? "nessun invio è andato a buon fine." : "nessuno ha provato a spedire."),
          rimedio: CAUSE[principale.causa].rimedio,
        });
      } else if (stato === "ripartito") {
        // È finita: la causa si racconta al passato e nel pannello del servizio non c'è niente da fare.
        problemi.push({
          ...comune, gravita: "da-osservare", titolo: "Le email" + tipo + " con " + nome + " sono ripartite",
          causa: "Causa: " + CAUSE[principale.causa].nome.toLocaleLowerCase("it") + ".",
          effetto: "Prima non erano partite " + conta + ". Ora gli invii riescono.",
          rimedio: "Controlla se quelle non partite vanno rimandate.",
        });
      } else {
        problemi.push({
          ...comune, link, causa: CAUSE[principale.causa].causa, gravita: "da-osservare",
          titolo: "Alcune email" + tipo + " con " + nome + " non partono",
          effetto: "Non sono partite " + conta + " nelle ultime 48 ore.", rimedio: CAUSE[principale.causa].rimedio,
        });
      }
    }
  }
  const senzaCredito = email.falliti.filter((r) => causaEmail(r.error_message) === "azienda-credito");
  if (senzaCredito.length) {
    const aziende = new Set(senzaCredito.map((r) => r.company_id)).size;
    problemi.push({
      id: "email-azienda-credito", gravita: "da-osservare", area: "email", volte: senzaCredito.length, vai: { tab: "email" }, chi: aziende === 1 ? "Un’azienda" : aziende + " aziende",
      titolo: aziende === 1 ? "Un’azienda non ha credito per le email" : aziende + " aziende non hanno credito per le email",
      effetto: "Non sono partite " + quante(senzaCredito.length) + ". Il servizio di invio non c’entra.",
      rimedio: CAUSE["azienda-credito"].rimedio,
    });
  }
  return problemi;
}

export function trovaProblemi({ salute, segnalazioni = [], allarmi = [], schermate = [], email }: {
  salute: Salute;
  segnalazioni?: RigaErrore[];
  allarmi?: AllarmeAi[];
  schermate?: RigaErrore[];
  email?: LetturaEmail;
}): Problema[] {
  const problemi: Problema[] = [];
  const { riepilogo, battito } = salute;
  const adesso = Date.parse(salute.calcolato_il);

  // Raggiungibilità dall'esterno
  const sonda = battito?.stato;
  if (sonda?.ultimo_esito === "fallito") {
    problemi.push({
      id: "sonda", gravita: "urgente", area: "app", titolo: "L’app non risponde al controllo esterno", dal: battito?.interruzioni[0]?.inizio,
      volte: sonda.falliti_di_fila, chi: TUTTI, effetto: "Gli utenti potrebbero non riuscire a entrare o vedere pagine lente.",
      rimedio: "Prova ad aprire l’app da un altro dispositivo e controlla lo stato del database.",
    });
  } else if (sondaFerma(salute)) {
    problemi.push({
      id: "sonda-ferma", gravita: "da-sistemare", area: "app", titolo: "Il controllo esterno è fermo", dal: sonda?.ultimo_controllo,
      effetto: "Se l’app smettesse di rispondere, qui non si vedrebbe e non partirebbe l’avviso.",
      chi: "Nessuno adesso", rimedio: "Fra i lavori automatici controlla «battito-esterno-2min»: deve girare ogni due minuti.", vai: { tab: "job" },
    });
  }

  if (email) problemi.push(...problemiEmail(email));

  // Intelligenza artificiale
  for (const allarme of allarmi) {
    const nome = PROVIDER[allarme.provider] ?? allarme.provider;
    const vere = Object.entries(allarme.funzioni ?? {}).filter(([funzione]) => funzione !== "sonda");
    const respinte = vere.reduce((somma, [, n]) => somma + Number(n || 0), 0);
    const calo = allarme.motivo === "credito_basso";
    problemi.push({
      id: "ai-" + allarme.provider + "-" + allarme.motivo, gravita: calo ? "da-sistemare" : "urgente", area: "ai",
      titolo: ({
        credito_esaurito: "Credito " + nome + " esaurito", chiave_non_valida: "Chiave " + nome + " rifiutata",
        limite_chiave: "Tetto di spesa " + nome + " raggiunto", credito_basso: "Credito " + nome + " quasi finito",
      } as Record<string, string>)[allarme.motivo] ?? "Problema con " + nome,
      effetto: calo ? "Se finisce, le funzioni AI smettono di rispondere."
        : "Le funzioni AI possono non rispondere." + (respinte ? " Già respinte " + respinte + (respinte === 1 ? " richiesta vera." : " richieste vere.") : ""),
      causa: vere.length ? "Coinvolte: " + elenco(vere.map(([funzione]) => funzione.replaceAll("_", " "))) : undefined,
      rimedio: allarme.motivo === "chiave_non_valida" ? "Sostituisci la chiave nelle impostazioni."
        : allarme.motivo === "limite_chiave" ? "Alza il tetto di spesa della chiave." : "Ricarica il credito: l’allarme si chiude da solo.",
      chi: "Chi usa render, assistente e lettura dei documenti",
      dal: allarme.aperto_il, volte: allarme.conteggio, vai: { tab: "diagnostica" },
      link: allarme.provider === "openrouter" ? {
        url: allarme.motivo.startsWith("credito") ? "https://openrouter.ai/settings/credits" : "https://openrouter.ai/settings/keys", testo: "Apri OpenRouter",
      } : undefined,
    });
  }

  // Lavori automatici
  const job = contaJob(salute);
  const attivi = salute.job.filter((riga) => riga.attivo !== false);
  if (attivi.length > 0 && job.fermi.length > 0 && attivi.every((riga) => riga.esecuzioni === 0)) {
    problemi.push({
      id: "job-tutti-fermi", gravita: "urgente", area: "lavori", titolo: "I lavori automatici sono tutti fermi",
      effetto: "Nelle ultime 24 ore non è partito niente: email, promemoria, sincronizzazioni e backup.",
      chi: TUTTI, rimedio: "Controlla che pg_cron sia attivo nel database.", vai: { tab: "job", filtro: "fermi" },
    });
  } else if (job.fermi.length > 0) {
    problemi.push({
      id: "job-fermi", gravita: "da-sistemare", area: "lavori", volte: undefined,
      titolo: job.fermi.length === 1 ? "Un lavoro automatico non è partito" : job.fermi.length + " lavori automatici non sono partiti",
      effetto: elenco(job.fermi) + ". Dovevano partire e non risulta. Se sono stati appena aggiunti, è normale fino alla prima partenza.",
      ultima: ultimaDi(salute, job.fermi), chi: chiJob(job.fermi), rimedio: "Aprili e guarda quando dovevano partire: se l’orario è passato, vanno rilanciati.",
      vai: { tab: "job", filtro: "fermi" },
    });
  }
  if (job.guasti.length > 0) {
    problemi.push({
      id: "job-guasti", gravita: "da-sistemare", area: "lavori",
      titolo: job.guasti.length === 1 ? "Un lavoro automatico fallisce" : job.guasti.length + " lavori automatici falliscono",
      effetto: elenco(job.guasti) + ".", ultima: ultimaDi(salute, job.guasti), chi: chiJob(job.guasti),
      rimedio: "Apri l’elenco: accanto a ogni lavoro c’è l’errore dell’ultima volta.", vai: { tab: "job", filtro: "guasti" },
    });
  }

  // Funzioni che continuano a fallire: almeno tre errori, metà delle chiamate, e l'ultima è andata male
  const edge = segnalazioni.filter((riga) => riga.origine === "edge");
  const rotte: Array<{ codici: Set<number | null>; problema: Problema }> = [];
  for (const funzione of soloFunzioni(salute.funzioni)) {
    if (funzione.errori < 3 || funzione.errori * 2 < funzione.chiamate) continue;
    const righe = edge.filter((riga) => riga.componente === funzione.funzione);
    const ultimoErrore = Math.max(...righe.map((riga) => Date.parse(riga.avvenuto_il)));
    if (righe.length && ultimoErrore < Date.parse(funzione.ultima ?? "")) continue;
    if (funzione.funzione === SONDA_AI && allarmi.some((allarme) => allarme.provider === "openrouter")) continue;
    const principale = [...righe].sort((a, b) => b.numero_eventi - a.numero_eventi)[0];
    const problema: Problema = {
      id: "funzione-" + funzione.funzione, gravita: funzione.funzione === SONDA_AI ? "urgente" : "da-sistemare",
      area: funzione.funzione === SONDA_AI ? "ai" : "funzioni",
      titolo: (nomeFunzione(funzione.funzione) ?? funzione.funzione) + ": non funziona",
      effetto: (effetti[funzione.funzione] ?? "Questa funzione non porta a termine il lavoro.")
        + (funzione.errori === funzione.chiamate ? " Falliscono tutte le chiamate." : " Fallisce " + Math.round(funzione.errori / funzione.chiamate * 100) + "% delle chiamate."),
      chi: conAziende(righe.map((riga) => riga.azienda_nome)) || (funzione.funzione === SONDA_AI ? TUTTI + " che usano l’AI" : chiUsa[funzione.funzione]),
      rimedio: "Guarda gli errori e, se continuano, copia i dettagli per l’assistenza tecnica.",
      causa: principale ? messaggioLeggibile(principale.messaggio, principale.codice) : undefined,
      dal: righe.length ? righe.reduce((prima, riga) => riga.primo_evento < prima ? riga.primo_evento : prima, righe[0].primo_evento) : undefined,
      volte: funzione.errori, vai: { tab: "segnalazioni", cerca: funzione.funzione },
    };
    problemi.push(problema);
    rotte.push({ codici: new Set(righe.map((riga) => riga.codice)), problema });
  }

  // Risposte d'errore ricevute dai lavori automatici: pg_cron le conta come riuscite
  const perCodice = new Map<number | null, RigaErrore[]>();
  for (const riga of segnalazioni) {
    if (riga.origine === "cron" && riga.categoria !== "azione_richiesta") perCodice.set(riga.codice, [...(perCodice.get(riga.codice) ?? []), riga]);
  }
  for (const [codice, righe] of perCodice) {
    const volte = righe.reduce((somma, riga) => somma + riga.numero_eventi, 0);
    const principale = [...righe].sort((a, b) => b.numero_eventi - a.numero_eventi)[0];
    const stesse = rotte.filter((rotta) => rotta.codici.has(codice));
    if (stesse.length === 1) {
      // Il registro dei cron non dice quale funzione ha risposto: è la stessa solo «probabilmente».
      if (/^Errore \d+/.test(stesse[0].problema.causa ?? "")) stesse[0].problema.causa = "Probabile motivo: " + messaggioLeggibile(principale.messaggio, principale.codice);
      continue;
    }
    if (volte < 3) continue;
    const ultimo = Math.max(...righe.map((riga) => Date.parse(riga.avvenuto_il)));
    problemi.push({
      id: "cron-http-" + codice, gravita: adesso - ultimo < 3_600_000 ? "da-sistemare" : "da-osservare", area: "lavori",
      titolo: codice === 503 || codice === 504 ? "Collegamenti caduti durante i lavori automatici" : "Lavori automatici con risposta d’errore" + (codice ? " " + codice : ""),
      effetto: "Alcune chiamate non sono andate a buon fine. Ultima volta: " + dataSalute(new Date(ultimo).toISOString(), "d MMM · HH:mm") + ".",
      chi: conAziende(righe.map((riga) => riga.azienda_nome)) || undefined,
      rimedio: adesso - ultimo < 3_600_000 ? "Sta ancora succedendo: guarda gli errori e copia i dettagli per l’assistenza tecnica." : "Non succede da più di un’ora: controlla solo se si ripete.",
      causa: messaggioLeggibile(principale.messaggio, principale.codice), volte,
      dal: righe.reduce((prima, riga) => riga.primo_evento < prima ? riga.primo_evento : prima, righe[0].primo_evento),
      vai: { tab: "segnalazioni", cerca: codice ? "HTTP " + codice : "cron" },
    });
  }

  // Schermate andate in errore sotto gli occhi degli utenti
  const vecchie = schermate.filter((riga) => paginaAperta(riga.messaggio ?? ""));
  for (const riga of schermate.filter((altra) => !vecchie.includes(altra))) {
    problemi.push({
      id: "schermata-" + riga.id, gravita: "da-sistemare", area: "schermate", titolo: "Una schermata si è bloccata a un utente",
      effetto: "Pagina: " + (riga.componente ?? "non registrata") + ".", causa: riga.messaggio ?? undefined, dal: riga.primo_evento,
      chi: riga.azienda_nome ?? "Chi apre quella pagina", rimedio: "Copia i dettagli e mandali all’assistenza tecnica: il codice dell’errore basta a trovarlo.",
      volte: riga.numero_eventi, vai: { tab: "segnalazioni", cerca: riga.componente ?? "" },
    });
  }
  if (vecchie.length) {
    problemi.push({
      id: "schermate-aggiornamento", gravita: "da-osservare", area: "schermate", titolo: "Pagine aperte durante un aggiornamento dell’app",
      effetto: "È normale dopo una pubblicazione: basta ricaricare la pagina.", volte: vecchie.reduce((somma, riga) => somma + riga.numero_eventi, 0),
      vai: { tab: "segnalazioni", cerca: "module" },
    });
  }

  if (riepilogo.segreti_cron_in_chiaro > 0) {
    problemi.push({
      id: "segreti", gravita: "da-sistemare", area: "sicurezza", titolo: "Password scritte in chiaro nei lavori automatici",
      chi: "Nessuno adesso: è un rischio di sicurezza", effetto: "Chi legge il database le può vedere.", rimedio: "Spostale nel Vault.", volte: riepilogo.segreti_cron_in_chiaro,
    });
  }
  return problemi.sort((a, b) => ordine[a.gravita] - ordine[b.gravita]);
}

/** Testo da incollare in una richiesta di assistenza. */
export function testoProblema(p: Problema) {
  return [p.titolo, p.effetto, p.chi && "Chi ne risente: " + p.chi, p.causa && "Motivo: " + p.causa.replace(/^Causa: /, ""), p.dal && "Dal: " + dataSalute(p.dal), p.ultima && "Ultima partenza: " + dataSalute(p.ultima), p.volte && "Volte: " + p.volte, "Codice: " + p.id]
    .filter(Boolean).join("\n");
}

const quanti = (n: number, uno: string, tanti: string) => n + " " + (n === 1 ? uno : tanti);

export interface Giudizio { stato: "bene" | "urgente" | "da-sistemare" | "incompleto" | "in-corso"; titolo: string; osservare: number }

/** Come sta la piattaforma in una riga. Con una lettura mancata non si dice mai «tutto bene». */
export function giudica(problemi: Problema[], { nonLette, inAttesa }: { nonLette: number; inAttesa: boolean }): Giudizio {
  const conta = (gravita: Gravita) => problemi.filter((p) => p.gravita === gravita).length;
  const urgenti = conta("urgente"), sistemare = conta("da-sistemare"), osservare = conta("da-osservare");
  if (urgenti + sistemare > 0) {
    return {
      stato: urgenti ? "urgente" : "da-sistemare", osservare,
      titolo: [urgenti && quanti(urgenti, "problema urgente", "problemi urgenti"), sistemare && sistemare + " da sistemare"].filter(Boolean).join(", "),
    };
  }
  if (inAttesa) return { stato: "in-corso", osservare, titolo: "Controllo in corso…" };
  if (nonLette) return { stato: "incompleto", osservare, titolo: "Controllo incompleto" };
  return { stato: "bene", osservare, titolo: "Nessun problema da sistemare" };
}

/** L'indirizzo della scheda della salute dove si vede il problema. */
export function indirizzoSalute(dove?: Destinazione) {
  const q = new URLSearchParams();
  for (const [nome, valore] of Object.entries(dove ?? {})) if (valore) q.set(nome, valore);
  return "/admin/salute" + (q.size ? "?" + q : "");
}

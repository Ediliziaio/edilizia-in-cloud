/**
 * Le connessioni della piattaforma dette in parole semplici: come si chiama il servizio, a chi serve, che cosa fare.
 * I nomi sono quelli che scrive `check-api-health` in `integration_health_log`.
 */
export interface IntegrazioneLetta {
  integrazione: string;
  errori_7g: number;
  controlli_7g: number;
  ultimo_controllo: string | null;
  stato_attuale: string | null;
  ultimo_errore: string | null;
  controllo_fermo: boolean;
}
export interface CasellaLetta { id: string; casella: string; provider: string; persona: string | null; azienda: string | null; ultimo_scambio: string | null; ultimo_errore: string | null; giorni_ferma: number | null }
export interface WebhookLetto { id: string; nome: string | null; ambito: string; azienda: string | null; attivo: boolean | null; in_pausa_dal: string | null; fallimenti_consecutivi: number | null }

interface Servizio { nome: string; gruppo: string; serve: string }

const SERVIZI: Record<string, Servizio> = {
  supabase: { nome: "Database", gruppo: "infrastruttura", serve: "Tutte le aziende" },
  stripe: { nome: "Stripe", gruppo: "pagamenti", serve: "Chi paga o rinnova un abbonamento" },
  openai: { nome: "OpenAI", gruppo: "ai", serve: "Chi usa l’AI" },
  gemini: { nome: "Render AI", gruppo: "ai", serve: "Chi crea render" },
  cloudflare: { nome: "Cloudflare", gruppo: "infrastruttura", serve: "Nessuna azienda: serve alla pubblicazione dell’app" },
  email_marketing: { nome: "Email di marketing", gruppo: "email", serve: "Chi manda campagne email" },
  email_transactional: { nome: "Email di servizio", gruppo: "email", serve: "Chi aspetta inviti, avvisi e documenti" },
  email_outbox: { nome: "Posta in uscita", gruppo: "email", serve: "Chi scrive email dall’app" },
  elevenlabs: { nome: "ElevenLabs (voce)", gruppo: "telefonia", serve: "Chi usa le chiamate con voce AI" },
  telnyx: { nome: "Telnyx (telefono e SMS)", gruppo: "telefonia", serve: "Chi telefona o manda SMS dall’app" },
  gocardless: { nome: "GoCardless", gruppo: "banche", serve: "Chi ha collegato la banca" },
  meta_whatsapp: { nome: "WhatsApp (Meta)", gruppo: "meta", serve: "Chi scrive su WhatsApp dall’app" },
  google_maps: { nome: "Google Maps", gruppo: "infrastruttura", serve: "Chi usa mappe e indirizzi" },
};

/** Un servizio che non conosciamo resta visibile col suo nome tecnico, reso leggibile. */
export function servizio(nome: string): Servizio {
  const leggibile = nome.replaceAll("_", " ");
  return SERVIZI[nome] ?? { nome: leggibile.charAt(0).toUpperCase() + leggibile.slice(1), gruppo: "", serve: "Chi usa questo servizio" };
}

export const isSana = (stato: string | null) => stato === "healthy" || stato === "ok";

export function nomeStato(stato: string | null) {
  if (isSana(stato)) return "funziona";
  return ({ degraded: "funziona a tratti", down: "non funziona", error: "non funziona", unconfigured: "non configurato" } as Record<string, string>)[stato ?? ""] ?? "stato non noto";
}

/** Che cosa dice l'errore tecnico a chi non è un tecnico. `null` = non lo sappiamo, si mostra solo il testo originale. */
export function spiegaErrore(errore: string | null) {
  const e = (errore ?? "").toLowerCase();
  if (!e) return null;
  if (/\b(401|403)\b|unauthori|forbidden|invalid api key|not configured|non leggibile dal vault/.test(e)) return { motivo: "La chiave è rifiutata o manca.", rimedio: "Controlla la chiave nelle Integrazioni." };
  if (/\b402\b|credit|quota|insufficient/.test(e)) return { motivo: "Il credito del servizio è finito.", rimedio: "Ricarica il credito sul sito del servizio." };
  if (/\b429\b|rate limit/.test(e)) return { motivo: "Troppe richieste in poco tempo.", rimedio: "Di solito passa da solo: ricontrolla fra un’ora." };
  if (/timeout|timed out|abort|network|fetch failed|connection/.test(e)) return { motivo: "Il servizio non ha risposto in tempo.", rimedio: "Premi Aggiorna fra qualche minuto; se resta così, guarda lo stato del servizio sul suo sito." };
  if (/\b5\d\d\b/.test(e)) return { motivo: "Il servizio ha un problema dalla sua parte.", rimedio: "Aspetta che lo risolvano: da qui non c’è niente da cambiare." };
  return null;
}

export interface GuastoConnessione {
  id: string;
  grave: boolean;
  titolo: string;
  chi: string;
  /** Quando ha smesso, se si sa; altrimenti l'ultimo controllo, detto per quello che è. */
  quando?: { testo: string; data: string };
  rimedio: string;
  tecnico?: string;
  vai?: { testo: string; to: string };
}

/** Solo quello che non va adesso, i servizi di tutti prima delle singole caselle. */
export function guastiConnessioni({ integrazioni, caselle, webhook }: { integrazioni: IntegrazioneLetta[]; caselle: CasellaLetta[]; webhook: WebhookLetto[] }): GuastoConnessione[] {
  const guasti: GuastoConnessione[] = [];
  for (const i of integrazioni.filter((riga) => !isSana(riga.stato_attuale))) {
    const { nome, serve } = servizio(i.integrazione);
    const spiegazione = spiegaErrore(i.ultimo_errore);
    guasti.push({
      id: "servizio-" + i.integrazione, grave: i.stato_attuale !== "degraded", titolo: `${nome}: ${nomeStato(i.stato_attuale)}`, chi: serve,
      quando: i.ultimo_controllo ? { testo: "Controllato", data: i.ultimo_controllo } : undefined,
      rimedio: spiegazione ? `${spiegazione.motivo} ${spiegazione.rimedio}` : "Apri i dettagli tecnici e, se resta così, copiali per l’assistenza.",
      tecnico: [i.ultimo_errore, `${i.errori_7g} controlli falliti su ${i.controlli_7g} in 7 giorni`, i.integrazione].filter(Boolean).join(" · "),
      vai: { testo: "Apri integrazioni", to: "/admin/impostazioni/integrazioni" },
    });
  }
  const fermi = integrazioni.filter((i) => i.controllo_fermo && isSana(i.stato_attuale));
  if (fermi.length) {
    guasti.push({
      id: "controlli-fermi", grave: false, titolo: fermi.length === 1 ? `${servizio(fermi[0].integrazione).nome} non viene controllato` : `${fermi.length} servizi non vengono controllati`,
      chi: "Nessuno adesso: se smettessero di funzionare, qui non si vedrebbe",
      rimedio: "Il controllo gira due volte al giorno: se resta fermo, guarda i lavori automatici.",
      tecnico: fermi.map((i) => servizio(i.integrazione).nome).join(", "), vai: { testo: "Apri lavori automatici", to: "/admin/salute?tab=job" },
    });
  }
  for (const c of caselle.filter((riga) => riga.giorni_ferma !== null)) {
    guasti.push({
      id: "casella-" + c.id, grave: false, titolo: `La casella ${c.casella} non è più collegata`, chi: [c.persona, c.azienda].filter(Boolean).join(", ") || "Chi l’ha collegata",
      quando: c.ultimo_scambio ? { testo: "Ferma dal", data: c.ultimo_scambio } : undefined,
      rimedio: `${c.provider === "imap" ? "Il server rifiuta la password." : "L’autorizzazione è scaduta o è stata tolta."} Deve ricollegarla dal suo profilo: ha già ricevuto l’avviso.`,
      tecnico: c.ultimo_errore || undefined,
    });
  }
  for (const w of webhook.filter((riga) => riga.in_pausa_dal)) {
    guasti.push({
      id: "webhook-" + w.id, grave: false, titolo: `Il webhook «${w.nome ?? "senza nome"}» è in pausa`, chi: w.ambito === "azienda" ? (w.azienda ?? "Un’azienda") : "La piattaforma",
      quando: { testo: "In pausa dal", data: w.in_pausa_dal! },
      rimedio: "L’indirizzo che riceve i dati non risponde: chi lo gestisce deve sistemarlo e poi riattivare il webhook.",
      tecnico: w.fallimenti_consecutivi ? `${w.fallimenti_consecutivi} consegne fallite di fila` : undefined,
    });
  }
  return guasti.sort((a, b) => Number(b.grave) - Number(a.grave));
}

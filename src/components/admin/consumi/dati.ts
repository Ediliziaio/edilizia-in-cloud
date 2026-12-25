import { z } from "zod";
import { CAUSE, causaEmail, flussiEmail, servizioEmail } from "@/components/admin/platform-health/email";
import { messaggioLeggibile } from "@/components/admin/platform-health/data";

const n = z.number();
const riga = z.object({
  company_id: z.string().nullable(), azienda: z.string(), piattaforma: z.boolean(),
  ai_richieste: n, ai_interne: n, ai_errori: n, ai_costo: n, ai_costo_prima: n, ai_portafoglio: n, ai_omaggio: n,
  render_costo: n, render_costo_prima: n, email_costo: n, email_costo_prima: n,
  email: n, email_fallite: n, render: n, passaggi: n, passaggi_errori: n, api: n, api_errori: n,
  ultima: z.string().nullable(),
});
const testo = z.string().nullable();
const credito = z.object({
  company_id: z.string(), azienda: z.string(), portafoglio: n, omaggio: n, soglia: n, debito: n,
  fermata: z.boolean(), usata: z.boolean(), bloccate: n, bloccate_ancora: z.boolean(),
});
export type Credito = z.infer<typeof credito>;
export const schemaRiepilogo = z.object({
  dal: z.string(), al: z.string(), giorni: n,
  righe: z.array(riga),
  interni: z.object({ richieste: n, errori: n, costo: n, costo_prima: n, ultima: z.string().nullable() }),
  crediti: z.array(credito),
  /** Email non partite dopo l’ultimo invio riuscito di ogni servizio. */
  posta: z.array(z.object({ provider: testo, stream: testo, sent_at: z.string(), company_id: testo, error_message: testo })),
});
export const schemaDettaglio = z.object({
  compiti: z.array(z.object({ compito: z.string(), etichetta: z.string().nullable(), richieste: n, errori: n, costo: n, prezzo: n })),
  problemi: z.array(z.object({ fonte: z.string(), dove: z.string(), motivo: z.string(), volte: n, ultimo: z.string() })),
});

export const schemaAndamento = z.object({
  dal: z.string(), al: z.string(), momenti: z.array(z.string()),
  valori: z.array(z.object({ company_id: z.string().nullable(), momento: z.string(), costo: n, portafoglio: n, omaggio: n, render: n, email: n })),
});
export type Andamento = z.infer<typeof schemaAndamento>;

export type Azienda = z.infer<typeof riga>;
export type Riepilogo = z.infer<typeof schemaRiepilogo>;

export const periodi = { 1: "Ultime 24 ore", 7: "Ultimi 7 giorni", 30: "Ultimi 30 giorni" } as const;
export const ordini = { costo: "Costo", credito: "Credito basso", resta: "Resta a noi", portafoglio: "Portafoglio", omaggio: "Omaggio", email: "Email", problemi: "Problemi", nome: "Nome" } as const;
export type Ordine = keyof typeof ordini;

export const chiaveSpazio = ["admin-monitoraggio-spazio"];
export const chiaveBanche = ["admin-consumo-distyra"];
export const nomeInterno = "Uso interno e senza azienda";

/** L’azienda della piattaforma siamo noi: quello che scala non è di un cliente. */
export const eCliente = (r: Azienda) => !!r.company_id && !r.piattaforma;
export const problemi = (r: Azienda) => r.ai_errori + r.email_fallite + r.passaggi_errori + r.api_errori;
/** Quanto paghiamo ai fornitori: AI, render ed email. */
export const costo = (r: Azienda) => r.ai_costo + r.render_costo + r.email_costo;
export const costoPrima = (r: Azienda) => r.ai_costo_prima + r.render_costo_prima + r.email_costo_prima;
/** Solo AI: i render si pagano coi crediti render, non dal portafoglio. Quello che esce dal portafoglio meno quello che paghiamo ai fornitori. */
export const resta = (r: Azienda) => r.ai_portafoglio - r.ai_costo;

/**
 * Quanto ci resta di un'azienda in un mese: canone più portafoglio meno costo di AI ed email. I render restano fuori
 * dai due lati (si pagano con i loro crediti). Vuoto se il canone non è stato letto.
 */
export const guadagno = (r: Azienda, canoni?: ReadonlyMap<string, number>) => {
  const canone = r.company_id && eCliente(r) ? canoni?.get(r.company_id) : undefined;
  return canone == null ? null : canone + r.ai_portafoglio - r.ai_costo - r.email_costo;
};

export const disponibile = (c: Credito) => c.portafoglio + c.omaggio;
/** Un lavoro si ferma anche con pochi centesimi, se ne servono di più: conta se da allora è stato pagato altro. */
export const creditoFinito = (c: Credito) =>
  c.usata && (disponibile(c) <= 0 || c.fermata || (c.bloccate_ancora && disponibile(c) < c.soglia));

export interface Avviso { chiave: string; grave: boolean; chi: string; testo: string; dove: string }

/** Solo quello che chiede di fare qualcosa adesso; prima ciò che è fermo. */
export function avvisi(dati: Riepilogo): Avviso[] {
  const interna = rigaInterna(dati);
  const righe = [...dati.righe.filter((r) => r.company_id), ...(interna ? [interna] : [])];
  const lista: (Avviso & { peso: number })[] = [];
  const fermi = flussiEmail({
    falliti: dati.posta.map((r) => ({
      provider: r.provider ?? null, stream: r.stream ?? null, sent_at: r.sent_at, company_id: r.company_id ?? null, error_message: r.error_message ?? null, recipient: "",
    })), riusciti: [], precedenti: [], vecchi: [],
    totaleFalliti: 0, totaleRiusciti: 0, incompleto: false, al: dati.al,
  }).filter((f) => f.stato === "fermo");
  for (const f of fermi) {
    const servizio = servizioEmail(f.provider).nome;
    if (lista.some((a) => a.chi === "Email · " + servizio)) continue;
    lista.push({ chiave: "email|" + f.provider, grave: true, peso: 1e9, chi: "Email · " + servizio, testo: "Invii fermi. " + CAUSE[f.causa].causa, dove: "/admin/salute?tab=email" });
  }
  for (const c of dati.crediti) {
    const dove = "/admin/aziende/" + c.company_id + "?tab=billing";
    const resto = c.debito > 0 ? " Da saldare " + euro(c.debito) + "." : "";
    if (creditoFinito(c)) lista.push({
      chiave: "credito|" + c.company_id, grave: true, peso: 1e6 + c.bloccate, chi: c.azienda, dove,
      testo: (c.fermata && disponibile(c) > 0 ? "AI bloccata" : "Credito AI finito")
        + (c.bloccate ? ": almeno " + conta(c.bloccate) + (c.bloccate === 1 ? " lavoro non partito" : " lavori non partiti") + " in 30 giorni." : ".") + resto,
    });
    else if (c.usata && disponibile(c) < c.soglia) lista.push({
      chiave: "basso|" + c.company_id, grave: false, peso: 1e3 - disponibile(c), chi: c.azienda, dove,
      testo: "Credito AI quasi finito: restano " + euro(disponibile(c)) + "." + resto,
    });
  }
  for (const r of righe) {
    const dove = r.company_id ? "/admin/aziende/" + r.company_id + "?tab=economia" : "?cerca=" + encodeURIComponent("Uso interno");
    const adesso = costo(r), prima = costoPrima(r);
    if (prima > 0 && adesso >= 2 * prima && adesso - prima >= 1) lista.push({
      chiave: "spesa|" + r.company_id, grave: false, peso: adesso - prima, chi: r.azienda, dove,
      testo: "Costo salito da " + euro(prima) + " a " + euro(adesso) + ".",
    });
  }
  return lista.sort((a, b) => b.peso - a.peso);
}

/** Unisce le spese interne della piattaforma all'eventuale riga senza azienda. */
export function rigaInterna({ righe, interni }: Riepilogo): Azienda | null {
  const senza = righe.find((r) => r.company_id === null);
  const base: Azienda = senza ?? {
    company_id: null, azienda: nomeInterno, piattaforma: true, ai_richieste: 0, ai_interne: 0, ai_errori: 0, ai_costo: 0, ai_costo_prima: 0,
    ai_portafoglio: 0, ai_omaggio: 0, render_costo: 0, render_costo_prima: 0, email_costo: 0, email_costo_prima: 0, email: 0, email_fallite: 0, render: 0, passaggi: 0, passaggi_errori: 0, api: 0, api_errori: 0, ultima: null,
  };
  const unita: Azienda = {
    ...base, azienda: nomeInterno,
    ai_richieste: base.ai_richieste + interni.richieste,
    ai_errori: base.ai_errori + interni.errori,
    ultima: [base.ultima, interni.ultima].reduce((a, b) => (!a || (b && Date.parse(b) > Date.parse(a)) ? b : a)),
    ai_costo: base.ai_costo + interni.costo,
    ai_costo_prima: base.ai_costo_prima + interni.costo_prima,
  };
  const qualcosa = [unita.ai_richieste, unita.ai_interne, costo(unita), costoPrima(unita), unita.email, unita.render, unita.passaggi, unita.api, problemi(unita)];
  return qualcosa.some((v) => v !== 0) ? unita : null;
}

export function somme(righe: Azienda[]) {
  const somma = (leggi: (r: Azienda) => number) => righe.reduce((totale, r) => totale + leggi(r), 0);
  return {
    costo: somma(costo), prima: somma(costoPrima), ai: somma((r) => r.ai_costo), costoRender: somma((r) => r.render_costo), costoEmail: somma((r) => r.email_costo),
    portafoglio: somma((r) => (eCliente(r) ? r.ai_portafoglio : 0)), omaggio: somma((r) => (eCliente(r) ? r.ai_omaggio : 0)),
    richieste: somma((r) => r.ai_richieste), email: somma((r) => r.email), render: somma((r) => r.render),
    passaggi: somma((r) => r.passaggi), problemi: somma(problemi),
  };
}

/** Un valore per ogni giorno (o ora) del periodo, anche a zero, per le sole aziende indicate. */
export function serieAndamento({ momenti, valori }: Andamento, righe: Azienda[]) {
  const scelte = new Map(righe.map((r) => [r.company_id, eCliente(r)]));
  const serie = momenti.map((momento) => ({ momento, costo: 0, ai: 0, render: 0, email: 0, portafoglio: 0, omaggio: 0 }));
  const posto = new Map(serie.map((s) => [Date.parse(s.momento), s]));
  for (const v of valori) {
    const id = v.company_id ?? null;
    const s = posto.get(Date.parse(v.momento));
    if (!s || !scelte.has(id)) continue;
    s.ai += v.costo; s.render += v.render; s.email += v.email;
    s.costo += v.costo + v.render + v.email;
    if (scelte.get(id)) { s.portafoglio += v.portafoglio; s.omaggio += v.omaggio; }
  }
  return serie;
}

export function filtraOrdina(righe: Azienda[], cerca: string, ordine: Ordine, crediti: Credito[] = []) {
  const termine = cerca.trim().toLocaleLowerCase("it");
  const valore: Record<Exclude<Ordine, "nome">, (r: Azienda) => number> = {
    costo, portafoglio: (r) => (eCliente(r) ? r.ai_portafoglio : 0), omaggio: (r) => (eCliente(r) ? r.ai_omaggio : 0),
    // Dal più basso; chi non ha un credito va in fondo.
    credito: (r) => { const c = crediti.find((x) => x.company_id === r.company_id); return c ? -disponibile(c) : -Number.MAX_VALUE; }, resta: (r) => (eCliente(r) ? -resta(r) : -Number.MAX_VALUE),
    email: (r) => r.email, problemi,
  };
  return righe
    .filter((r) => r.azienda.toLocaleLowerCase("it").includes(termine))
    .sort((a, b) => (ordine === "nome" ? 0 : valore[ordine](b) - valore[ordine](a)) || a.azienda.localeCompare(b.azienda, "it"));
}

const formatoEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions);
export const euro = (v: number) => (v > 0 && v < 0.005 ? "< " + formatoEuro.format(0.01) : formatoEuro.format(v));
export const conta = (v: number) => v.toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions);
export const momento = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

const formatoPeso = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
export function peso(byte: number | null) {
  if (byte === null) return "—";
  const i = Math.min(4, Math.floor(Math.log10(Math.max(1, Math.abs(byte))) / 3));
  return formatoPeso.format(byte / 1000 ** i) + " " + ["B", "KB", "MB", "GB", "TB"][i];
}

const compiti: Record<string, string> = {
  persona_silvio: "Silvio, assistente",
  persona_silvio_lettura: "Silvio, ricerca dei dati",
  silvio_admin_chat: "Silvio del pannello piattaforma",
  preventivo_genera: "Creazione dei preventivi",
  bot_operativo_titolare: "Assistente WhatsApp del titolare",
  bot_operativo_operaio: "Assistente WhatsApp degli operai",
  lead_qualificazione: "Valutazione dei nuovi contatti",
  lead_score: "Punteggio dei contatti",
  planimetria_genera: "Disegno delle planimetrie",
  pdf_vision_extract: "Lettura di PDF",
  computo_extract: "Lettura dei computi metrici",
  documento_pos: "Piano di sicurezza (POS)",
  ddt_ocr: "Lettura delle bolle (DDT)",
  fattura_classify: "Classificazione delle fatture",
  fattura_ricevuta_ocr: "Lettura delle fatture ricevute",
  email_opportunita: "Opportunità trovate nelle email",
  email_triage: "Smistamento delle email",
  email_estrai_allegato: "Lettura degli allegati email",
  email_ai_l3_batch: "Analisi di molte email insieme",
  email_embedding: "Ricerca nelle email",
  text_summarize: "Riassunti",
  audio_transcription: "Trascrizione dei vocali",
};
export const nomeCompito = (chiave: string, etichetta: string | null = null) => compiti[chiave] ?? etichetta ?? chiave.replace(/_/g, " ");

type Problema = z.infer<typeof schemaDettaglio>["problemi"][number];
const fonti: Record<string, string> = { ai: "AI", automazioni: "Automazione", api: "API", email: "Email" };
const motiviAi: [RegExp, string][] = [
  [/insufficient_balance|saldo .*insufficiente/i, "Credito AI dell’azienda esaurito"],
  [/timed? ?out|timeout|aborted/i, "Il fornitore AI non ha risposto in tempo"],
  [/empty content/i, "Il fornitore AI ha dato una risposta vuota"],
  [/\b402\b|insufficient credits/i, "Credito della piattaforma presso il fornitore AI esaurito"],
  [/\b429\b|rate.?limit/i, "Troppe richieste insieme al fornitore AI"],
  [/(openrouter|http|status|error)[ :]*(400|5\d\d)\b|provider returned/i, "Il fornitore AI ha rifiutato o interrotto la richiesta"],
];
const codiciApi: Record<string, string> = {
  400: "Richiesta scritta male", 401: "Chiave non valida", 403: "Permesso mancante", 404: "Dato non trovato", 409: "Dato già presente", 422: "Dati inviati non validi", 429: "Troppe richieste",
};

function motivoChiaro({ fonte, motivo }: Problema) {
  if (fonte === "email") {
    const causa = causaEmail(motivo);
    if (causa !== "altro") return CAUSE[causa].causa;
  }
  if (fonte === "ai") {
    const noto = motiviAi.find(([segno]) => segno.test(motivo));
    if (noto) return noto[1];
  }
  if (fonte === "api") {
    const codice = motivo.replace(/\D/g, "");
    const spiega = codiciApi[codice] ?? (codice.startsWith("5") ? "Errore nostro" : null);
    if (spiega) return spiega + " (" + codice + ")";
  }
  return messaggioLeggibile(motivo, null);
}

/** Mette in parole semplici e unisce i messaggi che dicono la stessa cosa. */
export function problemiChiari({ compiti: usati, problemi: righe }: z.infer<typeof schemaDettaglio>) {
  const uniti = new Map<string, { chiave: string; dove: string; motivo: string; volte: number; ultimo: string }>();
  for (const p of righe) {
    const nome = p.fonte === "ai" ? nomeCompito(p.dove, usati.find((c) => c.compito === p.dove)?.etichetta)
      : p.fonte === "email" ? servizioEmail(p.dove || null).nome : p.dove;
    const dove = (fonti[p.fonte] ?? p.fonte) + " · " + nome;
    const motivo = motivoChiaro(p);
    const chiave = dove + "|" + motivo;
    const prima = uniti.get(chiave);
    uniti.set(chiave, {
      chiave, dove, motivo, volte: (prima?.volte ?? 0) + p.volte,
      ultimo: prima && Date.parse(prima.ultimo) > Date.parse(p.ultimo) ? prima.ultimo : p.ultimo,
    });
  }
  return [...uniti.values()].sort((a, b) => b.volte - a.volte);
}

/** Tolto il bottone «Azzera», chi usa la tastiera riparte dalla ricerca. */
export const tornaAllaRicerca = () => document.querySelector<HTMLInputElement>('input[type="search"][aria-label="Cerca azienda"]')?.focus();

import { describe, expect, it } from "vitest";
import { frequenzaInParole, partenzaPrecedente, partenzaSuccessiva } from "@/components/admin/platform-health/pianificazione";
import { messaggioLeggibile, statoJob, type JobRiga, type RigaErrore, type Salute } from "@/components/admin/platform-health/data";
import { trovaProblemi } from "@/components/admin/platform-health/problemi";
import { causaEmail, messaggioEmail, riepilogoEmail, type InvioFallito, type InvioRiuscito, type LetturaEmail } from "@/components/admin/platform-health/email";

const ORA = "2026-12-22T09:00:00Z"; // martedì
const adesso = Date.parse(ORA);
const job = (dati: Partial<JobRiga>): JobRiga => ({ job: "prova", schedule: "*/5 * * * *", attivo: true, esecuzioni: 288, falliti: 0, ultima: "2026-12-22T08:55:00Z", ultimo_esito: "succeeded", ...dati });
const salute = (dati: Partial<Salute> = {}): Salute => ({
  riepilogo: { job_totali: 1, job_attivi: 1, job_con_errori: 0, funzioni_strumentate: 1, funzioni_totali_stimate: 515, errori_edge_24h: 0, aziende_attive_24h: 0,
    trial_scaduti_da_gestire: 0, insoluti_aperti: 0, aziende_cancellate_in_attesa: 0, disponibilita_24h_pct: 100, segreti_cron_in_chiaro: 0 },
  job: [job({})], job_falliti: [], funzioni: [],
  battito: { stato: { ultimo_esito: "ok", ultimo_controllo: "2026-12-22T08:58:00Z", ultima_durata_ms: null, falliti_di_fila: 0, controlli_24h: 719, falliti_24h: 0, disponibilita_24h_pct: 100 }, interruzioni: [] },
  calcolato_il: ORA, ...dati,
});
const errore = (dati: Partial<RigaErrore>): RigaErrore => ({ origine: "edge", id: "1", avvenuto_il: "2026-12-22T08:59:02Z", componente: "elastic-email-esiti", messaggio: "HTTP 502", codice: 502,
  azienda_nome: null, gravita: "grave", categoria: "errore_tecnico", numero_eventi: 96, primo_evento: "2026-12-21T06:59:06Z", ...dati });
const elastic = { funzione: "elastic-email-esiti", chiamate: 96, errori: 96, latenza_media_ms: 900, latenza_max_ms: 2000, ultima: "2026-12-22T08:59:02Z" };

describe("pianificazioni", () => {
  it("trova la partenza prima e dopo, anche con giorni e mesi", () => {
    expect(partenzaPrecedente("15 3 * * 0", adesso)?.toISOString()).toBe("2026-12-20T03:15:00.000Z");
    expect(partenzaSuccessiva("8 5 1 * *", adesso)?.toISOString()).toBe("2027-01-01T05:08:00.000Z");
    expect(partenzaPrecedente("4-59/15 * * * *", adesso)?.toISOString()).toBe("2026-12-22T08:49:00.000Z");
    expect(partenzaSuccessiva("0 0 13 * 5", adesso)?.toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(partenzaPrecedente("30 seconds", adesso)).toBeNull();
    expect(partenzaPrecedente("61 * * * *", adesso)).toBeNull();
  });
  it("le racconta in italiano e con l'ora italiana", () => {
    const casi: Record<string, string> = { "* * * * *": "Ogni minuto", "2-59/5 * * * *": "Ogni 5 minuti", "7,22,37,52 * * * *": "Ogni 15 minuti", "7 * * * *": "Ogni ora", "5 */6 * * *": "Ogni 6 ore",
      "20 4 * * *": "Ogni giorno alle 05:20", "15 3 * * 0": "Ogni domenica alle 04:15", "5 8 1 * *": "Il giorno 1 di ogni mese alle 09:05", "0 5,6,16,17 * * *": "4 volte al giorno", "30 seconds": "30 seconds" };
    for (const [schedule, atteso] of Object.entries(casi)) expect(frequenzaInParole(schedule, adesso)).toBe(atteso);
  });
});

describe("stato dei lavori automatici", () => {
  it("un lavoro che doveva partire e non è partito non è «in attesa»", () => {
    expect(statoJob(job({ schedule: "20 5 * * *", esecuzioni: 0, ultima: null, ultimo_esito: null }), undefined, ORA)).toBe("fermi");
    expect(statoJob(job({ schedule: "15 3 * * 0", esecuzioni: 0, ultima: null, ultimo_esito: null }), undefined, ORA)).toBe("senza-esecuzioni");
    expect(statoJob(job({ ultima: "2026-12-22T06:00:00Z" }), undefined, ORA)).toBe("fermi");
    expect(statoJob(job({}), undefined, ORA)).toBe("regolari");
    expect(statoJob(job({ attivo: false, ultima: null }), undefined, ORA)).toBe("disattivati");
  });
});

describe("problemi rilevati", () => {
  it("con tutto regolare non inventa niente", () => expect(trovaProblemi({ salute: salute() })).toEqual([]));

  it("se non parte nessun lavoro lo dice una volta sola, come urgente", () => {
    const fermi = [job({ job: "a", esecuzioni: 0, ultima: null }), job({ job: "b", esecuzioni: 0, ultima: null }), job({ job: "c", schedule: "15 3 * * 0", esecuzioni: 0, ultima: null })];
    expect(trovaProblemi({ salute: salute({ job: fermi }) }).map((p) => [p.id, p.gravita])).toEqual([["job-tutti-fermi", "urgente"]]);
  });

  it("una funzione che fallisce sempre emerge, col motivo preso dai lavori automatici e senza doppioni", () => {
    const cron = errore({ origine: "cron", componente: "chiamata pianificata", numero_eventi: 104, messaggio: '{"ok":false,"errore":"email_esiti_registra: Source email execution revoked","dal":"2026-11-26"}' });
    const trovati = trovaProblemi({ salute: salute({ funzioni: [elastic] }), segnalazioni: [errore({}), cron] });
    expect(trovati).toHaveLength(1);
    expect(trovati[0]).toMatchObject({ id: "funzione-elastic-email-esiti", gravita: "da-sistemare", dal: "2026-12-21T06:59:06Z", causa: "Probabile motivo: email_esiti_registra: Source email execution revoked" });
  });

  it("una funzione che si è ripresa, o con errori sporadici, non è un problema aperto", () => {
    expect(trovaProblemi({ salute: salute({ funzioni: [{ ...elastic, ultima: ORA }] }), segnalazioni: [errore({})] })).toEqual([]);
    expect(trovaProblemi({ salute: salute({ funzioni: [{ ...elastic, errori: 3 }] }), segnalazioni: [errore({ numero_eventi: 3 })] })).toEqual([]);
  });

  it("il credito AI finito è il primo problema e la sonda non lo ripete", () => {
    const sonda = { ...elastic, funzione: "openrouter-sonda", errori: 186, chiamate: 288 };
    const trovati = trovaProblemi({
      salute: salute({ funzioni: [elastic, sonda] }), segnalazioni: [errore({}), errore({ componente: "openrouter-sonda", codice: 402 })],
      allarmi: [{ provider: "openrouter", motivo: "credito_esaurito", aperto_il: "2026-12-21T17:35:04Z", ultima_vista: ORA, conteggio: 190, funzioni: { sonda: 186, lead_qualificazione: 2, fattura_ricevuta_ocr: 2 } }],
    });
    expect(trovati.map((p) => p.id)).toEqual(["ai-openrouter-credito_esaurito", "funzione-elastic-email-esiti"]);
    expect(trovati[0]).toMatchObject({ gravita: "urgente", titolo: "Credito OpenRouter esaurito" });
    expect(trovati[0].effetto).toContain("4 richieste vere");
  });

  it("la sonda che non risponde o che è ferma non resta verde", () => {
    const stato = salute().battito!.stato!;
    expect(trovaProblemi({ salute: salute({ battito: { stato: { ...stato, ultimo_controllo: "2026-12-22T07:00:00Z" }, interruzioni: [] } }) })[0].id).toBe("sonda-ferma");
    expect(trovaProblemi({ salute: salute({ battito: { stato: { ...stato, ultimo_esito: "fallito", falliti_di_fila: 3 }, interruzioni: [] } }) })[0]).toMatchObject({ id: "sonda", gravita: "urgente" });
  });

  it("distingue una schermata rotta da una pagina aperta durante un aggiornamento", () => {
    const trovati = trovaProblemi({ salute: salute(), schermate: [
      errore({ origine: "schermata", id: "x", componente: "/azienda/impostazioni/persone", messaggio: "TypeError: x is not a function", codice: null, numero_eventi: 2 }),
      errore({ origine: "schermata", id: "y", componente: "/azienda/attivita", messaggio: "TypeError: Failed to fetch dynamically imported module: https://x", codice: null, numero_eventi: 1 }),
    ] });
    expect(trovati.map((p) => p.gravita)).toEqual(["da-sistemare", "da-osservare"]);
  });
});

it("spiega i messaggi tecnici", () => {
  expect(messaggioLeggibile("HTTP 502", 502)).toBe("Errore 502: errore di un servizio collegato");
  expect(messaggioLeggibile('{"error":"Credito \\"X\\" finito"}', 402)).toBe('Credito "X" finito');
  expect(messaggioLeggibile("Connessione interrotta", 503)).toBe("Connessione interrotta");
  expect(messaggioLeggibile(null, null)).toBe("Nessun dettaglio registrato");
});

describe("email che non partono", () => {
  const SCADUTO = '{"Error":"Your plan expired. Renew your account\'s plan to continue sending email.","MessageID":"plan_expired_for_campaign"}';
  const ko = (dati: Partial<InvioFallito> = {}): InvioFallito => ({ provider: "elastic_email", stream: "marketing", sent_at: "2026-12-22T08:00:00Z",
    error_message: SCADUTO, company_id: "a", recipient: "uno@example.it", ...dati });
  const ok = (dati: Partial<InvioRiuscito> = {}): InvioRiuscito => ({ provider: "elastic_email", stream: "marketing", sent_at: "2026-12-22T07:00:00Z", ...dati });
  const lettura = (falliti: InvioFallito[], riusciti: InvioRiuscito[] = [], altro: Partial<LetturaEmail> = {}): LetturaEmail =>
    ({ falliti, riusciti, precedenti: [], vecchi: [], incompleto: false, totaleFalliti: falliti.length, totaleRiusciti: riusciti.length, al: ORA, ...altro });
  const problemi = (email?: LetturaEmail) => trovaProblemi({ salute: salute(), email });
  const tanti = (n: number, dati: Partial<InvioFallito> = {}) => Array.from({ length: n }, (_, i) => ko({
    recipient: i + "@example.it", sent_at: new Date(Date.parse("2026-12-22T08:00:00Z") + i * 480_000).toISOString(), ...dati }));

  it("riconosce ogni causa", () => {
    const casi: Array<[string | null, string]> = [
      [SCADUTO, "piano"],
      ['{"Error":"Not enough credit to send this email"}', "credito-servizio"],
      ['{"statusCode":401,"message":"API key is invalid"}', "chiave"],
      ["535 5.7.8 Authentication failed", "chiave"],
      ['{"message":"The example.it domain is not verified."}', "dominio"],
      ['{"Error":"From email address noreply@example.it not allowed"}', "dominio"],
      ['{"name":"daily_quota_exceeded","message":"You have reached your daily email sending quota."}', "quota"],
      ["Your account has been suspended", "account"],
      ["Maximum credits exceeded", "credito-servizio"],
      ["429 Too Many Requests", "limite"],
      ["Destinatario in suppression list (hard_bounce)", "indirizzo"],
      ["Indirizzo email non valido", "indirizzo"],
      ["550 5.1.1 casella inesistente", "indirizzo"],
      ["Insufficient credits: deductEmailCredits failed: Crediti email insufficienti: saldo 0.0000 EUR", "azienda-credito"],
      ["Connection timeout", "altro"],
      [null, "altro"],
    ];
    for (const [messaggio, causa] of casi) expect([messaggio, causaEmail(messaggio)]).toEqual([messaggio, causa]);
  });

  it("guasto in corso: urgente, con causa, quantità, da quando e link", () => {
    const [p] = problemi(lettura([ko(), ko({ recipient: "due@example.it", sent_at: "2026-12-22T08:30:00Z" })], [ok()]));
    expect(p).toMatchObject({ gravita: "urgente", area: "email", titolo: "Le email di marketing con Elastic non partono", volte: 2,
      dal: "2026-12-22T08:00:00Z", causa: "Il piano del servizio email è scaduto.", link: { testo: "Apri Elastic" }, vai: { tab: "email" } });
    expect(p.effetto).toContain("2 email a 2 persone");
    expect(JSON.stringify(p)).not.toContain("@example.it");
  });

  it("guasto più vecchio del periodo, senza tentativi: resta urgente e non inventa conteggi", () => {
    const vecchi = [ko({ sent_at: "2026-12-10T08:00:00Z" })];
    const [p] = problemi(lettura([], [], { vecchi, precedenti: [ok({ sent_at: "2026-12-05T07:00:00Z" })] }));
    expect(p).toMatchObject({ gravita: "urgente", titolo: "Le email di marketing con Elastic non partono" });
    expect(p.effetto).toMatch(/^Non risultano invii riusciti dal 5 dic · .*; nelle ultime 48 ore nessuno ha provato a spedire\.$/);
    expect([p.volte, p.dal]).toEqual([undefined, undefined]);
    expect(riepilogoEmail(lettura([], [], { vecchi })).fallite).toBe(0);
  });

  it("i guasti vecchi non si sommano a quelli delle 48 ore", () => {
    const [p] = problemi(lettura([ko()], [], { vecchi: [ko({ sent_at: "2026-12-10T08:00:00Z" })] }));
    expect(p).toMatchObject({ volte: 1 });
    expect(p.effetto).toContain("1 email a 1 persona nelle ultime 48 ore");
  });

  it("ripartito: causa al passato e nessun bottone verso il servizio", () => {
    const [p] = problemi(lettura([ko()], [ok({ sent_at: "2026-12-22T08:30:00Z" })]));
    expect(p.causa).toBe("Causa: piano scaduto.");
    expect(p.link).toBeUndefined();
  });

  it("il resto che parte non nasconde il marketing fermo", () => {
    const trovati = problemi(lettura([ko()], [ok({ stream: "transactional", sent_at: "2026-12-22T08:50:00Z" })]));
    expect(trovati.map((p) => p.gravita)).toEqual(["urgente"]);
  });

  it("guasto rientrato: non è più urgente", () => {
    const trovati = problemi(lettura(tanti(8), [ok({ sent_at: "2026-12-22T08:58:00Z" })]));
    expect(trovati).toHaveLength(1);
    expect(trovati[0]).toMatchObject({ gravita: "da-osservare", titolo: "Le email di marketing con Elastic sono ripartite", volte: 8 });
  });

  it("errori qualsiasi fermano il servizio solo dal quinto di fila", () => {
    const errore = { error_message: "Internal server error" };
    expect(problemi(lettura(tanti(4, errore), [ok()]))).toEqual([]);
    expect(problemi(lettura(tanti(5, { ...errore, sent_at: "2026-12-22T08:00:00Z" }), [ok()]))[0]).toMatchObject({ gravita: "da-osservare" });
    expect(problemi(lettura(tanti(5, errore), [ok()]))[0]).toMatchObject({ gravita: "urgente" });
  });

  it("solo indirizzi errati: nessun problema, anche se sono tanti", () => {
    expect(problemi(lettura(tanti(50, { error_message: "Destinatario in suppression list (hard_bounce)" })))).toEqual([]);
  });

  it("azienda senza credito: solo da osservare", () => {
    const trovati = problemi(lettura(tanti(30, { error_message: "Insufficient credits: Crediti email insufficienti" })));
    expect(trovati.map((p) => [p.id, p.gravita])).toEqual([["email-azienda-credito", "da-osservare"]]);
  });

  it("la casella di una sola azienda con la password sbagliata non ferma la piattaforma", () => {
    const guasti = tanti(9, { provider: "smtp", error_message: "535 Authentication failed" });
    expect(problemi(lettura(guasti)).map((p) => p.gravita)).toEqual(["da-osservare"]);
    expect(problemi(lettura([...guasti, ko({ provider: "smtp", company_id: "b", error_message: "535 Authentication failed" })]))[0].gravita).toBe("urgente");
  });

  it("lettura fallita: nessun dato, nessun problema inventato", () => expect(problemi(undefined)).toEqual([]));

  it("riassume per servizio e causa, contando le persone una volta e usando i totali veri", () => {
    const r = riepilogoEmail(lettura([ko(), ko({ recipient: "UNO@example.it" })], [ok()], { totaleRiusciti: 4000 }));
    expect(r).toMatchObject({ partite: 4000, fallite: 2, troncato: true, vuoto: false });
    expect(r.servizi[0]).toMatchObject({ provider: "elastic_email", partite: 1, fallite: 2, stato: "fermo" });
    expect(r.cause[0]).toMatchObject({ causa: "piano", volte: 2, persone: 1 });
    expect(riepilogoEmail(lettura([])).vuoto).toBe(true);
  });

  it("nel messaggio del servizio non restano indirizzi in chiaro", () => {
    expect(messaggioEmail('{"Error":"From email address noreply@example.it not allowed"}')).toBe("From email address …@example.it not allowed");
  });
});

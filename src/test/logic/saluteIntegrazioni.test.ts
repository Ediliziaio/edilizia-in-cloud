/**
 * La salute delle integrazioni deve dire il vero (20/09/2026).
 *
 * Due controlli mentivano da mesi:
 *   · Cloudflare «HTTP 403» a ogni giro, mai verde: si interrogava una risorsa
 *     per cui il token non ha (e non deve avere) il permesso. Un'email di
 *     allarme al giorno per un guasto che non c'era.
 *   · Email marketing verde con il piano Elastic Email scaduto dal 25/07: la
 *     sonda manda un corpo vuoto e prende per buono il 400 di validazione,
 *     mentre 177 notifiche in venti giorni uscivano dal canale di riserva.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  erroreProviderLeggibile,
  erroreProviderPiuFresco,
  esitoCloudflare,
  esitoEmailConProve,
  esitoPostaUscita,
  type CodaPostaUscita,
  type EsitoSalute,
  type ProveInvii,
  type RispostaCloudflare,
} from "../../../supabase/functions/_shared/saluteIntegrazioni";

const ROOT = join(__dirname, "../../..");
const attivo: RispostaCloudflare = { http: 200, success: true, statoToken: "active" };
const rifiutato: RispostaCloudflare = { http: 401, success: false, statoToken: null };
const pagineOk: RispostaCloudflare = { http: 200, success: true };

describe("Cloudflare: il token è valido, e fa il suo mestiere?", () => {
  it("token attivo e domini di Pages leggibili → sano", () => {
    expect(esitoCloudflare({ verificaUtente: attivo, pages: pagineOk, progetto: "edilizia-in-cloud" }))
      .toEqual({ status: "healthy", error: null });
  });

  it("un token dell'account non passa da /user/tokens/verify ma da quello dell'account", () => {
    const esito = esitoCloudflare({ verificaUtente: rifiutato, verificaAccount: attivo, pages: pagineOk, progetto: "p" });
    expect(esito.status).toBe("healthy");
  });

  it("token rifiutato ovunque → giù, e dice di rigenerarlo", () => {
    const esito = esitoCloudflare({ verificaUtente: rifiutato, verificaAccount: { http: 403 }, pages: { http: 403 }, progetto: "p" });
    expect(esito.status).toBe("down");
    expect(esito.error).toMatch(/non è valido \(HTTP 401\).*rigenerato/);
  });

  it("token scaduto o disattivato → giù, con lo stato che dà Cloudflare", () => {
    const esito = esitoCloudflare({ verificaUtente: { http: 200, success: true, statoToken: "expired" }, pages: null, progetto: "p" });
    expect(esito.status).toBe("down");
    expect(esito.error).toContain("«expired»");
  });

  it("token buono ma senza il permesso su Pages → degradato, e dice cosa non si può fare", () => {
    const esito = esitoCloudflare({ verificaUtente: attivo, pages: { http: 403, success: false }, progetto: "p" });
    expect(esito.status).toBe("degraded");
    expect(esito.error).toMatch(/Token valido.*permesso «Cloudflare Pages».*domini personalizzati/);
  });

  it("progetto Pages inesistente → degradato, con il nome del progetto cercato", () => {
    const esito = esitoCloudflare({ verificaUtente: attivo, pages: { http: 404 }, progetto: "edilizia-in-cloud" });
    expect(esito.status).toBe("degraded");
    expect(esito.error).toContain("«edilizia-in-cloud»");
  });

  it("manca l'id dell'account → degradato: i domini vanno a mano", () => {
    const esito = esitoCloudflare({ verificaUtente: attivo, pages: null, progetto: "p" });
    expect(esito.status).toBe("degraded");
    expect(esito.error).toContain("CLOUDFLARE_ACCOUNT_ID");
  });

  it("Cloudflare non risponde → giù, senza dare la colpa al token", () => {
    const esito = esitoCloudflare({ verificaUtente: { http: 0, erroreRete: "timeout" }, pages: null, progetto: "p" });
    expect(esito.status).toBe("down");
    expect(esito.error).toBe("Cloudflare non raggiungibile: timeout");
  });

  it("il vecchio 403 sulla scheda dell'account non conta più: non la si chiede", () => {
    const funzione = readFileSync(join(ROOT, "supabase/functions/check-api-health/index.ts"), "utf8");
    expect(funzione).toContain('chiamaCloudflare("/user/tokens/verify"');
    expect(funzione).toMatch(/\/pages\/projects\/\$\{progetto\}\/domains/);
    // GET /accounts/{id} da solo era la sonda sbagliata.
    expect(funzione).not.toMatch(/client\/v4\/accounts\/\$\{cloudflareAccountId\}`/);
  });
});

describe("Email marketing: la sonda contro le prove degli invii veri", () => {
  const sano: EsitoSalute = { status: "healthy", error: null };
  const prove = (p: Partial<ProveInvii>): ProveInvii => ({
    ripieghi24h: 0, riuscite24h: 0, ultimoRiuscito: null, ultimoErrore: null, ultimoErroreIl: null, ...p,
  });

  it("il caso vero: sonda verde, 37 email dal canale di riserva, zero da questo → giù", () => {
    const esito = esitoEmailConProve(sano, prove({
      ripieghi24h: 37,
      ultimoRiuscito: "2026-08-15T15:25:00Z",
      ultimoErrore: '{"Error":"Your plan expired. Renew your account\'s plan to continue sending email.","MessageID":"plan_expired_for_campaign"}',
      ultimoErroreIl: "2026-08-29T17:40:00Z",
    }));
    expect(esito.status).toBe("down");
    expect(esito.error).toContain("37 email sono uscite dal canale di riserva");
    expect(esito.error).toContain("«Your plan expired. Renew your account's plan to continue sending email.»");
    expect(esito.error).toContain("(29/08)");
    expect(esito.error).toContain("Ultimo invio riuscito: 15/08.");
  });

  it("nessun ripiego → resta quello che dice la sonda", () => {
    expect(esitoEmailConProve(sano, prove({ ripieghi24h: 0 }))).toEqual(sano);
  });

  it("qualche ripiego ma il canale consegna → resta sano (un rifiuto singolo non è un guasto)", () => {
    expect(esitoEmailConProve(sano, prove({ ripieghi24h: 2, riuscite24h: 40 }))).toEqual(sano);
  });

  it("piano rinnovato: al primo invio riuscito torna verde da solo", () => {
    expect(esitoEmailConProve(sano, prove({ ripieghi24h: 5, riuscite24h: 1 })).status).toBe("healthy");
  });

  it("se la sonda dice già che la chiave è rifiutata, vale la sonda", () => {
    const degradato: EsitoSalute = { status: "degraded", error: "HTTP 401" };
    expect(esitoEmailConProve(degradato, prove({ ripieghi24h: 37 }))).toEqual(degradato);
  });

  it("prove non leggibili → non si inventa niente", () => {
    expect(esitoEmailConProve(sano, null)).toEqual(sano);
  });

  it("mai stato un invio riuscito → lo dice", () => {
    expect(esitoEmailConProve(sano, prove({ ripieghi24h: 3 })).error).toContain("Nessun invio riuscito in archivio.");
  });

  it("l'errore del provider si legge senza il JSON attorno, e non straripa", () => {
    expect(erroreProviderLeggibile('{"Error":"Your plan expired."}')).toBe("Your plan expired.");
    expect(erroreProviderLeggibile('{"message":"Domain not verified"}')).toBe("Domain not verified");
    expect(erroreProviderLeggibile("smtp_unexpected: 550 Spam Rejected")).toBe("smtp_unexpected: 550 Spam Rejected");
    expect(erroreProviderLeggibile("x".repeat(500))?.length).toBe(140);
    expect(erroreProviderLeggibile(null)).toBe(null);
  });
});

describe("Il motivo: la risposta più fresca del provider", () => {
  const vecchio = { testo: 'Error: From email address: "no-reply@mkt.ediliziaincloud.com" not allowed.', il: "2026-08-29T17:40:00Z" };
  const fresco = { testo: '{"Error":"Your plan expired."}', il: "2026-09-20T06:59:00Z" };

  it("il caso vero del 20/09: vale «Your plan expired» di oggi, non il rifiuto del 29/08", () => {
    expect(erroreProviderPiuFresco(vecchio, fresco)).toEqual(fresco);
    expect(erroreProviderPiuFresco(fresco, vecchio)).toEqual(fresco);
  });

  it("se una delle due fonti è vuota vale l'altra; se lo sono entrambe, niente", () => {
    expect(erroreProviderPiuFresco(vecchio, { testo: null, il: null })).toEqual(vecchio);
    expect(erroreProviderPiuFresco({ testo: null, il: "2026-09-20T06:59:00Z" }, vecchio)).toEqual(vecchio);
    expect(erroreProviderPiuFresco({ testo: null, il: null }, { testo: null, il: null })).toEqual({ testo: null, il: null });
  });

  it("una data illeggibile perde contro una data vera", () => {
    expect(erroreProviderPiuFresco({ testo: "boh", il: "non-una-data" }, vecchio)).toEqual(vecchio);
  });

  it("process-automation scrive il motivo accanto all'email uscita dalla riserva", () => {
    const motore = readFileSync(join(ROOT, "supabase/functions/process-automation/index.ts"), "utf8");
    expect(motore).toContain("ripiego_motivo: motivoRipiego");
    // Il motivo che conta è l'ultimo rifiuto del canale marketing, non il primo.
    expect(motore).toMatch(/if \(r\.ok\) ripiego = "mittente_condiviso";\s*\/\/[^\n]*\n\s*else motivoRipiego = rifiuto\(r\);/);
    const salute = readFileSync(join(ROOT, "supabase/functions/check-api-health/index.ts"), "utf8");
    expect(salute).toContain("motivo:metadata->>ripiego_motivo");
  });
});

describe("L'avviso «integrazione in errore»", () => {
  const migrazione = readFileSync(
    join(ROOT, "supabase/migrations/20280920200000_integrazioni_avviso_solo_controlli_vivi.sql"), "utf8",
  );

  it("guarda solo i controlli ancora vivi: «elastic_email», fermo da aprile, non è un guasto", () => {
    expect(migrazione).toMatch(/u\.checked_at > now\(\) - interval '48 hours'/);
  });

  it("resta chiuso a chi non è il servizio", () => {
    expect(migrazione).toMatch(/REVOKE ALL ON FUNCTION public\.integrazioni_avvisa\(\) FROM PUBLIC, anon, authenticated/);
  });
});

describe("Versioni delle API di terzi", () => {
  it("Meta: il controllo salute usa la versione delle altre funzioni, non la v18.0 spenta", () => {
    const funzione = readFileSync(join(ROOT, "supabase/functions/check-api-health/index.ts"), "utf8");
    expect(funzione).not.toContain("graph.facebook.com/v18.0");
    expect(funzione).toContain('Deno.env.get("META_API_VERSION") || "v21.0"');
  });

  it("una chiave che il Vault non restituisce è un guasto, non una chiave che manca", () => {
    const funzione = readFileSync(join(ROOT, "supabase/functions/check-api-health/index.ts"), "utf8");
    expect(funzione).toContain("await leggiImpostazioniPiattaformaEsito(settingsKeys)");
    expect(funzione).toMatch(/nonLette\.includes\("stripe_secret_key"\);\s*results\.push\(\{ name: "stripe", status: nonLetta \? "down"/);
    expect(funzione).toMatch(/nonLette\.includes\("google_maps_api_key"\)/);
  });

  it("Google Ads: nessuna versione scritta a mano nell'indirizzo (la v17 è spenta da giugno 2025)", () => {
    for (const f of ["google-ads-oauth", "google-ads-sync-campaigns"]) {
      const testo = readFileSync(join(ROOT, `supabase/functions/${f}/index.ts`), "utf8");
      expect(testo).not.toMatch(/googleads\.googleapis\.com\/v\d+/);
      expect(testo).toContain('Deno.env.get("GOOGLE_ADS_API_VERSION") || "v25"');
    }
  });
});

describe("Posta in uscita: «in errore da 110 ore» per una mail del 28/09 (06/11/2026)", () => {
  const ADESSO = new Date("2026-11-06T12:00:00.000Z");
  const coda = (p: Partial<CodaPostaUscita> = {}): CodaPostaUscita => ({
    queued: 0,
    sending: 0,
    failed: 0,
    failedUltime24h: 0,
    inCodaDa: null,
    adesso: ADESSO,
    ...p,
  });

  it("una sola mail fallita e vecchia NON degrada l'integrazione", () => {
    // Il caso vero: una riga in timeout il 28/09 che nessuno rimanderà.
    // Nessuno riprova da solo: resta lì, e teneva l'avviso acceso per sempre.
    const esito = esitoPostaUscita(coda({ failed: 1 }));
    expect(esito.status).toBe("healthy");
    expect(esito.error).toBeNull();
    expect(esito.attesaMinuti).toBe(0);
  });

  it("una mail davvero in coda da più di un'ora degrada", () => {
    const esito = esitoPostaUscita(
      coda({ queued: 1, inCodaDa: "2026-11-06T09:30:00.000Z" }),
    );
    expect(esito.status).toBe("degraded");
    expect(esito.attesaMinuti).toBe(150);
    expect(esito.error).toContain("150 minuti");
  });

  it("una mail in coda da pochi minuti non degrada", () => {
    const esito = esitoPostaUscita(
      coda({ queued: 3, inCodaDa: "2026-11-06T11:45:00.000Z" }),
    );
    expect(esito.status).toBe("healthy");
    expect(esito.attesaMinuti).toBe(15);
  });

  it("`sending` conta come coda: un invio appeso da due ore è un guasto", () => {
    const esito = esitoPostaUscita(
      coda({ sending: 1, inCodaDa: "2026-11-06T10:00:00.000Z" }),
    );
    expect(esito.status).toBe("degraded");
    expect(esito.error).toContain("120 minuti");
  });

  it("cinque fallite nelle ultime 24 ore degradano: lì il guasto è vero", () => {
    const esito = esitoPostaUscita(coda({ failed: 9, failedUltime24h: 5 }));
    expect(esito.status).toBe("degraded");
    expect(esito.error).toContain("5 email non partite");
  });

  it("quattro fallite recenti su un archivio di cento non degradano", () => {
    expect(esitoPostaUscita(coda({ failed: 100, failedUltime24h: 4 })).status).toBe("healthy");
  });

  it("una coda enorme degrada anche se è appena stata riempita", () => {
    const esito = esitoPostaUscita(
      coda({ queued: 5001, inCodaDa: "2026-11-06T11:59:00.000Z" }),
    );
    expect(esito.status).toBe("degraded");
    expect(esito.error).toContain("5001 messaggi");
  });

  it("coda vuota: sana, e l'attesa è zero perché non c'è niente da aspettare", () => {
    const esito = esitoPostaUscita(coda());
    expect(esito).toEqual({ status: "healthy", error: null, attesaMinuti: 0 });
  });

  it("una data illeggibile non diventa un'attesa negativa o NaN", () => {
    const esito = esitoPostaUscita(coda({ queued: 1, inCodaDa: "non-una-data" }));
    expect(esito.attesaMinuti).toBe(0);
    expect(esito.status).toBe("healthy");
  });
});

describe("Posta in uscita: il controllo non deve dire «sana» per difetto", () => {
  const funzione = readFileSync(
    join(ROOT, "supabase/functions/check-api-health/index.ts"),
    "utf8",
  );

  it("non legge più `scheduled_at`, colonna che su email_outbox non esiste", () => {
    expect(funzione).not.toContain("scheduled_at");
    expect(funzione).toContain("scheduled_for, created_at");
  });

  it("non conta gli stati che la tabella non ha (processing, dead, suppressed)", () => {
    for (const fantasma of ['countStatus("processing")', 'countStatus("dead")', 'countStatus("suppressed")']) {
      expect(funzione).not.toContain(fantasma);
    }
  });

  it("il verdetto arriva dalla funzione condivisa, non riscritto qui", () => {
    expect(funzione).toContain("esitoPostaUscita({");
  });

  it("l'errore della query della riga più vecchia non passa inosservato", () => {
    expect(funzione).toContain("if (oldestReady.error) throw oldestReady.error;");
  });

  it("se la coda non si legge, l'integrazione è «degraded», non «unconfigured»", () => {
    const blocco = funzione.slice(funzione.indexOf("} catch (outboxErr)"));
    expect(blocco.slice(0, 600)).toContain('status: "degraded"');
    expect(blocco.slice(0, 600)).not.toContain('status: "unconfigured"');
  });
});

describe("Posta in uscita: la radice comune, una email_outbox mai creata", () => {
  // `20270103000002_email_enterprise_hardening.sql` fa
  // `CREATE TABLE IF NOT EXISTS public.email_outbox` con uno schema suo
  // (stream, campaign_id, recipient, priority, lease_until, locked_by,
  // scheduled_at, stati processing/dead/suppressed). La tabella però esisteva
  // già da `20260510100000_email_client_foundations`: l'IF NOT EXISTS ha reso
  // il comando un no-op silenzioso, e tutto ciò che la migrazione costruisce
  // dopo punta a colonne che non ci sono. Da lì vengono, a catena, il
  // `scheduled_at` del controllo salute, gli stati fantasma del pannello e il
  // worker `process-email-outbox`. Nessun errore al momento dell'apply: né
  // l'IF NOT EXISTS né un corpo plpgsql segnalano la collisione.
  const tipi = readFileSync(join(ROOT, "src/integrations/supabase/types.ts"), "utf8");
  const colonneReali = tipi
    .slice(tipi.indexOf("      email_outbox: {"))
    .split("Insert: {")[0];

  it("le colonne vere non contengono quelle dello schema fantasma", () => {
    for (const fantasma of ["scheduled_at", "priority", "lease_until", "locked_by", "stream", "campaign_id", "recipient"]) {
      expect(colonneReali).not.toContain(`${fantasma}:`);
    }
    expect(colonneReali).toContain("scheduled_for:");
  });

  it("il pannello admin mostra gli stati veri, non processing/dead/suppressed", () => {
    const pannello = readFileSync(
      join(ROOT, "src/components/admin/settings/email/EmailOutboxPanel.tsx"),
      "utf8",
    );
    const elenco = pannello.slice(pannello.indexOf("const COUNT_STATUSES"));
    const riga = elenco.slice(0, elenco.indexOf("\n"));
    for (const fantasma of ["processing", "dead", "suppressed"]) {
      expect(riga).not.toContain(fantasma);
    }
    for (const vero of ["draft", "queued", "sending", "sent", "failed", "cancelled"]) {
      expect(riga).toContain(vero);
    }
  });
});

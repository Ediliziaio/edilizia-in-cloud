import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Allarmi «servizio email fermo» e «funzione ferma»: le funzioni SQL sono quelle
 * vere (PGlite), email e campanella sono finte e qui non parte niente.
 */
const { invia, avvisa, settings } = vi.hoisted(() => ({ invia: vi.fn(), avvisa: vi.fn(), settings: vi.fn() }));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: invia }));
vi.mock("../../../supabase/functions/_shared/emailProvider.ts", () => ({ loadProviderSettings: settings }));
vi.mock("../../../supabase/functions/_shared/avvisaSuperAdmin.ts", () => ({ avvisaSuperAdmin: avvisa }));

import { flussiEmail } from "../../components/admin/platform-health/email";
import { type GruppoErroreEmail, valutaGuasti } from "../../../supabase/functions/ops-canarino/guastiRegole";
import { controllaGuasti } from "../../../supabase/functions/ops-canarino/guasti";
import { inviaConRipiego } from "../../../supabase/functions/_shared/invioConRipiego";

// La migrazione cambia cartella quando viene pubblicata: si cerca per nome.
const migrazione = ["supabase/migrations-pending", "supabase/migrations"]
  .flatMap((cartella) => readdirSync(cartella).map((nome) => `${cartella}/${nome}`))
  .find((file) => file.endsWith("_allarme_guasti.sql"))!;

const PIANO = '{"Error":"Your plan expired. Please renew your plan."}';
const DOMINIO = '{"message":"The acme.it domain is not verified."}';
const AZIENDA = (n: number) => `20000000-0000-4000-a000-00000000000${n}`;

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create type public.app_role as enum ('super_admin');
    create function public.has_role(uuid, public.app_role) returns boolean language sql as 'select false';
    create table public.platform_settings(key text primary key, value text);
    create table public.email_delivery_log(company_id uuid, recipient text default 'x@y.it', provider text,
      stream text, status text, error_message text, sent_at timestamptz default now());
    create table public.system_health_metrics(metric_type text default 'edge_function_call', function_name text,
      status_code int, error_message text, recorded_at timestamptz default now());`);
  await db.exec(readFileSync("supabase/migrations/20281005224500_allarmi_ai_credito.sql", "utf8"));
  await db.exec(readFileSync(migrazione, "utf8"));
  await db.exec(readFileSync(migrazione, "utf8")); // rilanciabile
}, 60_000);
afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("truncate email_delivery_log, system_health_metrics, ops_guasti_allarmi");
  invia.mockReset().mockResolvedValue({ ok: true, status: 200, body: {} });
  avvisa.mockReset().mockResolvedValue(undefined);
  settings.mockReset().mockImplementation(async (s: string) => ({ provider: s === "marketing" ? "elastic_email" : "resend" }));
  (globalThis as Record<string, unknown>).Deno = { env: { get: (): string | undefined => undefined } };
});

/** Il client Supabase ridotto a ciò che il controllo usa, sopra il database vero. */
const client = {
  rpc: async (nome: string, args: Record<string, unknown> = {}) => {
    const chiavi = Object.keys(args);
    const chiamata = `public.${nome}(${chiavi.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    const righe = (await db.query<{ v: unknown }>(
      nome === "ops_guasti_da_notificare" ? `select v from ${chiamata} v` : `select ${chiamata} v`,
      chiavi.map((k) => args[k]),
    )).rows.map((r) => r.v);
    return { data: nome === "ops_guasti_da_notificare" ? righe : righe[0], error: null as unknown };
  },
  from: (tabella: string) => ({
    select: () => ({
      is: async () => ({
        data: (await db.query<{ v: unknown }>("select to_jsonb(a) v from ops_guasti_allarmi a where chiuso_il is null")).rows.map((r) => r.v),
        error: null as unknown,
      }),
      eq: () => ({ maybeSingle: async () => ({ data: tabella === "platform_settings" ? { value: "titolare@esempio.it" } : null, error: null as unknown }) }),
    }),
  }),
};
const controlla = (anteprima = false) =>
  controllaGuasti(client as never, { anteprima, riservaDestinatari: async () => [] });

async function email(n: number, o: { provider?: string; stream?: string; errore?: string | null; azienda?: string; minutiFa?: number; ogni?: number } = {}) {
  const errore = o.errore === undefined ? PIANO : o.errore;
  for (let i = 0; i < n; i++) {
    await db.query(
      `insert into email_delivery_log(company_id, provider, stream, status, error_message, sent_at)
       values ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))`,
      [o.azienda ?? null, o.provider ?? "elastic_email", o.stream ?? "marketing", errore === null ? "sent" : "failed", errore, (o.minutiFa ?? 5) + i * (o.ogni ?? 0)],
    );
  }
}
const chiamate = (funzione: string, status: number, oreFa: number[], errore: string | null = null) =>
  Promise.all(oreFa.map((ore) => db.query(
    "insert into system_health_metrics(function_name, status_code, error_message, recorded_at) values ($1, $2, $3, now() - make_interval(mins => $4))",
    [funzione, status, errore, Math.round(ore * 60)],
  )));
const ferma = (nome = "elastic-email-esiti", errore: string | null = null) => chiamate(nome, 502, [26, 3, 0.2], errore);

/** Fa passare il tempo: sposta indietro tutto quello che c'è nel database. */
const avanza = (minuti: number) => db.exec(`
  update email_delivery_log set sent_at = sent_at - interval '${minuti} minutes';
  update system_health_metrics set recorded_at = recorded_at - interval '${minuti} minutes';
  update ops_guasti_allarmi set aperto_il = aperto_il - interval '${minuti} minutes',
    ultima_vista = ultima_vista - interval '${minuti} minutes', ultima_notifica = ultima_notifica - interval '${minuti} minutes',
    prossimo_tentativo = prossimo_tentativo - interval '${minuti} minutes', risolto_inviato_il = risolto_inviato_il - interval '${minuti} minutes',
    campanella_ultima = campanella_ultima - interval '${minuti} minutes', chiuso_il = chiuso_il - interval '${minuti} minutes';`);
const allarmi = async () => (await db.query<Record<string, unknown>>("select * from ops_guasti_allarmi order by aperto_il")).rows;
const oggetti = () => invia.mock.calls.map((c) => c[0].subject as string);

describe("servizio email fermo", () => {
  it("il guasto Elastic del 22/11: un errore di account basta, e l'avviso esce da Resend", async () => {
    await email(1);
    expect((await controlla()).avvisi_inviati).toBe(1);
    expect(oggetti()).toEqual(["URGENTE — Elastic (marketing) non spedisce"]);
    expect(invia.mock.calls[0][0]).toMatchObject({ viaMarketingProvider: false, to: ["titolare@esempio.it"] });
    expect(invia.mock.calls[0][0].html).toContain("Rinnova il piano");
    await avanza(15);
    await controlla();
    expect(invia).toHaveBeenCalledTimes(1);
    expect(avvisa).toHaveBeenCalledTimes(1);
    expect(await allarmi()).toHaveLength(1);
  });

  it("un invio di servizio riuscito non chiude il marketing fermo", async () => {
    await email(3);
    await controlla();
    await avanza(15);
    await email(1, { stream: "transactional", errore: null, minutiFa: 1 });
    expect((await controlla()).rientrati).toEqual([]);
    expect(oggetti().filter((o) => o.startsWith("Risolto"))).toEqual([]);
    expect((await allarmi())[0].chiuso_il).toBeNull();
  });

  it("ricade entro 6 ore: si riapre lo stesso allarme e la cadenza continua", async () => {
    await email(1);
    await controlla();
    await avanza(10);
    await email(1, { errore: null, minutiFa: 1 });
    await controlla();
    expect(oggetti()[1]).toBe("Risolto — Elastic (marketing) spedisce di nuovo");
    await avanza(5);
    await email(1, { minutiFa: 0 });
    await controlla();
    expect(await allarmi()).toHaveLength(1);
    expect(invia).toHaveBeenCalledTimes(2); // nessun «URGENTE» nuovo di zecca
    await avanza(30);
    await controlla();
    expect(invia).toHaveBeenCalledTimes(3); // il promemoria, alla sua ora
  });

  it("dominio non verificato: una sola azienda no, due sì", async () => {
    await email(5, { ogni: 10, provider: "resend", stream: "transactional", errore: DOMINIO, azienda: AZIENDA(1) });
    expect((await controlla()).guasti).toEqual([]);
    await email(1, { provider: "resend", stream: "transactional", errore: DOMINIO, azienda: AZIENDA(2) });
    expect((await controlla()).guasti).toMatchObject([{ servizio: "resend", conteggio: 6 }]);
  });

  it("pagina e avviso danno lo stesso verdetto sugli stessi messaggi", () => {
    const casi: Array<[string, number, number]> = [
      [PIANO, 1, 1], ['{"Error":"Account is suspended"}', 1, 1], ['{"statusCode":401,"message":"API key is invalid"}', 1, 1],
      ["daily sending quota exceeded", 1, 1], ["Maximum credits exceeded", 1, 1], [DOMINIO, 9, 1], [DOMINIO, 5, 2], [DOMINIO, 4, 2],
      ["Request timeout", 4, 1], ["Request timeout", 5, 1], ["Too many requests", 5, 1], ["Destinatario in suppression list (hard_bounce)", 30, 3],
      ["Indirizzo email non valido", 30, 3], ['{"error":"casella inesistente"}', 30, 3], ["Insufficient credits: Crediti email insufficienti", 80, 1],
      ["Recipient address rejected: 5.1.1", 9, 2], ["Invalid attachment", 5, 1],
      ["Attachment size limit exceeded", 1, 1], ["Message size limit exceeded", 1, 1], ["Recipient limit exceeded", 1, 1], ["552 Mailbox over quota", 9, 2], ["Your account is over quota", 1, 1],
    ];
    const adesso = new Date();
    const esiti = casi.map(([errore, volte, quante]) => {
      const falliti = Array.from({ length: volte }, (_, i) => ({
        provider: "resend", stream: "transactional", sent_at: new Date(adesso.getTime() - i * 600_000).toISOString(),
        error_message: errore, company_id: `a${i % quante}`, recipient: `p${i}@e.it`,
      }));
      const gruppo: GruppoErroreEmail = { errore, n: volte, aziende: [...new Set(falliti.map((f) => f.company_id))], primo: falliti[falliti.length - 1].sent_at, ultimo: falliti[0].sent_at };
      const pagina = flussiEmail({ falliti, riusciti: [], precedenti: [], vecchi: [], incompleto: false, totaleFalliti: volte, totaleRiusciti: 0, al: adesso.toISOString() });
      const avviso = valutaGuasti({ email: [{ provider: "resend", stream: "transactional", ultimo_riuscito: null, falliti: [gruppo] }], funzioni: [] }, [], adesso);
      return { errore, volte, pagina: pagina.some((f) => f.stato === "fermo"), avviso: avviso.guasti.length === 1 };
    });
    expect(esiti.filter((e) => e.pagina !== e.avviso)).toEqual([]);
    const verdetto = (errore: string) => esiti.find((e) => e.errore === errore)?.avviso;
    expect(verdetto("Your account is over quota")).toBe(true);
    for (const errore of ["552 Mailbox over quota", "Attachment size limit exceeded", "Recipient limit exceeded"]) expect(verdetto(errore)).toBe(false);
  });
});

describe("falsi allarmi e ricadute", () => {
  it("un allegato troppo grande o una raffica di cinque respinte non fermano il servizio", async () => {
    await email(1, { errore: "Attachment size limit exceeded" });
    await email(5, { errore: "Too many requests", ogni: 1 });
    expect((await controlla()).guasti).toEqual([]);
    await email(1, { errore: "Too many requests", minutiFa: 40 });
    expect((await controlla()).guasti).toHaveLength(1);
  });

  it("guasto lungo, «Risolto», ricaduta: il nuovo urgente arriva entro 2 ore", async () => {
    await email(1);
    for (let giro = 0; giro < 37; giro++) { await controlla(); await avanza(15); }
    await email(1, { errore: null, minutiFa: 0 });
    await controlla();
    expect(oggetti().at(-1)).toMatch(/^Risolto/);
    const prima = oggetti().length;
    let attesa = 0;
    do {
      await avanza(15); attesa += 15;
      await email(1, { minutiFa: 0 });
      await controlla();
    } while (oggetti().length === prima && attesa < 600);
    expect(oggetti().at(-1)).toMatch(/^URGENTE/);
    expect(attesa).toBeLessThanOrEqual(135);
  });

  it("va e viene per 12 ore: mai un «Risolto» senza un urgente prima, e pochi avvisi", async () => {
    for (let giro = 0; giro < 48; giro++) {
      await email(1, giro % 2 ? { errore: null, minutiFa: 0 } : { minutiFa: 0 });
      await controlla();
      await avanza(15);
    }
    const tipi = oggetti().map((o) => o.split(" ")[0]);
    tipi.forEach((tipo, i) => expect(tipo).toBe(i % 2 ? "Risolto" : "URGENTE"));
    expect(tipi.length).toBeLessThanOrEqual(16);
  });

  it("ricaduta con il «Risolto» non ancora partito: l'urgente non eredita la sua attesa", async () => {
    await email(1);
    await controlla();
    await avanza(35);
    await email(1, { errore: null, minutiFa: 0 });
    invia.mockResolvedValue({ ok: false, status: 500, body: {} });
    await controlla();
    invia.mockReset().mockResolvedValue({ ok: true, status: 200, body: {} });
    await avanza(1);
    await email(1, { minutiFa: 0 });
    await controlla();
    expect(oggetti()).toEqual(["URGENTE — Elastic (marketing) non spedisce"]);
  });
});

describe("funzione ferma", () => {
  it("502 da 26 ore sì; un errore isolato, i 4xx e la sonda AI no", async () => {
    await ferma();
    await chiamate("una-volta", 500, [5]);
    await chiamate("richieste-sbagliate", 401, [26, 3, 0.2]);
    await chiamate("openrouter-sonda", 500, [26, 3, 0.2]);
    expect((await controlla()).guasti).toMatchObject([{ servizio: "elastic-email-esiti", conteggio: 3 }]);
  });
});

describe("cadenze, riassunto e rientro", () => {
  it("nessun provider spedisce: in 8 giri campanella due volte e ritentativi sempre più radi", async () => {
    invia.mockResolvedValue({ ok: false, status: 500, body: { error: "giù" } });
    await ferma();
    for (let giro = 0; giro < 8; giro++) {
      await controlla();
      await avanza(15);
    }
    expect(avvisa).toHaveBeenCalledTimes(2); // subito e dopo 30 minuti; la terza a 2 ore
    expect(invia).toHaveBeenCalledTimes(8); // 4 tentativi (0, 15, 45, 105 minuti) per 2 canali
  });

  it("tre guasti insieme: una email e una campanella", async () => {
    await ferma("funzione-a");
    await ferma("funzione-b");
    await email(1);
    expect((await controlla()).avvisi_inviati).toBe(1);
    expect(invia).toHaveBeenCalledTimes(1);
    expect(avvisa).toHaveBeenCalledTimes(1);
    expect(oggetti()[0]).toContain("3 guasti insieme");
    for (const nome of ["funzione-a", "funzione-b", "Elastic"]) expect(invia.mock.calls[0][0].html).toContain(nome);
  });

  it("niente indirizzi in chiaro, e in campanella nemmeno il testo dell'errore", async () => {
    await email(1, { errore: '{"Error":"Your plan expired, mario.rossi@cliente.it"}' });
    await ferma("invio-preventivo", "duplicate key: Mario Rossi mario.rossi@cliente.it");
    await controlla();
    const posta = invia.mock.calls[0][0].html as string;
    const campanella = JSON.stringify(avvisa.mock.calls[0][1]);
    expect(posta).not.toContain("mario.rossi@");
    expect(posta).toContain("HTTP 502");
    for (const testo of ["@cliente.it", "Mario", "duplicate key", "Your plan"]) expect(campanella).not.toContain(testo);
    expect(JSON.stringify(await allarmi())).not.toContain("mario.rossi@");
  });

  it("il «Risolto» che non parte si ritenta finché parte", async () => {
    await ferma();
    await controlla();
    await avanza(15);
    await chiamate("elastic-email-esiti", 200, [0]);
    invia.mockResolvedValue({ ok: false, status: 500, body: {} });
    expect((await controlla()).rientrati).toEqual(["elastic-email-esiti"]);
    expect((await allarmi())[0].risolto_da_inviare).toBe(true);
    invia.mockReset().mockResolvedValue({ ok: true, status: 200, body: {} });
    await avanza(15);
    await controlla();
    await avanza(60);
    await controlla();
    expect(oggetti()).toEqual(["Risolto — la funzione elastic-email-esiti risponde di nuovo"]);
    expect((await allarmi())[0].risolto_da_inviare).toBe(false);
  });

  it("anteprima: non registra, non spedisce, non suona", async () => {
    await ferma();
    expect((await controlla(true)).anteprima).toEqual(["URGENTE — la funzione elastic-email-esiti è ferma"]);
    expect(await allarmi()).toHaveLength(0);
    expect(invia).not.toHaveBeenCalled();
    expect(avvisa).not.toHaveBeenCalled();
  });
});

describe("il ripiego", () => {
  const manda = () => inviaConRipiego({ to: "a@b.it", subject: "s", html: "h", templateName: "mattino", viaMarketingProvider: true });

  it("il provider del marketing rifiuta: parte dall'altro", async () => {
    invia.mockResolvedValueOnce({ ok: false, status: 400, body: { Error: "Your plan expired" } });
    expect(await manda()).toMatchObject({ ok: true, ripiego: true, stessoProvider: false });
    expect(invia.mock.calls.map((c) => c[0].viaMarketingProvider)).toEqual([true, false]);
  });

  it("due canali sullo stesso provider: lo dice nell'esito", async () => {
    settings.mockResolvedValue({ provider: "elastic_email" });
    await email(1);
    expect((await controlla()).errori).toContain("i due canali email usano lo stesso provider: non c'è una seconda via");
    expect(await manda()).toMatchObject({ stessoProvider: true });
  });
});

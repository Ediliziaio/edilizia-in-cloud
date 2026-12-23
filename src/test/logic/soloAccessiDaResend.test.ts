/**
 * Da Resend partono solo le email di accesso, tutto il resto da Elastic Email
 * (23/12/2026). Resend ha un tetto di 100 email al giorno: gli avvisi l'avevano
 * finito, e a tetto pieno non parte più nemmeno il link per rientrare.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  invii: [] as Array<{ stream: string; from: string; replyTo?: string; opzioni: Record<string, unknown> }>,
  registro: [] as Array<Record<string, unknown>>,
}));

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => ({}) }));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({
  getPlatformSetting: async (k: string) => (k === "email_marketing_fallback_subdomain" ? "mkt.eic-mail.com" : ""),
}));
vi.mock("../../../supabase/functions/_shared/emailProvider.ts", () => ({
  loadProviderSettings: async (stream: string) => ({
    provider: stream === "marketing" ? "elastic_email" : "resend",
    apiKey: "chiave",
    // Come in produzione: per Elastic il predefinito sta su un dominio che Elastic rifiuta.
    fromDefault: stream === "marketing"
      ? "EdiliziaInCloud <noreply@ediliziaincloud.it>"
      : "EdiliziaInCloud <noreply@notifiche.ediliziaincloud.it>",
    domain: null as string | null,
  }),
  rifiutoEmailCerto: () => true,
  sendViaProvider: async () => ({ ok: true, status: 200, body: {} }),
  sendViaProviderWithFailover: async (stream: string, _s: unknown, req: { from: string; replyTo?: string }, opzioni: Record<string, unknown>) => {
    stato.invii.push({ stream, from: req.from, replyTo: req.replyTo, opzioni });
    return { ok: true, status: 200, body: {}, providerUsed: stream === "marketing" ? "elastic_email" : "resend" };
  },
}));
vi.mock("../../../supabase/functions/_shared/emailCredits.ts", () => ({
  addEmailCredits: async () => ({}),
  deductEmailCredits: async () => ({}),
}));
vi.mock("../../../supabase/functions/_shared/email-log.ts", () => ({
  logEmailDelivery: async (_a: unknown, riga: Record<string, unknown>) => { stato.registro.push(riga); return { id: "log-1" }; },
}));
vi.mock("../../../supabase/functions/_shared/emailSuppression.ts", async (originale) => ({
  ...(await originale<typeof import("../../../supabase/functions/_shared/emailSuppression")>()),
  getSuppressedEmailMap: async () => new Map(),
}));

import { canaleProvider, eEmailDiAccesso, PROVA_CANALE_ACCESSI } from "../../../supabase/functions/_shared/canaleEmail";
import { sendEmailUnified } from "../../../supabase/functions/_shared/sendEmailUnified";

const FUNZIONI = join(__dirname, "../../../supabase/functions");
const AZ = "00000000-0000-0000-0000-000000000001";

const db = (() => {
  const righe: Record<string, unknown> = {
    company_email_preferences: { sender_name: "Impresa Prova", sender_prefix: "no-reply", reply_to_email: "info@esempio.it" },
  };
  return {
    from: (tabella: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "limit", "in"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: righe[tabella] ?? null, error: null as unknown });
      q.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: [] as unknown[], error: null as unknown }).then(ok);
      return q;
    },
    rpc: async () => ({ data: null as unknown, error: null as unknown }),
  } as never;
})();

const invia = (p: Partial<Parameters<typeof sendEmailUnified>[0]>) => sendEmailUnified({
  companyId: null, stream: "transactional", to: "persona@esempio.it", subject: "Oggetto", html: "<p>ciao</p>",
  skipCredits: true, adminClient: db, ...p,
});

beforeEach(() => { stato.invii = []; stato.registro = []; });

describe("quali email sono un accesso", () => {
  it.each([
    "auth_recovery", "auth_signup", "auth_magiclink", "auth_password_changed_notification",
    "otp_login", "password_reset", "password_reset_branded", "account_locked", "welcome", "customer_welcome",
    "contact_converted", "staff_invite", "employee_invite", "salesperson_invite", "platform_user_invite",
    "accountant_invite", "accountant_company_invite", "invite_reminder", "invite_expired", PROVA_CANALE_ACCESSI,
  ])("%s → Resend", (modello) => {
    expect(eEmailDiAccesso(modello)).toBe(true);
    expect(canaleProvider({ stream: "transactional", templateName: modello })).toBe("transactional");
  });

  it.each([
    "internal_alert", "ops_canarino_daily", "task_assigned", "lead_agente_avviso", "admin_new_lead_notification",
    "quote_signature", "fea_otp", "fea_invito_firma", "invoice_send", "documento_send", "payment_received",
    "dunning_first", "invite_accepted_admin", "setup_incomplete", "test_email", "un_modello_nuovo", "", null, undefined,
  ])("%s → Elastic", (modello) => {
    expect(eEmailDiAccesso(modello)).toBe(false);
    expect(canaleProvider({ stream: "transactional", templateName: modello })).toBe("marketing");
  });

  it("una campagna resta sul marketing anche se si chiama come un accesso", () => {
    expect(canaleProvider({ stream: "marketing", templateName: "welcome" })).toBe("marketing");
  });
});

describe("sendEmailUnified: provider e mittente vanno insieme", () => {
  it("accesso: Resend, da notifiche.ediliziaincloud.it", async () => {
    await invia({ templateName: "password_reset" });
    expect(stato.invii[0].stream).toBe("transactional");
    expect(stato.invii[0].from).toContain("@notifiche.ediliziaincloud.it");
    expect(stato.invii[0].opzioni.elasticTransactionalClass).toBeUndefined();
  });

  it("avviso della piattaforma: Elastic, dal dominio verificato lì, come messaggio di servizio", async () => {
    await invia({ templateName: "internal_alert" });
    expect(stato.invii[0]).toMatchObject({ stream: "marketing", from: "EdiliziaInCloud <noreply@mkt.eic-mail.com>" });
    expect(stato.invii[0].opzioni).toMatchObject({ stream: "marketing", elasticTransactionalClass: true, disableNativeTracking: true });
    // Nel registro resta un'email di servizio: soppressioni e quote non cambiano.
    expect(stato.registro[0]).toMatchObject({ stream: "transactional", provider: "elastic_email", status: "sent" });
  });

  it("platformSender con un'azienda: scrive la piattaforma, da un dominio che Elastic accetta", async () => {
    await invia({ companyId: AZ, platformSender: true, templateName: "dunning_first" });
    expect(stato.invii[0]).toMatchObject({ stream: "marketing", from: "EdiliziaInCloud <noreply@mkt.eic-mail.com>" });
    expect(stato.registro[0].company_id).toBe(AZ);
  });

  it("documento di un'azienda: Elastic, col suo nome e le risposte a lei", async () => {
    await invia({ companyId: AZ, templateName: "quote_signature" });
    expect(stato.invii[0]).toMatchObject({ stream: "marketing", from: "Impresa Prova <no-reply@mkt.eic-mail.com>", replyTo: "info@esempio.it" });
  });

  it("senza nome di modello: Elastic", async () => {
    await invia({ companyId: AZ });
    expect(stato.invii[0].stream).toBe("marketing");
  });
});

/** I file .ts delle funzioni, senza i test. */
function sorgenti(cartella: string): string[] {
  return readdirSync(cartella, { withFileTypes: true }).flatMap((v) => {
    const percorso = join(cartella, v.name);
    if (v.isDirectory()) return v.name === "node_modules" ? [] : sorgenti(percorso);
    return v.name.endsWith(".ts") && !v.name.endsWith(".test.ts") ? [percorso] : [];
  });
}

describe("nessuna funzione scavalca la regola", () => {
  const file = sorgenti(FUNZIONI).map((p) => ({ nome: relative(FUNZIONI, p), codice: readFileSync(p, "utf8") }));

  it("Resend si chiama solo dal provider comune, dal codice di accesso e dalle sonde", () => {
    expect(file.filter((f) => f.codice.includes("api.resend.com")).map((f) => f.nome).sort()).toEqual([
      "_shared/emailProvider.ts",
      "check-api-health/index.ts", // sonda: corpo vuoto, non spedisce
      "email-otp-send/index.ts", // il codice per entrare
      "email-provider-check/index.ts", // sonda: legge i domini
    ]);
  });

  it("nemmeno dal database: l'ultima versione di ogni funzione SQL non chiama Resend", () => {
    const cartella = join(FUNZIONI, "../migrations");
    const ultima = new Map<string, string>();
    for (const f of readdirSync(cartella).filter((n) => n.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(cartella, f), "utf8");
      if (!/resend\.com|battito_invia_email\(/i.test(sql)) continue;
      for (const m of sql.matchAll(/create or replace function\s+([\w.]+)\s*\([\s\S]*?as\s+(\$\w*\$)([\s\S]*?)\2/gi)) ultima.set(m[1], m[3]);
    }
    expect(ultima.has("public.battito_invia_email")).toBe(true);
    expect([...ultima].filter(([, corpo]) => corpo.includes("api.resend.com")).map(([nome]) => nome)).toEqual([]);
  });

  it("il canale transazionale non si apre a mano", () => {
    const aperture = file.filter((f) =>
      /(loadProviderSettings|sendViaProviderWithFailover)\(\s*["']transactional["']/.test(f.codice)
      || /loadProviderSettings\((job\.)?stream\)/.test(f.codice.replace(/export async function loadProviderSettings[^\n]*/, "")));
    expect(aperture.map((f) => f.nome).filter((n) => n !== "_shared/emailProvider.ts")).toEqual([]);
  });

  it("un mittente risolto per Resend lo usa solo chi manda gli accessi", () => {
    expect(file.filter((f) => /resolveSender\(\s*[\w.?]+\s*,\s*["']transactional["']/.test(f.codice)).map((f) => f.nome)).toEqual([
      "auth-email-hook/index.ts",
    ]);
  });

  it("chi genera un link di accesso e lo spedisce usa un modello di accesso", () => {
    const codice = file.find((f) => f.nome === "process-automation/index.ts")!.codice;
    const invio = codice.slice(codice.indexOf('subject: "Il tuo account EdiliziaInCloud è pronto"')).slice(0, 200);
    expect(eEmailDiAccesso(/templateName: "([a-z_]+)"/.exec(invio)?.[1])).toBe(true);
  });
});

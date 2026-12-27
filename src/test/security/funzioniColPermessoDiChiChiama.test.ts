/**
 * Le funzioni che lavorano con la chiave di servizio chiedono al database se chi chiama può
 * fare quella cosa (27/12/2026). Prima bastava essere dell'azienda, anche da cliente del portale.
 *
 * Girano le funzioni vere. Il database finto risponde alle regole come farebbe quello vero per
 * la persona che chiama: qui si prova che la domanda giusta venga fatta, e rispettata.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";

const AZIENDA = "11111111-1111-4111-8111-111111111111";
const ALTRA = "22222222-2222-4222-8222-222222222222";
const UTENTE = "33333333-3333-4333-8333-333333333333";
const RIGA = "44444444-4444-4444-8444-444444444444";

interface Persona {
  ruoli: string[];
  permessi?: string[];
  regole?: string[];
  bloccato?: boolean;
  solaLettura?: boolean;
  /** Le regole di riga gli mostrano la riga? */
  vedeRiga?: boolean;
  /** Il database non risponde alle domande sui permessi. */
  guasto?: boolean;
}
const stato = vi.hoisted(() => ({ admin: null as unknown, chiamante: null as unknown, schede: [] as unknown[] }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, chiave: string, opzioni?: { global?: { headers?: Record<string, string> } }) => {
    // Con la chiave pubblica requireAuth riconosce la persona; le domande sui permessi portano l'azienda.
    const scheda = opzioni?.global?.headers?.["x-azienda-scheda"];
    if (chiave !== "anon" || !scheda) return stato.admin;
    stato.schede.push(scheda);
    return stato.chiamante;
  },
}));
vi.mock("https://deno.land/x/xhr@0.1.0/mod.ts", () => ({}));
vi.mock("https://deno.land/std@0.190.0/http/server.ts", () => ({ serve: (g: unknown) => (globalThis as unknown as { Deno: { serve: (g: unknown) => void } }).Deno.serve(g) }));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({
  aiRouterComplete: async () => { throw new Error("AI raggiunta"); },
}));

let db: DbFinto;
let chieste: Array<{ nome: string; args: Record<string, unknown> }>;

function entra(p: Persona, seme: Record<string, Riga[]> = {}) {
  db = new DbFinto({
    profiles: [{ id: UTENTE, company_id: AZIENDA, is_blocked: !!p.bloccato, deleted_at: null }],
    user_roles: p.ruoli.map((role) => ({ id: role, user_id: UTENTE, role })),
    ...seme,
  });
  const auth = { getClaims: async () => ({ data: { claims: { sub: UTENTE, email: "prova@finto.it" } }, error: null as null }), getUser: async () => ({ data: { user: { id: UTENTE, email: "prova@finto.it" } }, error: null as null }) };
  stato.admin = { ...db.client, auth };
  chieste = [];
  const superAdmin = p.ruoli.includes("super_admin");
  const ha = (permesso: string) => p.ruoli.includes("company_admin") || !!p.permessi?.includes(permesso);
  const rispondi = (nome: string, a: Record<string, unknown>): unknown => {
    if (nome === "utente_bloccato") return !!p.bloccato;
    if (nome === "has_role") return a._role === "super_admin" && superAdmin;
    if (nome === "aziende_con_permesso") return ha(String(a._permission)) ? [AZIENDA] : [];
    if (nome === "has_permission_for_company") return superAdmin || (a._company_id === AZIENDA && ha(String(a._permission)));
    if (nome === "utente_sola_lettura") return !!p.solaLettura;
    return superAdmin || p.ruoli.includes("company_admin") || !!p.regole?.includes(nome);
  };
  stato.chiamante = {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chieste.push({ nome, args });
      return p.guasto ? { data: null as unknown, error: { message: "timeout" } } : { data: rispondi(nome, args), error: null };
    },
    from: () => ({ select: () => ({ in: async (_c: string, ids: string[]) => ({ data: p.vedeRiga ? ids.map((id) => ({ id })) : [], error: null as null }) }) }),
  };
}

async function chiama(funzione: string, corpo: unknown, token = "utente"): Promise<{ stato: number; testo: string }> {
  const { deno, gestore } = denoFinto();
  const env: Record<string, string> = { SUPABASE_URL: "https://finto.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "servizio" };
  vi.stubGlobal("Deno", { ...(deno as object), env: { get: (k: string) => env[k] } });
  vi.resetModules();
  const percorso = `../../../supabase/functions/${funzione}/index.ts`;
  await import(/* @vite-ignore */ percorso);
  const r = await gestore()(new Request(`https://finto/${funzione}`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo),
  }));
  return { stato: r.status, testo: await r.text() };
}
const scritture = () => db.operazioni.filter((o) => o.modo !== "select" && o.righe > 0 && !/log|rate_limit|health_metrics/.test(o.tabella));
const fermato = (r: { stato: number; testo: string }) => r.stato === 403 && /permesso|sola lettura|riservata|abilitato|bloccato/i.test(r.testo);

beforeEach(() => {
  stato.schede = [];
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("rete non prevista"); }));
  for (const m of ["error", "warn", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

const fattura = { id: RIGA, company_id: AZIENDA, external_id: "9", external_provider: "altro", total: 100 };
const contatto = { id: RIGA, company_id: AZIENDA, first_name: "Prova" };

interface Caso {
  corpo: unknown;
  seme?: Record<string, Riga[]>;
  ammessi: Record<string, Persona>;
}
const amministratore: Persona = { ruoli: ["company_admin"], vedeRiga: true };
const superAdmin: Persona = { ruoli: ["super_admin"], vedeRiga: true };
const personale = (p: Partial<Persona>): Persona => ({ ruoli: ["company_staff"], vedeRiga: true, ...p });

const SETTE: Record<string, Caso> = {
  "ai-analisi-preventivi": { corpo: { company_id: AZIENDA, solo_dati: true }, ammessi: {} },
  "billing-payment-push": {
    corpo: { invoice_id: RIGA }, seme: { invoices: [fattura] },
    ammessi: {
      "chi incassa": personale({ regole: ["puo_incassare_fatture"] }),
      "chi riconcilia la banca": personale({ regole: ["puo_riconciliare_banca"] }),
      "chi tiene solo la prima nota": personale({ permessi: ["can_view_prima_nota"] }),
    },
  },
  "billing-sync": { corpo: { invoice_id: RIGA }, seme: { invoices: [fattura] }, ammessi: { "chi fattura": personale({ regole: ["puo_gestire_documento_fiscale"] }) } },
  "billing-import": {
    corpo: { company_id: AZIENDA, provider: "fattureincloud" },
    ammessi: {
      "chi fattura": personale({ regole: ["puo_gestire_documento_fiscale"] }),
      "chi gestisce le integrazioni": personale({ permessi: ["can_edit_settings_integrations"] }),
    },
  },
  "bank-categorize-ai": { corpo: { company_id: AZIENDA }, ammessi: { "chi riconcilia la banca": personale({ regole: ["puo_riconciliare_banca"] }) } },
  "catalog-import-batch": { corpo: { company_id: AZIENDA, object_type: "product", rows: [] }, ammessi: { "chi gestisce il listino": personale({ permessi: ["can_edit_settings_pricing"] }) } },
  "ai-lead-score": {
    corpo: { company_id: AZIENDA, contact_id: RIGA }, seme: { marketing_contacts: [contatto] },
    ammessi: {
      "chi modifica i contatti": personale({ permessi: ["can_edit_marketing_contacts"] }),
      "il venditore senza company_staff": personale({ ruoli: ["salesperson"], permessi: ["can_edit_marketing_contacts"] }),
    },
  },
};

describe.each(Object.entries(SETTE))("%s", (funzione, { corpo, seme, ammessi }) => {
  it.each([
    ["il personale senza il permesso", personale({})],
    ["il cliente del portale", { ruoli: ["customer"], vedeRiga: true }],
  ] as Array<[string, Persona]>)("ferma %s, e non scrive niente", async (_chi, persona) => {
    entra(persona, seme);
    const r = await chiama(funzione, corpo);
    expect(r, r.testo).toSatisfy(fermato);
    expect(scritture()).toEqual([]);
  });

  it.each(Object.entries({ "l'amministratore": amministratore, "il super admin": superAdmin, ...ammessi }))("lascia lavorare %s", async (_chi, persona) => {
    entra(persona, seme);
    const r = await chiama(funzione, corpo);
    expect([401, 403, 404, 503], r.testo).not.toContain(r.stato);
    expect(chieste.length).toBeGreaterThan(0);
    // Chi lavora in più aziende è giudicato in quella della richiesta.
    expect(new Set(stato.schede)).toEqual(new Set([AZIENDA]));
  });

  it("se il database non risponde non passa nessuno", async () => {
    entra({ ...amministratore, guasto: true }, seme);
    const r = await chiama(funzione, corpo);
    expect(r.stato, r.testo).toBe(503);
    expect(scritture()).toEqual([]);
  });
});

describe("i casi particolari", () => {
  it("l'incasso non parte da un accesso in sola lettura", async () => {
    entra(personale({ regole: ["puo_incassare_fatture"], solaLettura: true }), { invoices: [fattura] });
    expect(await chiama("billing-payment-push", { invoice_id: RIGA })).toSatisfy(fermato);
  });

  it("le chiamate interne e i cron non passano dalle domande sui permessi", async () => {
    for (const [f, corpo] of [["billing-payment-push", { invoice_id: RIGA }], ["billing-import", { company_id: AZIENDA, provider: "fattureincloud" }]] as const) {
      entra(personale({}), { invoices: [fattura] });
      const r = await chiama(f, corpo, "servizio");
      expect([401, 403, 503], r.testo).not.toContain(r.stato);
      expect(chieste).toEqual([]);
    }
  });

  it("il venditore fa valutare solo i contatti che vede", async () => {
    entra({ ruoli: ["salesperson"], permessi: ["can_edit_marketing_contacts"], vedeRiga: false }, { marketing_contacts: [contatto] });
    const r = await chiama("ai-lead-score", { company_id: AZIENDA, contact_id: RIGA });
    expect(r.stato, r.testo).toBe(404);
  });

  it("il permesso in un'azienda non vale in un'altra", async () => {
    entra(personale({ permessi: ["can_edit_settings_pricing"] }));
    const r = await chiama("catalog-import-batch", { company_id: ALTRA, object_type: "product", rows: [] });
    expect(r.stato, r.testo).toBe(403);
  });
});

describe("chi non vede la riga nell'app non la raggiunge da qui", () => {
  const riga = { id: RIGA, company_id: AZIENDA };
  it.each([
    ["ai-allocazione-operai", { company_id: AZIENDA, order_id: RIGA }, { orders: [riga] }],
    ["ai-contratto-review", { company_id: AZIENDA, contratto_id: RIGA }, { contratti_documents: [riga] }],
    ["survey-ai-assistant", { survey_id: RIGA, action: "summary" }, { surveys: [riga] }],
    ["ai-foto-cantiere-quality", { company_id: AZIENDA, foto_id: RIGA }, { foto_cantiere: [riga] }],
    ["fv-calcolo-finanziario", { progetto_id: RIGA }, { fv_progetti: [riga] }],
    ["rdo-ai-estrai-offerta", { rfq_supplier_id: RIGA }, { supplier_rfq_suppliers: [riga] }],
    ["sr-genera-pdf", { progetto_id: RIGA }, { sr_progetti: [riga] }],
  ] as Array<[string, unknown, Record<string, Riga[]>]>)("%s", async (funzione, corpo, seme) => {
    entra(personale({ vedeRiga: false }), seme);
    const no = await chiama(funzione, corpo);
    expect(no.stato, no.testo).toBe(404);
    expect(stato.schede).toEqual([AZIENDA]);
    expect(scritture()).toEqual([]);
    entra(personale({}), seme);
    const si = await chiama(funzione, corpo);
    expect(si.testo).not.toBe(no.testo);
    expect([401, 403], si.testo).not.toContain(si.stato);
  }, 20_000);

  // Qui la funzione non si può far girare (importa un pacchetto solo di Deno): si guarda l'ordine.
  it("computo-ai-extract lo chiede prima di cambiare lo stato del computo", () => {
    const f = readFileSync("supabase/functions/computo-ai-extract/index.ts", "utf8");
    const gestore = f.slice(f.search(/^(Deno\.)?serve\w*\(/m));
    const controllo = gestore.indexOf('"computo_uploads", upload.id, "Upload not found"');
    expect(controllo).toBeGreaterThan(gestore.indexOf("requireCompanyAccess("));
    expect(gestore.search(/\.(update|insert|upsert|delete)\(/)).toBeGreaterThan(controllo);
  });
});

describe("le altre funzioni riservate", () => {
  it.each([
    ["sdi-onboarding", { company_id: AZIENDA }],
    ["openapi-fatture-ricevute", { company_id: AZIENDA }],
    ["genera-duvri", { company_id: AZIENDA, order_id: RIGA }],
    ["whatsapp-costi-meta", { company_id: AZIENDA }],
    ["ai-biz-card-ocr", { company_id: AZIENDA, image_base64: "AA==", mime: "image/png", auto_create_contact: true }],
  ])("%s ferma chi non ha il permesso", async (funzione, corpo) => {
    entra(personale({}));
    const r = await chiama(funzione, corpo);
    expect(r, r.testo).toSatisfy(fermato);
    expect(scritture()).toEqual([]);
  });

  it("l'email a nome dell'azienda: il personale sì, il cliente del portale no", async () => {
    const corpo = { companyId: AZIENDA, to: "a@finto.it", precomputedSubject: "Prova", precomputedHtml: "<p>x</p>", precomputedText: "x", templateName: "welcome", props: {} };
    entra({ ruoli: ["customer"] });
    expect(await chiama("send-transactional-v2", corpo)).toSatisfy(fermato);
    entra(personale({}));
    const r = await chiama("send-transactional-v2", corpo);
    expect(fermato(r), r.testo).toBe(false);
  });

  // La chat manda oggetto e testo già scritti, senza modello: dal 01/09/2026 riceveva sempre 400.
  it("l'email scritta nella chat, senza modello, non viene rifiutata", async () => {
    const corpo = { companyId: AZIENDA, to: "a@finto.it", precomputedSubject: "Prova", precomputedHtml: "<p>x</p>", precomputedText: "x" };
    entra({ ruoli: ["customer"] });
    expect(await chiama("send-transactional-v2", corpo)).toSatisfy(fermato);
    entra(personale({}));
    const r = await chiama("send-transactional-v2", corpo);
    expect(fermato(r), r.testo).toBe(false);
    expect(r.testo).not.toContain("templateName required");
    expect((await chiama("send-transactional-v2", { ...corpo, precomputedSubject: " " })).testo).toContain("templateName required");
  });
});

describe("le letture AI sono per chi lavora in azienda", () => {
  it.each([
    [["customer"], false], [["customer", "company_staff"], true], [["salesperson"], true], [["employee"], true], [[], true],
  ] as Array<[string[], boolean]>)("ruoli %j", async (ruoli, passa) => {
    entra({ ruoli });
    vi.stubGlobal("Deno", { env: { get: () => "servizio" } });
    vi.resetModules();
    const { requireCompanyAccess } = await import("../../../supabase/functions/_shared/auth.ts");
    const esito = await requireCompanyAccess(stato.admin as never, UTENTE, AZIENDA, {}, { soloInterni: true }).then(() => true, (e: unknown) => { expect((e as Response).status).toBe(403); return false; });
    expect(esito).toBe(passa);
  });

  it.each(["ai-bank-statement-parser", "ai-council-orchestrator", "ai-customers-extract", "ai-ddt-analyzer", "ai-genera-automazione", "ai-genera-modello-sopralluogo", "ai-genera-preventivo-v2", "ai-importa-condizioni", "ai-listino-extract", "ai-tabella-finanziamento-extract", "automation-email-render", "computo-cronoprogramma", "ddt-ai-extract", "detta-testo", "distinta-leggi-documento", "document-ai-router", "fv-onboarding-cliente", "oda-leggi-documento", "parse-matrix-image", "silvio-extract-pdf", "silvio-transcribe-audio", "trascrizione-audio"])("%s lo chiede", (f) => {
    const chiamate = readFileSync(`supabase/functions/${f}/index.ts`, "utf8").match(/await requireCompanyAccess\([^;]*;/g) ?? [];
    expect(chiamate.length).toBeGreaterThan(0);
    for (const c of chiamate) expect(c).toContain("soloInterni: true");
  });
});

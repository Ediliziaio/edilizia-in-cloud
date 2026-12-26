/** Il dominio proprio di un'azienda: quando è pronto, chi può usarlo, cosa si apre. */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto, type Riga } from "../helpers/edgeFinto";
import { dominioProprioDaOrigine, esitoDominio, motivoDominioRifiutato, type ProveDominio } from "../../../supabase/functions/_shared/dominioProprio";
import { getBrandingForCompany } from "../../../supabase/functions/_shared/getBranding";
import { eDominioProprio } from "@/lib/marchio/indirizzi";
import { isValidCustomDomain } from "@/hooks/useBrandingByDomain";

const runtime = vi.hoisted(() => ({ db: null as unknown as DbMinimo, email: vi.fn(), genera: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => runtime.db }));
vi.mock("npm:@supabase/supabase-js@2.106.2", () => ({ createClient: () => runtime.db }));
vi.mock("@supabase/supabase-js", async (vero) => ({ ...(await vero<object>()), createClient: () => runtime.db }));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: (...a: unknown[]) => runtime.email(...a) }));
vi.mock("../../../supabase/functions/_shared/clienteSenzaAccesso.ts", () => ({ clienteSenzaAccesso: async () => false }));
vi.mock("../../../supabase/functions/_shared/withMetrics.ts", () => ({
  serveConMetriche: (_n: string, g: (r: Request) => Promise<Response>) => (globalThis as unknown as { Deno: { serve: (g: unknown) => void } }).Deno.serve(g),
}));

const DOMINIO = "gestionale.azienda.it";
const riga = (extra: Riga = {}): Riga => ({ company_id: "a", custom_domain: DOMINIO, custom_domain_cname: null, custom_domain_verified: true, is_active: true, ...extra });

async function gestore(nome: string, env: Record<string, string> = {}) {
  vi.resetModules();
  const d = denoFinto();
  const finto = d.finto as unknown as { env: { get: (k: string) => string | undefined } };
  const prima = finto.env.get.bind(finto.env);
  finto.env.get = (k) => (k in env ? env[k] : k.startsWith("CLOUDFLARE") || k === "SITE_URL" ? undefined : prima(k));
  vi.stubGlobal("Deno", d.finto);
  const file = `../../../supabase/functions/${nome}/index.ts`;
  await import(/* @vite-ignore */ file);
  return d.gestore() as (r: Request) => Promise<Response>;
}
const richiesta = (corpo: unknown) => new Request("https://server.invalid/f", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer t" }, body: JSON.stringify(corpo),
});

beforeEach(() => {
  runtime.db = new DbMinimo();
  runtime.email.mockReset();
  runtime.genera.mockReset().mockResolvedValue({
    data: { user: { id: "u" }, properties: { action_link: "https://supabase.invalid/verify", hashed_token: "cod/ice" } }, error: null,
  });
  Object.assign(runtime.db, { auth: { getUser: async (): Promise<unknown> => ({ data: { user: { id: "u" } }, error: null }), admin: { generateLink: runtime.genera } } });
  runtime.db.tabelle.profiles = [{ id: "u", company_id: "a", email: "mario@azienda.it", first_name: "Mario" }];
  runtime.db.tabelle.user_roles = [{ user_id: "u", role: "company_admin" }];
  runtime.db.tabelle.company_branding = [riga()];
});
afterEach(() => vi.unstubAllGlobals());

describe("link delle email", () => {
  const sito = async () => (await getBrandingForCompany(runtime.db, "a")).siteUrl;
  it("usano il dominio solo quando è verificato e attivo", async () => {
    expect(await sito()).toBe(`https://${DOMINIO}`);
    runtime.db.tabelle.company_branding = [riga({ custom_domain_verified: false })];
    expect(await sito()).toBe("https://app.ediliziaincloud.com");
    runtime.db.tabelle.company_branding = [riga({ is_active: false })];
    expect(await sito()).toBe("https://app.ediliziaincloud.com");
  });
});

describe("indirizzo di ritorno", () => {
  it("vale solo il dominio verificato di quell'azienda, in https e senza porta", async () => {
    expect(await dominioProprioDaOrigine(runtime.db, "a", `https://${DOMINIO}`)).toBe(`https://${DOMINIO}`);
    for (const [azienda, origine] of [["b", `https://${DOMINIO}`], ["a", "https://altro.azienda.it"], ["a", `http://${DOMINIO}`],
      ["a", `https://${DOMINIO}:8443`], ["a", `https://${DOMINIO}@ladro.it`], [null, `https://${DOMINIO}`], ["a", "null"]] as const) {
      expect(await dominioProprioDaOrigine(runtime.db, azienda, origine), String(origine)).toBeNull();
    }
  });
});

describe("recupero password (gestore vero)", () => {
  const chiedi = async (redirect_to: string) => {
    const g = await gestore("reset-password-branded");
    expect((await g(richiesta({ email: "mario@azienda.it", redirect_to }))).status).toBe(200);
    return { html: String(runtime.email.mock.calls[0][0].html), ritorno: runtime.genera.mock.calls[0][0].options.redirectTo };
  };
  it("dal proprio dominio il link apre il proprio dominio", async () => {
    expect((await chiedi(`https://${DOMINIO}`)).html).toContain(`https://${DOMINIO}/reset-password#token_hash=cod%2Fice&type=recovery`);
  });
  it("il dominio di un'altra azienda non riceve mai il codice", async () => {
    runtime.db.tabelle.company_branding = [riga({ company_id: "b" })];
    const { html, ritorno } = await chiedi(`https://${DOMINIO}`);
    expect(html).not.toContain(DOMINIO);
    expect(html).not.toContain("cod%2Fice");
    expect(ritorno).toBe("https://app.ediliziaincloud.com/reset-password");
  });
  it("dai nostri indirizzi tutto come prima", async () => {
    const { html, ritorno } = await chiedi("https://admin.ediliziaincloud.com");
    expect(html).toContain("https://supabase.invalid/verify");
    expect(ritorno).toBe("https://admin.ediliziaincloud.com/reset-password");
  });
});

describe("verifica del dominio (gestore vero)", () => {
  const CHIAVI = { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "c" };
  function rete(p: { cname?: string; stato?: string; assente?: boolean; sito?: boolean }) {
    const chiamate: string[] = [];
    vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => {
      chiamate.push(`${i?.method ?? "GET"} ${u}`);
      if (u.includes("dns-query")) return Response.json({ Answer: p.cname ? [{ type: 5, data: `${p.cname}.` }, { type: 1, data: "1.2.3.4" }] : [] });
      if (u.includes("api.cloudflare.com")) {
        return p.assente && !i?.method ? new Response("{}", { status: 404 }) : Response.json({ result: { status: p.stato ?? "active" } });
      }
      return p.sito ? Response.json({ minima: "2026-11-25" }) : new Response("522", { status: 522 });
    });
    return chiamate;
  }
  const verifica = async () => {
    runtime.db.tabelle.company_branding = [riga({ custom_domain_verified: false })];
    const g = await gestore("verify-custom-domain", CHIAVI);
    const esito = await (await g(richiesta({ company_id: "a" }))).json();
    return { esito, salvato: runtime.db.tabelle.company_branding[0].custom_domain_verified };
  };
  it("DNS giusto ma sito non ancora aperto: non è verificato", async () => {
    rete({ cname: "edilizia-in-cloud.pages.dev", stato: "pending" });
    const r = await verifica();
    expect(r.esito).toMatchObject({ verified: false, error: expect.stringContaining("in preparazione") });
    expect(r.salvato).toBe(false);
  });
  it("sito aperto in https: verificato e salvato", async () => {
    rete({ cname: "edilizia-in-cloud.pages.dev", sito: true });
    expect(await verifica()).toEqual({ esito: { verified: true }, salvato: true });
  });
  it("mancava nel progetto Cloudflare: lo aggiunge", async () => {
    const chiamate = rete({ cname: "edilizia-in-cloud.pages.dev", assente: true, stato: "initializing" });
    expect((await verifica()).salvato).toBe(false);
    expect(chiamate.some((c) => c.startsWith("POST ") && c.endsWith("/domains"))).toBe(true);
  });
  it("dice cosa manca: CNAME, destinazione, nuvola arancione, CAA", () => {
    const base: ProveDominio = { cname: null, cnameAtteso: "x.pages.dev", haIndirizzo: false, cloudflare: null, sitoRisponde: false };
    expect(esitoDominio(base).error).toContain("non si vede ancora");
    expect(esitoDominio({ ...base, cname: "y.it" }).error).toContain("punta a y.it");
    expect(esitoDominio({ ...base, haIndirizzo: true }).error).toContain("nuvola grigia");
    expect(esitoDominio({ ...base, cname: "x.pages.dev", cloudflare: { status: "error" } }).error).toContain("CAA");
  });
});

describe("quali domini", () => {
  it("dominio nudo e www no, un indirizzo dedicato sì", () => {
    for (const d of ["azienda.it", "www.azienda.it"]) {
      expect(motivoDominioRifiutato(d), d).toBeTruthy();
      expect(isValidCustomDomain(d), d).toBe(false);
    }
    expect(motivoDominioRifiutato(DOMINIO)).toBeNull();
    expect(isValidCustomDomain(DOMINIO)).toBe(true);
  });
  it("nostri indirizzi, anteprime e macchina locale non sono domini propri", () => {
    for (const h of ["www.ediliziaincloud.com", "ediliziaincloud.it", "a.edilizia-in-cloud.pages.dev", "localhost", "127.0.0.1", "192.168.1.4"]) {
      expect(eDominioProprio(h), h).toBe(false);
    }
    for (const h of [DOMINIO, "finta-ediliziaincloud.com"]) expect(eDominioProprio(h), h).toBe(true);
  });
});

describe("filtro del sito", () => {
  it("sul dominio proprio si apre l'app, mai la nostra home, e i motori restano fuori", async () => {
    const file = join(__dirname, "../../../functions/_middleware.js");
    const { onRequest } = await import(/* @vite-ignore */ file);
    const chiedi = (ua: string) => onRequest({
      request: new Request(`https://${DOMINIO}/`, { headers: { "user-agent": ua } }),
      next: async () => new Response("APP"),
      env: { ASSETS: { fetch: async () => new Response('<meta name="x-prerendered">HOME') } }, waitUntil: () => {},
    });
    const browser = await chiedi("Mozilla/5.0 Chrome/140");
    expect(await browser.text()).toBe("APP");
    expect(browser.headers.get("X-Robots-Tag")).toContain("noindex");
    expect((await chiedi("Googlebot/2.1")).status).toBe(403);
  });
});

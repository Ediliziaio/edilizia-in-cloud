import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AccessoNegato } from "../../../supabase/functions/_shared/gpsGeotab";
import { sosteWebfleet, TroppePresto } from "../../../supabase/functions/_shared/gpsWebfleet";

const m = vi.hoisted(() => ({
  gestisci: null as unknown as (r: Request) => Promise<Response>, connessione: null as null | Record<string, unknown>, soste: new Map<string, Record<string, unknown>>(),
}));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({ serveConMetricheRapida: (_n: string, f: typeof m.gestisci) => { m.gestisci = f; } }));
vi.mock("../../../supabase/functions/_shared/effectiveCompany.ts", () => ({ resolveEffectiveCompanyId: async () => "az" }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getUser: async (t: string) => ({ data: { user: { id: t } } }) },
  rpc: async (n: string, a: Record<string, unknown>) => ({ data: n === "gps_prendi" ? (m.connessione ? [m.connessione] : []) : a.p_user === "capo", error: null as null }),
  from: (t: string) => {
    const catena: Record<string, unknown> = { eq: () => catena, lt: () => catena, then: (ok: (v: unknown) => unknown) => ok({ error: null }) };
    return {
      upsert: async (v: unknown) => { if (t === "gps_connessioni") m.connessione = v as Record<string, unknown>; else for (const s of v as Record<string, unknown>[]) m.soste.set(String(s.chiave), s); return { error: null as null }; },
      delete: () => catena, update: (o: Record<string, unknown>) => { Object.assign(m.connessione!, o); return catena; },
    };
  },
}) }));

const accesso = { archivio: "ditta", utente: "lettore", password: "pàss", chiave: "k-1" };
const al = new Date("2026-11-20T18:00:00Z"), dal = new Date("2026-10-20T18:00:00Z");
const furgoni = [{ objectno: "001", objectuid: "1-A", objectname: "Ducato", licenseplatenumber: "GF 482 KD" }, { objectno: "002", objectuid: "1-B", objectname: "Daily" }];
const viaggio = (tripid: string, da: string, a: string, o: Record<string, unknown> = {}) => ({ tripid, tripmode: 2, objectno: "001", objectuid: "1-A", start_time: da, end_time: a, end_latitude: 45070000, end_longitude: 7680000, ...o });
const finto = (viaggi: unknown[], viste: { url: URL; auth: string | null }[] = []) => async (u: string | URL | Request, i?: RequestInit) => {
  const url = new URL(String(u)); viste.push({ url, auth: new Headers(i?.headers).get("authorization") });
  return Response.json(url.searchParams.get("action") === "showVehicleReportExtern" ? furgoni : viaggi);
};
const errore = (codice: number, inTesta = true) => async () => new Response(`${codice}, descrizione`, { headers: inTesta ? { "X-Webfleet-Errorcode": String(codice) } : {} });

describe("soste da Webfleet", () => {
  it("la sosta va dalla fine di un viaggio all'inizio del successivo dello stesso furgone", async () => {
    const viste: { url: URL; auth: string | null }[] = [];
    const soste = await sosteWebfleet(accesso, dal, al, finto([
      viaggio("12", "2026-11-20T11:00:00+01:00", "2026-11-20T11:30:00+01:00"), // arrivano in disordine
      viaggio("11", "2026-11-20T07:00:00Z", "2026-11-20T08:00:00Z"),
      viaggio("20", "2026-11-20T08:10:00Z", "2026-11-20T09:00:00Z", { objectno: "002", objectuid: "1-B" }),
    ], viste));
    expect(soste.find((s) => s.chiave === "webfleet:11")).toEqual({ chiave: "webfleet:11", targa: "GF 482 KD", nome: "Ducato", arrivo: "2026-11-20T08:00:00.000Z", partenza: "2026-11-20T10:00:00.000Z", lat: 45.07, lng: 7.68 });
    expect(soste.find((s) => s.chiave === "webfleet:12")?.partenza).toBe(al.toISOString());
    expect(soste.find((s) => s.chiave === "webfleet:20")).toMatchObject({ targa: null, nome: "Daily" });
    // Utente e password mai nell'indirizzo; il periodo sta sotto il mese.
    expect(viste.map((v) => v.url.host)).toEqual(["csv.webfleet.com", "csv.webfleet.com"]);
    expect(viste[1].url.search).not.toMatch(/lettore|p%C3%A0ss/);
    expect(new TextDecoder().decode(Uint8Array.from(atob(viste[1].auth!.slice(6)), (c) => c.charCodeAt(0)))).toBe("lettore:pàss");
    expect(viste[1].url.searchParams.get("rangefrom_string")).toBe("2026-10-23T18:00:00.000Z");
  });
  it("scarta soste brevi, viaggi privati e punti vuoti", async () => {
    expect(await sosteWebfleet(accesso, dal, al, finto([
      viaggio("1", "2026-11-20T07:00:00Z", "2026-11-20T08:00:00Z"), viaggio("2", "2026-11-20T08:05:00Z", "2026-11-20T09:00:00Z", { tripmode: 1 }),
      viaggio("3", "2026-11-20T10:00:00Z", "2026-11-20T11:00:00Z", { end_latitude: null, end_longitude: null }),
    ]))).toEqual([]);
  });
  it("capisce gli errori, nell'intestazione o nel testo", async () => {
    await expect(sosteWebfleet(accesso, dal, al, errore(1106))).rejects.toBeInstanceOf(AccessoNegato);
    await expect(sosteWebfleet(accesso, dal, al, errore(1143, false))).rejects.toBeInstanceOf(AccessoNegato);
    await expect(sosteWebfleet(accesso, dal, al, errore(8014))).rejects.toThrow("non è abilitato");
    await expect(sosteWebfleet(accesso, dal, al, errore(8011))).rejects.toBeInstanceOf(TroppePresto);
    await expect(sosteWebfleet(accesso, dal, al, errore(9999))).rejects.toThrow("non risponde");
    expect(await sosteWebfleet(accesso, dal, al, errore(63))).toEqual([]);
  });
});

describe("la funzione gps-mezzi con Webfleet", () => {
  const chiama = async (corpo: unknown, h: Record<string, string>) => { const r = await m.gestisci(new Request("https://p.supabase.co/gps-mezzi", { method: "POST", headers: h, body: JSON.stringify(corpo) })); return { status: r.status, ...(await r.json() as Record<string, unknown>) }; };
  beforeAll(async () => {
    vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chiave-del-server-lunga-almeno-32-caratteri", CRON_SECRET: "cron" } as Record<string, string>)[k] } });
    await import("../../../supabase/functions/gps-mezzi/index");
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("collega, cifra, e il giro automatico rientra con gli stessi accessi", async () => {
    const viste: { url: URL; auth: string | null }[] = [], ora = Date.now(), quando = (h: number) => new Date(ora - h * 3_600_000).toISOString();
    vi.stubGlobal("fetch", finto([viaggio("77", quando(6), quando(5))], viste));
    const corpo = { azione: "collega", fornitore: "webfleet", ...accesso };
    expect(await chiama(corpo, { Authorization: "Bearer altro" })).toMatchObject({ status: 403 });
    expect(await chiama({ ...corpo, chiave: "" }, { Authorization: "Bearer capo" })).toMatchObject({ status: 400 });
    expect(await chiama(corpo, { Authorization: "Bearer capo" })).toMatchObject({ status: 200, soste: 1 });
    expect(m.connessione).toMatchObject({ fornitore: "webfleet", stato: "collegato" });
    expect(JSON.stringify(m.connessione)).not.toMatch(/pàss|k-1/);
    expect(await chiama({ azione: "giro" }, {})).toMatchObject({ status: 401 });
    viste.length = 0;
    expect(await chiama({ azione: "giro" }, { "x-cron-secret": "cron" })).toMatchObject({ aziende: 1 });
    expect(viste[0].url.searchParams.get("apikey")).toBe("k-1");
    expect(m.soste.size).toBe(1);
    vi.stubGlobal("fetch", errore(1106));
    await chiama({ azione: "giro" }, { "x-cron-secret": "cron" });
    expect(m.connessione).toMatchObject({ stato: "da_ricollegare" });
  });
});

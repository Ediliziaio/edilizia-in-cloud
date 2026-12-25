import { afterEach, expect, it, vi } from "vitest";
import { fetchWithTimeout } from "@/integrations/supabase/timedFetch";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(["auth/v1/token", "rest/v1/profiles"])("interrompe anche il corpo bloccato di %s", async path => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async (_input, init: RequestInit) =>
    new Response(new ReadableStream({
      start(controller) {
        init.signal!.addEventListener("abort", () => controller.error(init.signal!.reason));
      },
    }), { headers: { "content-type": "application/json" } })));
  const input = "https://example.supabase.co/" + path;
  const result = fetchWithTimeout(input).then(r => r.text()).catch(err => err.name);
  await vi.advanceTimersByTimeAsync(25_001);
  expect(await result).toBe("TimeoutError");
});

it("mantiene stato, intestazioni e contenuto degli errori HTTP", async () => {
  vi.stubGlobal("fetch", async () => Response.json({code: "bad_jwt"}, {status: 403}));
  const res = await fetchWithTimeout("https://example.supabase.co/auth/v1/user");
  expect(res.status).toBe(403);
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(await res.json()).toEqual({code: "bad_jwt"});
});

it("due letture contabili per volta, sessione e scritture passano subito, la coda è annullabile", async () => {
  const chiamate: string[] = [];
  let sblocca!: () => void;
  const attesa = new Promise<void>(resolve => { sblocca = resolve; });
  vi.stubGlobal("fetch", async (url: string) => {
    chiamate.push(url);
    if (url.includes("cg_get")) await attesa;
    return Response.json({});
  });
  const base = "https://example.supabase.co/rest/v1/rpc/";
  const abort = new AbortController();
  const prime = ["cg_get_ce_safe","cg_get_sp_safe"].map(n => fetchWithTimeout(base+n));
  const terza = fetchWithTimeout(base+"cg_get_rating_safe", {signal:abort.signal});
  const quarta = fetchWithTimeout(base+"cg_get_bep_safe");
  await fetchWithTimeout("https://example.supabase.co/auth/v1/user");
  await fetchWithTimeout(base+"cg_registra_rimanenza_lavori",{method:"POST"});
  expect(chiamate).toHaveLength(4);
  abort.abort();
  await expect(terza).rejects.toMatchObject({name:"AbortError"});
  sblocca();
  await Promise.all([...prime,quarta]);
  expect(chiamate).toHaveLength(5);
  expect(chiamate.at(-1)).toBe(base+"cg_get_bep_safe");
});

it("accoda anche il periodo con fonti e totali e lascia libero il rinnovo", async () => {
  const chiamate: string[] = [];
  let sblocca!: () => void;
  const attesa = new Promise<void>(resolve => { sblocca = resolve; });
  vi.stubGlobal("fetch", async (url: string) => {
    chiamate.push(url);
    if (url.includes("scadenzario_")) await attesa;
    return Response.json({});
  });
  const base = "https://example.supabase.co/rest/v1/rpc/scadenzario_";
  const rinnovo = "https://example.supabase.co/auth/v1/token";
  const letture = ["fonti", "totali", "periodo?select=id"].map(nome =>
    fetchWithTimeout(base + nome, { method: "POST" }));
  await fetchWithTimeout(rinnovo, { method: "POST" });
  const prima = [...chiamate];
  sblocca();
  await Promise.all(letture);
  expect(prima.sort()).toEqual([base + "fonti", base + "totali", rinnovo].sort());
  expect(chiamate.at(-1)).toBe(base + "periodo?select=id");
});
it.each(["profiles", "user_roles"])("recupera la lettura di %s durante il caricamento dello schema", async path => {
  vi.useFakeTimers();
  const api = vi.fn().mockResolvedValueOnce(Response.json({code:"PGRST002"},{status:503}))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch",api);
  const pending = fetchWithTimeout("http://localhost/rest/v1/"+path+"?select=id");
  await vi.advanceTimersByTimeAsync(501);
  expect(await (await pending).json()).toEqual([]);
  expect(api).toHaveBeenCalledTimes(2);
});

it.each(["POST","PATCH","DELETE"])("non ripete %s su errore di schema", async method => {
  const api=vi.fn(async()=>Response.json({code:"PGRST002"},{status:503}));
  vi.stubGlobal("fetch",api);
  expect((await fetchWithTimeout("http://localhost/rest/v1/profiles",{method})).status).toBe(503);
  expect(api).toHaveBeenCalledTimes(1);
});

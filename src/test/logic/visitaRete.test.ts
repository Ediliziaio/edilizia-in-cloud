import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileRichiesti, installaGuardia, strada } from "@/lib/visita/rete";
import { paginaPersonale, type Visita } from "@/lib/visita/visita";

const BASE = "https://progetto.supabase.co";
const u = (p: string) => new URL(p, BASE);

describe("«Vedi come»: che cosa può uscire dal browser", () => {
  it.each([
    ["GET", "/rest/v1/orders?select=id", "visita"], ["HEAD", "/rest/v1/orders", "visita"], ["POST", "/rest/v1/rpc/una_funzione", "visita"],
    ["POST", "/rest/v1/orders", "vietata"], ["PATCH", "/rest/v1/orders?id=eq.1", "vietata"], ["DELETE", "/rest/v1/orders", "vietata"],
    ["PATCH", "/rest/v1/rpc/una_funzione", "vietata"],
    ["GET", "/auth/v1/user", "utente"], ["PUT", "/auth/v1/user", "vietata"], ["POST", "/auth/v1/token?grant_type=refresh_token", "vietata"],
    ["POST", "/auth/v1/logout?scope=global", "uscita"], ["GET", "/auth/v1/factors", "vietata"],
    ["POST", "/functions/v1/email-send", "vietata"], ["GET", "/functions/v1/qualcosa", "vietata"],
    ["GET", "/storage/v1/object/public/loghi/a.png", "passa"], ["GET", "/storage/v1/object/sign/orders/a.pdf?token=x", "passa"],
    ["POST", "/storage/v1/object/sign/orders/a.pdf", "file"], ["POST", "/storage/v1/object/sign/orders", "file"],
    ["GET", "/storage/v1/object/orders/a.pdf", "file"], ["GET", "/storage/v1/object/authenticated/orders/a.pdf", "file"],
    ["POST", "/storage/v1/object/orders/a.pdf", "vietata"], ["DELETE", "/storage/v1/object/orders", "vietata"], ["POST", "/storage/v1/object/list/orders", "vietata"],
  ])("%s %s → %s", (metodo, percorso, esito) => expect(strada(u(percorso), metodo, BASE)).toBe(esito));

  it("fuori da Supabase si legge e basta", () => {
    expect(strada(new URL("https://altro.example/x"), "GET", BASE)).toBe("passa");
    expect(strada(new URL("https://altro.example/x"), "POST", BASE)).toBe("vietata");
  });
  it("riconosce il file chiesto, anche con spazi e cartelle", () => {
    expect(fileRichiesti(u("/storage/v1/object/sign/orders/a%20b/c.pdf"), "POST")).toEqual({ bucket: "orders", percorsi: ["a b/c.pdf"] });
    expect(fileRichiesti(u("/storage/v1/render/image/authenticated/orders/x/y.jpg"), "GET")).toEqual({ bucket: "orders", percorsi: ["x/y.jpg"] });
  });
  it("le pagine personali sono posta, chat e Silvio, non le altre", () => {
    for (const p of ["/azienda/chat", "/azienda/email/ai", "/azienda/silvio-ai/attivita", "/campo/chat"]) expect(paginaPersonale(p)).toBe(true);
    for (const p of ["/azienda/attivita", "/azienda/emails", "/azienda/ordini/chat", "/campo"]) expect(paginaPersonale(p)).toBe(false);
  });
});

describe("«Vedi come»: la guardia montata", () => {
  const originali = { fetch: window.fetch, open: window.open, ws: window.WebSocket, xhr: XMLHttpRequest.prototype.open };
  const testi = { fascia: "F", fino: "", esci: "Esci", bloccato: "Sola lettura", personale: "", personaleTitolo: "" };
  const replace = vi.fn();
  const memoria = { setItem: vi.fn() } as unknown as Storage;
  let stato: unknown;
  let risposta: () => Response;
  let vero: ReturnType<typeof vi.fn>;
  const ok = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { "content-type": "application/json" } });
  const chiamate = (parte: string) => vero.mock.calls.filter(([x]) => String(x).includes(parte));

  beforeEach(() => {
    replace.mockClear();
    stato = { persona: "p1", in_visita: true, sola_lettura: true };
    risposta = () => ok([{ id: 1 }]);
    vero = vi.fn(async (x: RequestInfo | URL, init?: RequestInit) => {
      const url = String(x);
      if (url.includes("visita_stato")) return ok(stato);
      if (url.includes("visita_termina")) return ok(null);
      if (url.includes("visita_file_leggibili")) return ok(["mio.pdf"]);
      if (url.includes("/object/sign/")) return ok(JSON.parse(String(init?.body)).paths?.map((path: string) => ({ path, signedURL: "/firmato", error: null as unknown })) ?? { signedURL: "/firmato" });
      return risposta();
    });
    window.fetch = vero as unknown as typeof fetch;
    vi.stubGlobal("location", { href: "https://app.test/azienda", origin: "https://app.test", replace });
    installaGuardia({
      id: "v1", segreto: "s1", token: "token-admin", personaId: "p1", nome: "Bruno", utente: { id: "p1" }, creato: Date.now(),
      fine: Date.now() + 60_000, avvio: "/azienda", ritorno: "/azienda/impostazioni", testi, memoriaVera: memoria,
    } as Visita, BASE, "chiave");
  });
  afterEach(() => {
    window.fetch = originali.fetch; window.open = originali.open; window.WebSocket = originali.ws; XMLHttpRequest.prototype.open = originali.xhr;
    vi.unstubAllGlobals();
  });

  it("le letture partono con l'intestazione, dopo aver verificato chi siamo", async () => {
    await fetch(`${BASE}/rest/v1/orders`, { headers: { Authorization: "Bearer x" } });
    expect(String(vero.mock.calls[0][0])).toContain("visita_stato");
    const h = new Headers(vero.mock.calls[1][1].headers);
    expect(h.get("x-visita")).toBe("v1.s1");
    expect(h.get("authorization")).toBe("Bearer x");
  });

  it("se il database non cambia identità non arriva nessun dato e si esce", async () => {
    stato = { persona: "admin", in_visita: false, sola_lettura: false };
    const esito = await Promise.race([fetch(`${BASE}/rest/v1/orders`), new Promise((r) => setTimeout(() => r("sospesa"), 50))]);
    expect(esito).toBe("sospesa");
    expect(chiamate("/orders")).toHaveLength(0);
    expect(memoria.setItem).toHaveBeenCalledWith("eic_visita_finita", "non_riuscita");
    expect(replace).toHaveBeenCalledWith("/azienda/impostazioni");
  });

  it("scritture, invii e rinnovi non lasciano il browser", async () => {
    for (const [p, method] of [["/rest/v1/orders", "POST"], ["/functions/v1/email-send", "POST"], ["/auth/v1/token", "POST"]]) {
      const r = await fetch(BASE + p, { method });
      expect(r.status).toBe(403);
      expect((await r.json()).message).toBe("Sola lettura");
    }
    expect(vero).not.toHaveBeenCalled();
    expect(() => new XMLHttpRequest().open("PUT", `${BASE}/storage/v1/object/orders/a.pdf`)).toThrow("Sola lettura");
  });

  it("una funzione che prova a scrivere dice «sola lettura» in parole semplici", async () => {
    risposta = () => ok({ code: "25006", message: "cannot execute UPDATE in a read-only transaction" }, 405);
    expect((await (await fetch(`${BASE}/rest/v1/rpc/salva`, { method: "POST" })).json()).message).toBe("Sola lettura");
  });

  it("visita finita dal server: si chiude e si torna indietro, una volta sola", async () => {
    risposta = () => ok({ code: "PT403", message: "VISITA_FINITA" }, 403);
    void fetch(`${BASE}/rest/v1/orders`); void fetch(`${BASE}/rest/v1/tasks`);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(chiamate("visita_termina")).toHaveLength(1);
    expect(new Headers(chiamate("visita_termina")[0][1].headers).has("x-visita")).toBe(false);
  });

  it("l'utente è la persona e «Esci» dall'app chiude la visita, non l'accesso dell'amministratore", async () => {
    expect(await (await fetch(`${BASE}/auth/v1/user`)).json()).toEqual({ id: "p1" });
    void fetch(`${BASE}/auth/v1/logout`, { method: "POST" });
    expect(replace).toHaveBeenCalled();
    expect(chiamate("logout")).toHaveLength(0);
  });

  it("i file: solo quelli della persona, nello stesso ordine", async () => {
    expect((await fetch(`${BASE}/storage/v1/object/sign/orders/altrui.pdf`, { method: "POST", body: "{}" })).status).toBe(400);
    const r = await (await fetch(`${BASE}/storage/v1/object/sign/orders`, { method: "POST", body: JSON.stringify({ expiresIn: 60, paths: ["altrui.pdf", "mio.pdf"] }) })).json();
    expect(r.map((x: { path: string; signedURL: string | null }) => [x.path, !!x.signedURL])).toEqual([["altrui.pdf", false], ["mio.pdf", true]]);
    expect(JSON.parse(String(chiamate("/object/sign/")[0][1].body)).paths).toEqual(["mio.pdf"]);
  });

  it("la scheda ricorda la visita aperta, così chi torna la chiude anche se la ricarica ha troncato la richiesta", () => {
    expect(memoria.setItem).toHaveBeenCalledWith("eic_visita_aperta", "v1");
  });

  it("niente tempo reale", () => {
    const ws = new WebSocket("wss://progetto.supabase.co/realtime/v1/websocket");
    expect(ws.readyState).toBe(0);
    expect(ws).not.toBeInstanceOf(originali.ws);
  });
});

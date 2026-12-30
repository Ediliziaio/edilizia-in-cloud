import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { creaBloccoSessione } from "@/integrations/supabase/bloccoSessione";
import { creaFetchRinnovoUnico } from "@/integrations/supabase/rinnovoUnico";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ora = () => Math.floor(Date.now() / 1000);
const sessione = (id: string, codice: string, dura = 3600) => ({
  access_token: `x.${btoa(JSON.stringify({ session_id: id }))}.x`, refresh_token: codice, expires_at: ora() + dura, token_type: "bearer", user: { id },
});

describe("un rinnovo vecchio non riporta indietro la sessione", () => {
  let salvata: string | null;
  const rete = vi.fn();
  const spedisci = creaFetchRinnovoUnico(rete as unknown as typeof fetch, { getItem: () => salvata });
  const rinnova = (codice: string) => spedisci("https://prova.supabase.co/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: codice }) });
  const ok = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200 });
  beforeEach(() => { rete.mockReset(); });

  it("rinnovo normale: passa intatto", async () => {
    salvata = JSON.stringify(sessione(ID_A, "n0", -10));
    rete.mockResolvedValue(ok(sessione(ID_A, "n1")));
    expect(await (await rinnova("n0")).json()).toMatchObject({ refresh_token: "n1" });
    expect(rete).toHaveBeenCalledTimes(1);
  });

  it("mentre era ferma un'altra scheda ha rinnovato: vale quella, sia con risposta buona sia con errore", async () => {
    for (const vecchia of [ok(sessione(ID_A, "v1")), new Response("{}", { status: 400 })]) {
      salvata = JSON.stringify(sessione(ID_A, "v0", -10));
      rete.mockImplementationOnce(async () => { salvata = JSON.stringify(sessione(ID_A, "v5")); return vecchia; });
      const r = await rinnova("v0");
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ refresh_token: "v5" });
    }
  });

  it("il codice superato non si rispedisce: il server chiuderebbe l'accesso dappertutto", async () => {
    salvata = JSON.stringify(sessione(ID_A, "r0", -10));
    rete.mockRejectedValueOnce(new TypeError("rete"));
    await expect(rinnova("r0")).rejects.toThrow("rete");
    salvata = JSON.stringify(sessione(ID_A, "r3"));
    expect(await (await rinnova("r0")).json()).toMatchObject({ refresh_token: "r3" });
    expect(rete).toHaveBeenCalledTimes(1);
    // Scaduta anche quella salvata: si parte dall'ultimo codice.
    salvata = JSON.stringify(sessione(ID_A, "r3", -10));
    rete.mockResolvedValueOnce(ok(sessione(ID_A, "r4")));
    await rinnova("r0");
    expect(JSON.parse(rete.mock.calls[1][1].body)).toEqual({ refresh_token: "r3" });
  });

  it("nel frattempo si è usciti: resta uscito", async () => {
    salvata = JSON.stringify(sessione(ID_A, "u0", -10));
    rete.mockImplementationOnce(async () => { salvata = null; return ok(sessione(ID_A, "u1")); });
    const r = await rinnova("u0");
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error_code: "refresh_token_not_found" });
  });

  it("nel frattempo è entrato un altro (magari col codice di verifica ancora da dare): la sua sessione non si passa a nessuno", async () => {
    salvata = JSON.stringify(sessione(ID_A, "p0", -10));
    rete.mockImplementationOnce(async () => { salvata = JSON.stringify(sessione(ID_B, "q0")); return ok(sessione(ID_A, "p1")); });
    const r = await rinnova("p0");
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain("q0");
  });

  it("codice arrivato da fuori e richieste diverse: non si toccano", async () => {
    salvata = JSON.stringify(sessione(ID_A, "z0"));
    rete.mockImplementation(async () => ok({ mio: true }));
    expect(await (await rinnova("da-un-altro-sottodominio")).json()).toEqual({ mio: true });
    expect(await (await spedisci("https://prova.supabase.co/auth/v1/token?grant_type=password", { method: "POST", body: "{}" })).json()).toEqual({ mio: true });
    expect(await (await spedisci("https://prova.supabase.co/rest/v1/orders")).json()).toEqual({ mio: true });
  });
});

/** Web Locks quanto basta: coda, `ifAvailable`, `steal`, `query`. Ogni scheda ha il suo `clientId`. */
function lucchetti() {
  type Presa = { id: string; perdi: (e: Error) => void };
  const tenuti = new Map<string, Presa>();
  const code = new Map<string, Array<() => void>>();
  const avanti = (n: string) => { if (!tenuti.has(n)) code.get(n)?.shift()?.(); };
  return (id: string) => ({
    query: async () => ({ held: [...tenuti].map(([name, p]) => ({ name, clientId: p.id })), pending: [] as unknown[] }),
    request: (nome: string, o: { ifAvailable?: boolean; steal?: boolean }, fn: (l: unknown) => unknown) => new Promise((si, no) => {
      const prendi = () => {
        const presa: Presa = { id, perdi: no };
        tenuti.set(nome, presa);
        void (async () => fn({ name: nome }))().then(si, no).finally(() => { if (tenuti.get(nome) === presa) { tenuti.delete(nome); avanti(nome); } });
      };
      if (o.steal) { tenuti.get(nome)?.perdi(new DOMException("tolto", "AbortError")); prendi(); }
      else if (!tenuti.has(nome)) prendi();
      else if (o.ifAvailable) void (async () => fn(null))().then(si, no);
      else code.set(nome, [...(code.get(nome) ?? []), prendi]);
    }),
  });
}

describe("il lucchetto della sessione fra le schede", () => {
  const tempi = { attesaMs: 30, rispostaMs: 40, massimoMs: 100_000 };
  const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  afterEach(() => vi.unstubAllGlobals());

  it("chi lo tiene non risponde: si toglie, chi aspetta passa in ordine e uno alla volta", async () => {
    const scheda = lucchetti();
    let sblocca = () => {};
    void scheda("ferma").request("s", {}, () => new Promise<void>((ok) => { sblocca = ok; })).catch(() => {});
    vi.stubGlobal("navigator", { locks: scheda("viva") });
    const blocco = creaBloccoSessione(tempi);
    const passi: string[] = [];
    let insieme = 0;
    await Promise.all(["1", "2", "3"].map((n) => blocco("s", -1, async () => {
      expect(++insieme).toBe(1); await pausa(5); passi.push(n); insieme--;
    })));
    expect(passi).toEqual(["1", "2", "3"]);
    sblocca();
  });

  it("chi lo tiene è vivo e lento: si aspetta, non glielo si toglie", async () => {
    const scheda = lucchetti();
    vi.stubGlobal("navigator", { locks: scheda("lenta") });
    const lenta = creaBloccoSessione(tempi);
    let finito = false;
    const lungo = lenta("v", -1, async () => { await pausa(400); finito = true; return "fatto"; });
    await pausa(10);
    vi.stubGlobal("navigator", { locks: scheda("altra") });
    const altra = creaBloccoSessione(tempi);
    expect(await altra("v", -1, async () => finito)).toBe(true);
    expect(await lungo).toBe("fatto");
  });

  it("il controllo periodico non aspetta: se è occupato lascia perdere, con l'errore che supabase-js conosce", async () => {
    const scheda = lucchetti();
    void scheda("altra").request("p", {}, () => pausa(200));
    vi.stubGlobal("navigator", { locks: scheda("mia") });
    await expect(creaBloccoSessione(tempi)("p", 0, async () => 1)).rejects.toMatchObject({ isAcquireTimeout: true });
  });

  it("un errore del lavoro arriva a chi l'ha chiesto, e senza Web Locks si lavora lo stesso", async () => {
    vi.stubGlobal("navigator", { locks: lucchetti()("x") });
    const blocco = creaBloccoSessione(tempi);
    await expect(blocco("e", -1, async () => { throw new Error("mio"); })).rejects.toThrow("mio");
    expect(await blocco("e", -1, async () => 2)).toBe(2);
    vi.stubGlobal("navigator", {});
    expect(await blocco("e", -1, async () => 3)).toBe(3);
  });

  it("il client dell'app li usa tutti e due", () => {
    const client = readFileSync(resolve(process.cwd(), "src/integrations/supabase/client.ts"), "utf8");
    expect(client).toMatch(/lock: visitaInCorso\(\) \? .* : bloccoSessione,/);
    expect(client).toMatch(/creaFetchRinnovoUnico\(.*, authStorage\)/);
  });
});

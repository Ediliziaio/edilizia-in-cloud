/** S-13: una conferma approvata due volte insieme esegue l'azione una volta sola. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbFinto } from "../helpers/dbFinto";

type Handler = (req: Request) => Promise<Response>;
const c = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => c.client }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: () => ({}) }));
vi.mock("../../../supabase/functions/_shared/directAiLedger.ts", () => ({ chargeDirectAiCall: vi.fn() }));
vi.mock("../../../supabase/functions/_shared/claudeProxy.ts", () => ({ claudeMessages: vi.fn(), hasClaudeProvider: () => false }));

let db: DbFinto, gestore: Handler;
const azione = vi.fn();
const approva = (id = "v") => gestore(new Request("https://finto", {
  method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ coda_id: id }),
}));
const voce = () => db.righe("silvio_coda_conferme")[0];

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("Deno", { env: { get: () => "finto" }, serve: (g: Handler) => { gestore = g; } });
  azione.mockReset().mockImplementation(async () => { await new Promise((r) => setTimeout(r, 20)); return Response.json({ ok: true }); });
  vi.stubGlobal("fetch", azione);
  db = new DbFinto({
    silvio_azioni: [
      { chiave: "scadenza", funzione_target: "email-ai-scadenza", reversibilita: "reversibile", ambito: "generale", attiva: true },
      { chiave: "ignota", funzione_target: "non_si_sa", reversibilita: "irreversibile", ambito: "generale", attiva: true },
    ],
    silvio_coda_conferme: [{ id: "v", company_id: "a", azione_chiave: "scadenza", parametri: {}, stato: "in_attesa" }],
    silvio_audit: [],
  });
  const rpc: Record<string, unknown> = { get_effective_company_id: "a", silvio_ambiti_utente: ["generale"], silvio_puo_eseguire: "conferma" };
  c.client = { from: db.client.from, auth: { getUser: async () => ({ data: { user: { id: "u" } } }) }, rpc: async (n: string) => ({ data: rpc[n] ?? null }) };
  const path = "../../../supabase/functions/silvio-orchestratore/index.ts";
  await import(/* @vite-ignore */ path);
});
afterEach(() => { vi.unstubAllGlobals(); });

it("due richieste insieme: una esegue, l'altra riceve 409", async () => {
  const stati = (await Promise.all([approva(), approva()])).map((r) => r.status).sort();
  expect(stati).toEqual([200, 409]);
  expect(azione).toHaveBeenCalledTimes(1);
  expect(voce()).toMatchObject({ stato: "approvata", risolto_da: "u" });
  expect(db.righe("silvio_audit")).toHaveLength(1);
});

it("azione fallita: stato «errore» col motivo, e non si riesegue", async () => {
  azione.mockResolvedValue(Response.json({ error: "documento illeggibile" }, { status: 500 }));
  expect(await (await approva()).json()).toMatchObject({ ok: false, errore: "documento illeggibile" });
  expect(voce()).toMatchObject({ stato: "errore", note: "documento illeggibile" });
  expect((await approva()).status).toBe(409);
  expect(azione).toHaveBeenCalledTimes(1);
});

it("ciò che non si sa eseguire resta in attesa", async () => {
  voce().azione_chiave = "ignota";
  expect(await (await approva()).json()).toMatchObject({ ok: false, motivo: "azione_non_eseguibile_in_automatico" });
  expect(voce().stato).toBe("in_attesa");
});

it("voce di un'altra azienda: 404 e nessuna azione", async () => {
  voce().company_id = "b";
  expect((await approva()).status).toBe(404);
  expect(azione).not.toHaveBeenCalled();
});

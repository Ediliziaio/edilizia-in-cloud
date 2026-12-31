/** S-30: la segnalazione errori è aperta a chiunque, ma una raffica non riempie la casella. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbFinto } from "../helpers/dbFinto";
import { limitiFinti } from "../helpers/limitiFinti";

type Handler = (req: Request) => Promise<Response>;
const c = vi.hoisted(() => ({ client: null as unknown, email: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => c.client }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: () => ({}) }));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: c.email }));

let db: DbFinto, gestore: Handler;
const rpc = vi.fn();
const segnala = (ip: string, errore = "TypeError", token?: string) => gestore(new Request("https://finto", {
  method: "POST", headers: { "x-forwarded-for": ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ error_name: errore, error_message: "Errore di prova", url: "/azienda/ordini" }),
}));

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("Deno", { env: { get: () => "finto" }, serve: (g: Handler) => { gestore = g; } });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  c.email.mockReset().mockResolvedValue({ ok: true });
  rpc.mockReset().mockImplementation(limitiFinti());
  db = new DbFinto({ system_health_metrics: [] });
  c.client = { from: db.client.from, rpc, auth: { getUser: async (t: string) => ({ data: { user: { id: t } } }) } };
  const path = "../../../supabase/functions/send-error-ticket/index.ts";
  await import(/* @vite-ignore */ path);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("raffica di 50 dallo stesso indirizzo: 5 accettate, una sola email", async () => {
  const stati = (await Promise.all(Array.from({ length: 50 }, () => segnala("203.0.113.7")))).map((r) => r.status);
  expect(stati.filter((s) => s === 200)).toHaveLength(5);
  expect(stati.filter((s) => s === 429)).toHaveLength(45);
  expect(db.righe("system_health_metrics")).toHaveLength(5);
  expect(c.email).toHaveBeenCalledTimes(1);
});

it("lo stesso errore da indirizzi diversi: tutte registrate, una email", async () => {
  const esiti = await Promise.all(Array.from({ length: 12 }, async (_, i) => (await segnala(`203.0.113.${i}`)).json()));
  expect(esiti.every((e) => e.ok && e.ticket_id)).toBe(true);
  expect(esiti.filter((e) => e.emailed)).toHaveLength(1);
});

it("chi cambia indirizzo a ogni richiesta trova comunque un tetto complessivo", async () => {
  const stati = (await Promise.all(Array.from({ length: 320 }, (_, i) => segnala(`10.0.${i >> 8}.${i & 255}`)))).map((r) => r.status);
  expect(stati.filter((s) => s === 200)).toHaveLength(300);
});

it("in ufficio, dallo stesso indirizzo, il limite è della persona", async () => {
  for (let i = 0; i < 5; i++) await segnala("203.0.113.7", "TypeError", "anna");
  expect((await segnala("203.0.113.7", "TypeError", "anna")).status).toBe(429);
  expect((await segnala("203.0.113.7", "TypeError", "bruno")).status).toBe(200);
});

it("né indirizzo né utente né errore finiscono in chiaro nel registro dei limiti", async () => {
  await segnala("203.0.113.7", "TypeError", "anna");
  expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/203\.0|anna|Errore di prova/);
});

it("se il conteggio non risponde la segnalazione passa", async () => {
  rpc.mockRejectedValue(new Error("giù"));
  expect((await segnala("203.0.113.7")).status).toBe(200);
});

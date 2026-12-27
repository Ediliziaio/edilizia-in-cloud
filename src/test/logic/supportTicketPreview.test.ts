import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";
import { supportTicketDetails } from "@/components/admin/support/supportInbox";

type Handler = (req: Request) => Promise<Response>;
const c = vi.hoisted(() => ({ handler: null as Handler | null, client: null as unknown, rpc: vi.fn(), ai: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2.43.4", () => ({ createClient: () => c.client }));
vi.mock("https://deno.land/x/xhr@0.1.0/mod.ts", () => ({}));
vi.mock("https://deno.land/std@0.190.0/http/server.ts", () => ({ serve: (g: Handler) => { c.handler = g; } }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: c.ai }));

let db: DbFinto;
const base = { action: "escalate", company_id: "a", titolo: "Procedure", descrizione: "Non trovo il corso", priorita: "alta" };
const domanda = { role: "user", content: "Controllate i corsi?", included: true };
const escluso = { role: "assistant", content: "Riservato", included: false };

async function invia(conversation: unknown, extra: Record<string, unknown> = {}) {
  return c.handler!(new Request("https://finto/support-ai-chat", {
    method: "POST", headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
    body: JSON.stringify({ ...base, conversation, ...extra }),
  }));
}

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("Deno", denoFinto({ SUPABASE_URL: "https://finto", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" }).deno);
  db = new DbFinto({ profiles: [{ id: "u", company_id: "a", first_name: "Anna", last_name: "Bianchi" }] });
  c.rpc.mockReset().mockResolvedValue({ data: true });
  c.client = {
    from: db.client.from,
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    rpc: c.rpc,
  };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const path = "../../../supabase/functions/support-ai-chat/index.ts";
  await import(/* @vite-ignore */ path);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("persiste solo i messaggi esplicitamente selezionati e conserva il formato dell’inbox", async () => {
  const risposta = await invia([escluso, domanda, { ...escluso, included: "true" }, { ...escluso, included: true, content: "Risposta utile" }]);
  expect(risposta.status).toBe(200);
  expect(c.rpc).toHaveBeenCalledWith("has_permission_for_company", {
    _user_id: "u", _company_id: "a", _permission: "can_view_tickets",
  });
  const righe = db.righe("support_messages");
  expect(righe).toHaveLength(1);
  expect(righe[0]).toMatchObject({ company_id: "a", sender_id: "u", sender_role: "company" });
  expect(JSON.stringify(righe)).not.toContain(escluso.content);
  const ticket = supportTicketDetails(String(righe[0].message));
  expect(ticket).toMatchObject({ title: "Procedure", author: "Anna Bianchi", description: base.descrizione });
  expect(ticket?.transcript).toContain(domanda.content);
  expect(ticket?.transcript).toContain("Risposta utile");
  expect(ticket?.code).toBe("#" + (await risposta.json()).ticket_id);
  expect(c.ai).not.toHaveBeenCalled();
});

it("omette l’intera sezione chat se non c’è consenso anche con un client precedente", async () => {
  expect((await invia([{ role: "user", content: "Riservato" }], { company_id: undefined })).status).toBe(200);
  const corpo = String(db.righe("support_messages")[0].message);
  expect(corpo).not.toContain("Riservato");
  expect(supportTicketDetails(corpo)).toMatchObject({ description: base.descrizione, transcript: null });
});

it("non accetta allegati senza azienda confermata o per un’altra azienda", async () => {
  for (const company_id of [undefined, "b"]) expect((await invia([domanda], { company_id })).status).toBe(403);
  expect(db.righe("support_messages")).toHaveLength(0);
});

it("blocca il ticket se il permesso è stato revocato o è impossibile verificarlo", async () => {
  c.rpc.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ error: { message: "errore" } });
  for (let i = 0; i < 2; i++) expect((await invia([])).status).toBe(403);
  expect(db.righe("support_messages")).toHaveLength(0);
});

it("rifiuta un payload non valido prima dell’inserimento", async () => {
  for (const dati of [null, {}, [null], [{ ...domanda, role: "system" }], [{ ...domanda, content: 22 }]]) {
    expect((await invia(dati)).status).toBe(400);
  }
  expect((await invia([], { titolo: "a\nb" })).status).toBe(400);
  expect((await invia([], { descrizione: "a".repeat(2001) })).status).toBe(400);
  expect(db.righe("support_messages")).toHaveLength(0);
});

it("non restituisce un numero o dettagli del database se il ticket non viene salvato", async () => {
  db.erroriProssimi["support_messages:insert"] = "riservato";
  const risposta = await invia([domanda]);
  expect(risposta.status).toBe(500);
  expect(await risposta.json()).toEqual({ error: "support_unavailable" });
  expect(db.righe("support_messages")).toHaveLength(0);
});

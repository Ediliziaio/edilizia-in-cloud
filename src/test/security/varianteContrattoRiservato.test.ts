/**
 * Il valore del contratto scritto nella variante (23/12/2026), col gestore VERO di `variante-commessa` e un database
 * finto. Chi non ha «Venduto e importi» riceve `total_amount` vuoto: diventava zero e finiva nel documento da firmare.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";

const condiviso = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "utente", supabaseAdmin: condiviso.client }),
  requireCompanyAccess: async (): Promise<void> => undefined,
}));
// Il generatore del PDF qui non serve, e importa «npm:»; il controllo della bozza lascia passare quello che riceve.
vi.mock("../../../supabase/functions/variante-commessa/_render.mjs", () => ({
  prepareVariation: vi.fn(), variationDocumentParts: vi.fn(), variationDraftPublicTerms: () => ({}), variationProposalPdf: vi.fn(), variationPdfFilename: vi.fn(),
  validateVariationWorkspace: (content: object, context: object) => ({ content: { ...content }, context: { ...context } }),
}));

const COMMESSA = "11111111-1111-4111-8111-111111111111", VARIANTE = "22222222-2222-4222-8222-222222222222";
async function salva(total_amount: number | null) {
  const db = new DbFinto({ orders_visibili: [{ id: COMMESSA, company_id: "azienda", order_code: "C-1", total_amount, vat_rate: total_amount == null ? null : 10 }],
    ordini_variazione: [{ id: "a", order_id: COMMESSA, company_id: "azienda", status: "approvato", impatto_economico: 3200 }, { id: "b", order_id: COMMESSA, company_id: "azienda", status: "in_attesa", impatto_economico: 900 }],
    order_variation_documents: [], order_variation_evidence: [], order_variation_workspaces: [] });
  const scritti: Record<string, unknown>[] = [];
  db.rispostaRpc = { has_permission_for_company: true };
  const client = db.client as { rpc: (nome: string, dati?: Record<string, unknown>) => unknown };
  const rpc = client.rpc.bind(client);
  client.rpc = (nome, dati) => {
    if (nome !== "variation_workflow_commit") return rpc(nome, dati);
    scritti.push(dati?.p_payload as Record<string, unknown>);
    return Promise.resolve({ data: { variation: { id: VARIANTE, company_id: "azienda", order_id: COMMESSA, status: "bozza" }, workspace: { revision: 1 } }, error: null });
  };
  condiviso.client = client;
  const { deno, gestore } = denoFinto({ SUPABASE_URL: "http://locale", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" });
  vi.stubGlobal("Deno", deno); vi.resetModules();
  const percorso = "../../../supabase/functions/variante-commessa/index.ts";
  await import(/* @vite-ignore */ percorso);
  // Il browser manda sempre un suo valore: non fa fede, né quando il contratto si legge né quando non si legge.
  const res = await gestore()(new Request("http://locale/variante-commessa", { method: "POST", headers: { Authorization: "Bearer x" },
    body: JSON.stringify({ action: "save", order_id: COMMESSA, id: VARIANTE, revision: 0, content: { title: "Massetto" }, context: { currentNet: 999 } }) }));
  expect(res.status).toBe(200);
  expect(scritti).toHaveLength(1);
  return scritti[0].context as Record<string, unknown>;
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Il contratto nel documento della variante", () => {
  it("si legge: contratto più le varianti approvate, non il valore mandato dal browser", async () => {
    expect((await salva(60000)).currentNet).toBe(63200);
  });
  it("non si legge: il documento non lo scrive, invece di dire zero o la somma delle sole varianti", async () => {
    expect(await salva(null)).not.toHaveProperty("currentNet");
  });
});

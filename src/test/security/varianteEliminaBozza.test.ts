/**
 * «Elimina bozza» (22/12/2026), col gestore VERO di `variante-commessa` e un database finto: si toglie solo una
 * bozza mai diventata PDF, della propria commessa, e l'eliminazione resta scritta nel registro delle azioni.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";

const condiviso = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "utente", supabaseAdmin: condiviso.client }),
  requireCompanyAccess: async (): Promise<void> => undefined,
}));
// Il generatore del PDF qui non serve, e importa «npm:», che esiste solo in Deno.
vi.mock("../../../supabase/functions/variante-commessa/_render.mjs", () => ({
  prepareVariation: vi.fn(), validateVariationWorkspace: vi.fn(), variationDocumentParts: vi.fn(), variationDraftPublicTerms: vi.fn(), variationProposalPdf: vi.fn(), variationPdfFilename: vi.fn(),
}));

const COMMESSA = "11111111-1111-4111-8111-111111111111", VARIANTE = "22222222-2222-4222-8222-222222222222", ALTRA = "33333333-3333-4333-8333-333333333333";
let db: DbFinto, gestisci: (req: Request) => Promise<Response>;
const riga = (altro: object = {}) => ({ id: VARIANTE, order_id: COMMESSA, company_id: "azienda", numero_odv: 4, status: "bozza", current_document_id: null as string | null, titolo: "Massetto", ...altro });

async function prepara(variante: object, documenti: Record<string, unknown>[] = [], puoModificare = true) {
  db = new DbFinto({ orders_visibili: [{ id: COMMESSA, company_id: "azienda" }], ordini_variazione: [riga(variante), riga({ id: ALTRA, numero_odv: 5 })],
    order_variation_documents: documenti, order_variation_evidence: [], order_variation_workspaces: [], user_action_log: [] });
  db.rispostaRpc = { has_permission_for_company: puoModificare };
  condiviso.client = db.client;
  const { deno, gestore } = denoFinto({ SUPABASE_URL: "http://locale", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" });
  vi.stubGlobal("Deno", deno); vi.resetModules();
  const percorso = "../../../supabase/functions/variante-commessa/index.ts";
  await import(/* @vite-ignore */ percorso);
  gestisci = gestore();
}
const chiama = async (action: string) => {
  const res = await gestisci(new Request("http://locale/variante-commessa", { method: "POST", headers: { Authorization: "Bearer x" }, body: JSON.stringify({ action, order_id: COMMESSA, id: VARIANTE }) }));
  return { stato: res.status, corpo: await res.json() as { eliminabile?: boolean; error?: string } };
};
const rimaste = () => db.righe("ordini_variazione").map(r => r.id);

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Elimina bozza", () => {
  it("una bozza senza PDF sparisce, le altre restano, e si sa chi l'ha tolta", async () => {
    await prepara({});
    expect((await chiama("load")).corpo.eliminabile).toBe(true);
    expect((await chiama("delete_draft")).stato).toBe(200);
    expect(rimaste()).toEqual([ALTRA]);
    expect(db.righe("user_action_log")).toMatchObject([{ company_id: "azienda", user_id: "utente", azione: "delete", tabella: "ordini_variazione", record_id: VARIANTE }]);
  });
  it("con un PDF già preparato non si elimina, anche se poi la bozza è stata cambiata", async () => {
    await prepara({}, [{ id: "d", variation_id: VARIANTE, company_id: "azienda", order_id: COMMESSA }]);
    expect((await chiama("load")).corpo.eliminabile).toBe(false);
    const esito = await chiama("delete_draft");
    expect(esito.stato).toBe(409); expect(esito.corpo.error).toContain("puoi annullarla");
    expect(rimaste()).toEqual([VARIANTE, ALTRA]);
  });
  it.each(["in_attesa", "approvato", "rifiutato", "annullato"])("una variante «%s» non si elimina", async status => {
    await prepara({ status });
    expect((await chiama("load")).corpo.eliminabile).toBe(false);
    expect((await chiama("delete_draft")).stato).toBe(409);
    expect(rimaste()).toContain(VARIANTE); expect(db.righe("user_action_log")).toEqual([]);
  });
  it("senza il permesso di modificare le commesse non si elimina", async () => {
    await prepara({}, [], false);
    expect((await chiama("delete_draft")).stato).toBe(403);
    expect(rimaste()).toContain(VARIANTE);
  });
  it("se il conteggio dei PDF non risponde, nel dubbio non si elimina", async () => {
    await prepara({}); db.erroriProssimi["order_variation_documents:select"] = "fuori servizio";
    expect((await chiama("delete_draft")).stato).toBe(409);
    expect(rimaste()).toContain(VARIANTE);
  });
});

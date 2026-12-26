/**
 * I costi di un lavoro extra (23/12/2026), col gestore VERO di `variante-commessa`, il suo pacchetto precompilato e un
 * database finto. Il server buttava via quello delle voci a ogni salvataggio, perché il pacchetto era fermo al 10/11.
 * Ora resta, ma i costi li riceve solo chi ha «Costi» o gestisce gli acquisti; e chi non li riceve non li può cancellare.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costoExtra } from "@/lib/orders/extraOperativo";
import { emptyVariationDraft, type VariationDraft } from "@/lib/orders/variationDraft";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";

const condiviso = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "utente", supabaseAdmin: condiviso.client }),
  requireCompanyAccess: async (): Promise<void> => undefined,
}));

const COMMESSA = "11111111-1111-4111-8111-111111111111", VARIANTE = "22222222-2222-4222-8222-222222222222", DOCUMENTO = "33333333-3333-4333-8333-333333333333";
const MASSETTO = "44444444-4444-4444-8444-444444444444", RETE = "55555555-5555-4555-8555-555555555555", NUOVA = "66666666-6666-4666-8666-666666666666";
const MODIFICA = "can_edit_orders", COSTI = "can_view_costs";

const bozza = (altro: Partial<VariationDraft> = {}): VariationDraft => ({
  ...emptyVariationDraft(), title: "Massetto in più", description: "Massetto del bagno", pricing: "voci", estimatedCost: "315",
  lines: [
    { id: MASSETTO, description: "Massetto", quantity: "10", price: "45", unit: "m²", cost: "28,50" },
    { id: RETE, description: "Rete", quantity: "10", price: "6", unit: "m²", cost: "3" },
  ], ...altro,
});

interface Risposta { stato: number; workspace: { revision: number; content: VariationDraft } }
let db: DbFinto, gestisci: (req: Request) => Promise<Response>;
const nelDatabase = () => db.righe("order_variation_workspaces")[0]?.content as VariationDraft;

async function prepara(permessi: string[], salvata?: VariationDraft, permessoRotto?: string) {
  const riga = { order_id: COMMESSA, company_id: "azienda" };
  db = new DbFinto({
    orders_visibili: [{ id: COMMESSA, company_id: "azienda", order_code: "C-1", total_amount: 1000, vat_rate: 10 }],
    orders: [{ id: COMMESSA, company_id: "azienda", total_amount: 1000, vat_rate: 10 }],
    ordini_variazione: [{ ...riga, id: VARIANTE, status: "bozza", current_document_id: DOCUMENTO }],
    order_variation_documents: [{ ...riga, id: DOCUMENTO, variation_id: VARIANTE, source_revision: 1 }],
    order_variation_workspaces: salvata ? [{ ...riga, variation_id: VARIANTE, revision: 1, content: salvata, context: {} }] : [],
    order_variation_evidence: [],
  });
  const client = db.client;
  // Come in produzione: la funzione del database scrive la bozza e restituisce la riga intera, costi compresi.
  client.rpc = async (nome, args) => {
    if (nome === "has_permission_for_company") {
      return args._permission === permessoRotto ? { data: null, error: { message: "fuori servizio" } } : { data: permessi.includes(String(args._permission)), error: null };
    }
    // Senza azioni configurate vale il permesso di oggi (provato nel database in actionPermissionsVariationApprovals).
    if (nome === "authorization_variation_permissions") {
      return { data: { evidence: permessi.includes(MODIFICA), approve: permessi.includes("can_approve_variations") }, error: null };
    }
    const righe = db.righe("order_variation_workspaces");
    if (args.p_action === "save") {
      const revision = Number(righe[0]?.revision ?? 0) + 1;
      righe.splice(0, 1, { ...riga, variation_id: VARIANTE, revision, content: (args.p_payload as Riga).content, context: {} });
    }
    return { data: structuredClone({ variation: db.righe("ordini_variazione")[0], workspace: righe[0] }), error: null };
  };
  condiviso.client = client;
  const { deno, gestore } = denoFinto({ SUPABASE_URL: "http://locale", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" });
  vi.stubGlobal("Deno", deno); vi.resetModules();
  const percorso = "../../../supabase/functions/variante-commessa/index.ts";
  await import(/* @vite-ignore */ percorso);
  gestisci = gestore();
}
async function chiama(action: string, altro: object = {}): Promise<Risposta> {
  const res = await gestisci(new Request("http://locale/variante-commessa", { method: "POST", headers: { Authorization: "Bearer x" },
    body: JSON.stringify({ action, order_id: COMMESSA, id: VARIANTE, revision: 1, context: {}, ...altro }) }));
  return { stato: res.status, ...await res.json() as Omit<Risposta, "stato"> };
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("i costi di un lavoro extra", () => {
  it.each([COSTI, "can_manage_purchasing"])("restano dopo il salvataggio e si rileggono (%s)", async permesso => {
    await prepara([MODIFICA, permesso]);
    const salvata = await chiama("save", { revision: 0, content: bozza() });
    expect(salvata.workspace.content.lines.map(voce => voce.cost)).toEqual(["28,50", "3"]);
    // Il totale si rifà dalle voci rilette: è quello che permette al margine di seguire le quantità.
    const { content } = (await chiama("load")).workspace;
    expect([costoExtra(content.lines), content.estimatedCost]).toEqual([315, "315"]);
  });

  it("a chi non li vede non arrivano da nessuna azione, e il resto della bozza sì", async () => {
    await prepara([MODIFICA, "can_approve_variations", "can_view_order_amounts"], bozza());
    const azioni: [string, object?][] = [["load"], ["document"], ["publish", { reviewed: true, document_hash: "a" }],
      ["approve_interno", { confirmed: true, signer_name: "Rossi" }], ["cancel"], ["save", { content: bozza() }]];
    for (const [azione, dati] of azioni) {
      const risposta = await chiama(azione, dati);
      expect(risposta.stato, azione).toBe(200);
      expect(risposta.workspace.content.lines.map(voce => voce.price), azione).toEqual(["45", "6"]);
      expect(JSON.stringify(risposta), azione).not.toMatch(/"cost"|315/);
    }
  });

  it("chi non li vede salva senza cancellarli, e il costo previsto segue le quantità", async () => {
    await prepara([MODIFICA], bozza());
    const { content } = (await chiama("load")).workspace;
    content.lines[0].quantity = "20";
    expect((await chiama("save", { content })).stato).toBe(200);
    expect(nelDatabase().lines.map(voce => [voce.quantity, voce.cost])).toEqual([["20", "28,50"], ["10", "3"]]);
    expect(nelDatabase().estimatedCost).toBe("600");
    // Risposta persa e secondo tentativo: la bozza è la stessa, e il database lo riconosce.
    const prima = structuredClone(nelDatabase());
    await chiama("save", { content });
    expect(nelDatabase()).toEqual(prima);
  });

  it.each([
    ["restano quelli salvati, anche il previsto scritto a mano", bozza({ estimatedCost: "400" }), ["28,50", "3"], "400"],
    ["in una bozza nuova non ce ne sono", undefined, [undefined, undefined], ""],
  ])("chi non li vede non ne può scrivere di suoi: %s", async (_caso, salvata, voci, previsto) => {
    await prepara([MODIFICA], salvata);
    await chiama("save", { content: bozza({ estimatedCost: "1", lines: bozza().lines.map(voce => ({ ...voce, cost: "999" })) }) });
    expect(nelDatabase().lines.map(voce => voce.cost)).toEqual(voci);
    expect(nelDatabase().estimatedCost).toBe(previsto);
  });

  it.each([
    ["una voce nuova senza costo", { lines: [...bozza().lines, { id: NUOVA, description: "Fughe", quantity: "1", price: "80" }] }],
    ["il passaggio a corpo", { pricing: "corpo" as const, amount: "500" }],
  ])("%s non lascia in giro un totale che non è più giusto", async (_caso, modifica) => {
    await prepara([MODIFICA], bozza());
    await chiama("save", { content: bozza(modifica) });
    expect(nelDatabase().estimatedCost).toBe("");
  });

  it("se il permesso non si può verificare si ferma, invece di salvare una bozza senza costi", async () => {
    await prepara([MODIFICA, COSTI], bozza(), COSTI);
    expect((await chiama("save", { content: bozza({ title: "Altro" }) })).stato).toBe(403);
    expect(nelDatabase().title).toBe("Massetto in più");
  });
});

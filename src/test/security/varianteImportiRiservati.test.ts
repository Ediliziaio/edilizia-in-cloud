/**
 * Gli importi di un lavoro extra (24/12/2026), col gestore VERO di `variante-commessa`, il suo pacchetto precompilato e un
 * database finto. La funzione legge con la chiave di servizio: la vista e i permessi per colonna del database qui non
 * valgono, quindi a chi non ha «Venduto e importi» li toglie lei, da ogni risposta. E chi non li ha ricevuti, quando salva,
 * non li può cancellare.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyVariationDraft, type VariationDraft } from "@/lib/orders/variationDraft";
import { TRATTINI_DA_LASCIARE } from "@/lib/orders/variationImporti";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";

const condiviso = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "utente", supabaseAdmin: condiviso.client }),
  requireCompanyAccess: async (): Promise<void> => undefined,
}));

const COMMESSA = "11111111-1111-4111-8111-111111111111", VARIANTE = "22222222-2222-4222-8222-222222222222", DOCUMENTO = "33333333-3333-4333-8333-333333333333";
const MASSETTO = "44444444-4444-4444-8444-444444444444", RETE = "55555555-5555-4555-8555-555555555555", NUOVA = "66666666-6666-4666-8666-666666666666";
const COPIA = "77777777-7777-4777-8777-777777777777", CAPITOLATO = "88888888-8888-4888-8888-888888888888";
const OPERATIVO = ["can_edit_orders", "can_approve_variations"], IMPORTI = "can_view_order_amounts", COSTI = "can_view_costs";
/** Tutto quello che non deve arrivare: prezzi, totale, contratto, IVA, link di firma e cifre in euro nei testi. */
const RISERVATO = /45,37|6,19|515[.,]6|61234|3200|150|"vatRate"|"currentNet"|link-di-firma|€ ?\d|\d ?€/;

const DESCRIZIONE = "Massetto del bagno, sconto di 150 € già tolto";
const bozza = (altro: Partial<VariationDraft> = {}): VariationDraft => ({
  ...emptyVariationDraft(), title: "Massetto in più", description: DESCRIZIONE, pricing: "voci", estimatedCost: "31,50",
  lines: [
    { id: MASSETTO, description: "Massetto", quantity: "10", price: "45,37", unit: "m²", cost: "2,85" },
    { id: RETE, description: "Rete", quantity: "10", price: "6,19", unit: "m²", cost: "0,30" },
  ], ...altro,
});

interface Risposta { stato: number; error?: string; variation: Riga; workspace: { content: VariationDraft; context: Riga }; document: Riga; url?: string }
let db: DbFinto, gestisci: (req: Request) => Promise<Response>, termini: Riga;
const riga = { order_id: COMMESSA, company_id: "azienda" };
const nelDatabase = () => db.righe("order_variation_workspaces")[0] as unknown as Risposta["workspace"];
const impronta = (testo: string) => createHash("sha256").update(testo).digest("hex");

async function prepara(permessi: string[], salvata: VariationDraft | null = bozza(), permessoRotto?: string) {
  const vede = permessi.includes(IMPORTI), context = { currentNet: 64434.5, vatRate: 10, companyName: "Impresa" };
  const testi = { titolo: "Massetto in più", descrizione: `${DESCRIZIONE}\n1. Massetto - 10 m² x 45,37 € = 453,70 €`, impatto_economico: 515.6 };
  db = new DbFinto({
    // La vista delle commesse a chi non ha il permesso dà vuoti il contratto e l'aliquota; la tabella li ha sempre.
    orders_visibili: [{ id: COMMESSA, company_id: "azienda", order_code: "C-1", total_amount: vede ? 61234.5 : null, vat_rate: vede ? 10 : null }],
    orders: [{ id: COMMESSA, company_id: "azienda", total_amount: 61234.5, vat_rate: 10 }],
    ordini_variazione: [{ ...riga, id: "approvata", status: "approvato", impatto_economico: 3200 },
      ...(salvata ? [{ ...riga, ...testi, id: VARIANTE, status: "bozza", numero_odv: 2, firma_token: "link-di-firma", current_document_id: DOCUMENTO }] : [])],
    order_variation_documents: [{ ...riga, id: DOCUMENTO, variation_id: VARIANTE, source_revision: 1, pdf_path: "proposta.pdf", pdf_name: "Proposta.pdf",
      document_hash: impronta("proposta"), public_terms: testi, context, attachments: [{ id: CAPITOLATO, path: "capitolato.pdf", name: "Capitolato.pdf", hash: impronta("capitolato") }] }],
    order_variation_workspaces: salvata ? [{ ...riga, variation_id: VARIANTE, revision: 1, content: salvata, context }] : [],
    order_variation_evidence: [{ ...riga, id: COPIA, variation_id: VARIANTE, document_id: DOCUMENTO, pdf_path: "copia.pdf", file_name: "Copia.pdf", document_hash: impronta("copia") }],
  });
  for (const nome of ["proposta", "capitolato", "copia"]) db.file.set(`order-variation-documents/${nome}.pdf`, { bytes: new TextEncoder().encode(nome), contentType: "application/pdf" });
  const client = db.client;
  // Come in produzione: la funzione del database scrive bozza e variante e restituisce le righe intere, importi compresi.
  client.rpc = async (nome, args) => {
    if (nome === "authorization_variation_permissions") {
      const approve = permessi.includes("can_approve_variations");
      return { data: { approve, evidence: approve }, error: null };
    }
    if (nome === "has_permission_for_company") {
      return args._permission === permessoRotto ? { data: null, error: { message: "fuori servizio" } } : { data: permessi.includes(String(args._permission)), error: null };
    }
    const varianti = db.righe("ordini_variazione"), bozze = db.righe("order_variation_workspaces"), dati = args.p_payload as Record<string, Riga>;
    let variation = varianti.find(v => v.id === VARIANTE);
    if (args.p_action === "save") {
      termini = dati.terms;
      if (!variation) varianti.push(variation = { ...riga, id: VARIANTE, status: "bozza", firma_token: "link-di-firma" });
      Object.assign(variation, dati.terms, { current_document_id: null });
      bozze.splice(0, 1, { ...riga, variation_id: VARIANTE, revision: Number(bozze[0]?.revision ?? 0) + 1, content: dati.content, context: dati.context });
    }
    return { data: structuredClone({ variation, workspace: bozze[0], document: args.p_action === "save" ? null : db.righe("order_variation_documents")[0], evidence: null }), error: null };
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
const AZIONI: [string, object?][] = [["load"], ["document"], ["publish", { reviewed: true, document_hash: "a" }], ["open", { file_id: CAPITOLATO }],
  ["approve_offline", { evidence_id: COPIA, confirmed: true, signer_name: "Rossi", signed_on: "2026-12-01" }], ["approve_interno", { confirmed: true, signer_name: "Rossi" }],
  ["cancel"], ["save", { content: bozza() }]];

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("gli importi di un lavoro extra", () => {
  it.each(AZIONI.filter(([azione]) => azione.startsWith("approve_")))("rifiuta %s senza il permesso di approvazione", async (azione, dati) => {
    await prepara(["can_edit_orders", IMPORTI, COSTI]);
    const prima = structuredClone(db.righe("ordini_variazione"));
    expect((await chiama(azione, dati)).stato).toBe(403);
    expect(db.righe("ordini_variazione")).toEqual(prima);
  });

  /** Confermano un prezzo: le fa solo chi lo vede. */
  const COL_PREZZO = ["document", "publish", "approve_interno"];

  it.each(AZIONI.filter(([azione]) => COL_PREZZO.includes(azione)))("il PDF, l'invio e l'accettazione senza documento li fa solo chi vede il prezzo: %s", async (azione, dati) => {
    await prepara(OPERATIVO);
    const prima = structuredClone(db.righe("ordini_variazione"));
    const risposta = await chiama(azione, dati);
    expect([risposta.stato, risposta.error]).toEqual([403, "Il prezzo, il PDF e l'invio al cliente li fa chi vede gli importi di vendita."]);
    expect(JSON.stringify(risposta)).not.toMatch(RISERVATO);
    expect(db.righe("ordini_variazione")).toEqual(prima);
  });

  it.each(AZIONI.filter(([azione]) => !COL_PREZZO.includes(azione)))("a chi non li vede non arrivano: %s", async (azione, dati) => {
    await prepara(OPERATIVO);
    const risposta = await chiama(azione, dati);
    expect(risposta.stato).toBe(200);
    expect(JSON.stringify(risposta)).not.toMatch(RISERVATO);
    if (risposta.variation) expect(risposta.variation).toMatchObject({ titolo: "Massetto in più", impatto_economico: null, firma_token: null });
    if (risposta.workspace) {
      expect(risposta.workspace.content.lines.map(voce => [voce.description, voce.quantity, voce.unit, voce.price])).toEqual([["Massetto", "10", "m²", ""], ["Rete", "10", "m²", ""]]);
      expect(risposta.workspace.content.description).toBe("Massetto del bagno, sconto di — già tolto");
    }
    if (risposta.document) expect(risposta.document).toMatchObject({ id: DOCUMENTO, document_hash: impronta("proposta"), public_terms: { impatto_economico: null }, context: { companyName: "Impresa" } });
  });

  it.each(AZIONI)("a chi li vede arriva tutto, com'è nel database: %s", async (azione, dati) => {
    await prepara([...OPERATIVO, IMPORTI, COSTI]);
    const documento = structuredClone(db.righe("order_variation_documents")[0]);
    const risposta = await chiama(azione, dati);
    expect(risposta.stato).toBe(200);
    if (risposta.variation) expect(risposta.variation).toEqual(db.righe("ordini_variazione").find(v => v.id === VARIANTE));
    if (risposta.workspace) expect(risposta.workspace).toEqual(nelDatabase());
    if (risposta.document) expect(risposta.document).toEqual(documento);
    expect(JSON.stringify(risposta)).toMatch(/45,37/);
  });

  it("importi e costi sono due permessi diversi: ognuno toglie il suo", async () => {
    await prepara([...OPERATIVO, COSTI]);
    expect((await chiama("load")).workspace.content.lines.map(voce => [voce.price, voce.cost])).toEqual([["", "2,85"], ["", "0,30"]]);
    await prepara([...OPERATIVO, IMPORTI]);
    expect((await chiama("load")).workspace.content.lines.map(voce => [voce.price, voce.cost])).toEqual([["45,37", undefined], ["6,19", undefined]]);
  });

  it("chi non li vede salva senza cancellarli, e l'importo della variante segue le quantità", async () => {
    await prepara(OPERATIVO);
    const { content } = (await chiama("load")).workspace;
    content.title = "Massetto e rete"; content.lines[0].quantity = "20"; content.description += ". Entro venerdì";
    expect((await chiama("save", { content })).stato).toBe(200);
    expect(nelDatabase().content).toMatchObject({ title: "Massetto e rete", description: `${DESCRIZIONE}. Entro venerdì` });
    expect(nelDatabase().content.lines.map(voce => [voce.quantity, voce.price, voce.cost])).toEqual([["20", "45,37", "2,85"], ["10", "6,19", "0,30"]]);
    expect(termini).toMatchObject({ titolo: "Massetto e rete", impatto_economico: 969.3 });
  });

  it("una voce tolta resta tolta, una nuova resta come l'ha scritta", async () => {
    await prepara(OPERATIVO);
    const { content } = (await chiama("load")).workspace;
    content.lines = [content.lines[1], { id: NUOVA, description: "Fughe", quantity: "1", price: "80" }];
    await chiama("save", { content });
    expect(nelDatabase().content.lines.map(voce => [voce.id, voce.price])).toEqual([[RETE, "6,19"], [NUOVA, "80"]]);
  });

  it.each([["una bozza nuova", null], ["una bozza che c'era già", bozza()]])("il contratto e l'IVA li scrive il server, non chi non li vede: %s", async (_caso, salvata) => {
    await prepara(OPERATIVO, salvata);
    const risposta = await chiama("save", { revision: salvata ? 1 : 0, content: bozza(), context: { currentNet: 1, vatRate: 99 } });
    expect(risposta.stato).toBe(200);
    // Senza, il PDF che poi prepara chi gli importi li vede si fermava, o usciva senza IVA.
    expect(nelDatabase().context).toMatchObject({ currentNet: 64434.5, vatRate: 10 });
    expect(JSON.stringify(risposta)).not.toMatch(RISERVATO);
  });

  it("se il contratto non si legge non salva, invece di scrivere una bozza che non diventa un PDF", async () => {
    await prepara(OPERATIVO);
    db.erroriProssimi["orders:select"] = "fuori servizio";
    expect((await chiama("save", { content: bozza({ title: "Altro" }) })).stato).toBe(422);
    expect(nelDatabase().content.title).toBe("Massetto in più");
  });

  it("un trattino tolto da un testo ferma il salvataggio: non si indovina quale prezzo manca", async () => {
    await prepara(OPERATIVO);
    const { content } = (await chiama("load")).workspace;
    content.description = "Massetto del bagno";
    expect(await chiama("save", { content })).toMatchObject({ stato: 422, error: TRATTINI_DA_LASCIARE });
    expect(nelDatabase().content.description).toBe(DESCRIZIONE);
  });

  it.each([["la proposta", "proposal"], ["la copia firmata", COPIA]])("%s ha il prezzo stampato: la apre solo chi vede gli importi", async (_quale, file_id) => {
    await prepara(OPERATIVO);
    const negata = await chiama("open", { file_id });
    expect([negata.stato, negata.url]).toEqual([403, undefined]);
    await prepara([...OPERATIVO, IMPORTI]);
    expect((await chiama("open", { file_id })).url).toMatch(/^https:/);
  });

  it("se il permesso non si può verificare si ferma, invece di mostrare o perdere i prezzi", async () => {
    await prepara([...OPERATIVO, IMPORTI], bozza(), IMPORTI);
    expect((await chiama("load")).stato).toBe(403);
    expect((await chiama("save", { content: bozza({ title: "Altro" }) })).stato).toBe(403);
    expect(nelDatabase().content.title).toBe("Massetto in più");
  });
});

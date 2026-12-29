import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto, type Riga } from "../helpers/edgeFinto";
import { leggiFatturaPA } from "../../../supabase/functions/_shared/fatturapaReader";
import { LettoreXmlMinimo } from "../../../supabase/functions/_shared/xmlMinimo";
import { originaleCorrispondeAllaFattura } from "../../../supabase/functions/_shared/originaleFatturaEmessa";
import { bytesToBase64 } from "../../../supabase/functions/_shared/base64";

const runtime = vi.hoisted(() => ({ db: null as unknown as DbMinimo, accesso: true, autenticato: true, nascoste: [] as string[], righeNascoste: [] as string[], tettoRighe: 1000, pagineRighe: 0 }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: (_url: string, key: string, options?: { global?: { headers?: { Authorization?: string } } }) => {
  if (key !== "test-anon") return runtime.db;
  if (options?.global?.headers?.Authorization !== "Bearer demo") throw new Error("JWT mancante");
  return Object.assign(Object.create(runtime.db), {
    from: (tabella: string) => {
      const query = runtime.db.from(tabella);
      if (tabella === "invoice_lines") {
        runtime.pagineRighe++;
        const limit = query.limit.bind(query);
        limit(runtime.tettoRighe);
        query.limit = (richieste: number) => limit(Math.min(richieste,runtime.tettoRighe));
      }
      for (const id of tabella === "invoices" ? runtime.nascoste : tabella === "invoice_lines" ? runtime.righeNascoste : []) query.neq("id", id);
      return query;
    },
    storage: { from: () => ({ download: scarica }) },
  });
} }));
vi.mock("../../../supabase/functions/_shared/effectiveCompany.ts", () => ({ canAccessCompany: async () => runtime.accesso }));

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica xmlns:p="urn:fattura" versione="FPR12">
<FatturaElettronicaHeader>
<DatiTrasmissione><CodiceDestinatario>0000000</CodiceDestinatario></DatiTrasmissione>
<CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>12345678901</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Impresa demo</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore>
<CessionarioCommittente><DatiAnagrafici><CodiceFiscale>RSSMRA80A01H501U</CodiceFiscale><Anagrafica><Nome>Mario</Nome><Cognome>Rossi</Cognome></Anagrafica></DatiAnagrafici><Sede><Indirizzo>Via Prova 10</Indirizzo><CAP>00100</CAP><Comune>Roma</Comune><Nazione>IT</Nazione></Sede></CessionarioCommittente>
</FatturaElettronicaHeader>
<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Data>2026-10-01</Data><Numero>FPR 10/26</Numero><ImportoTotaleDocumento>122.02</ImportoTotaleDocumento></DatiGeneraliDocumento></DatiGenerali>
<DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Posa serramenti</Descrizione><Quantita>2</Quantita><UnitaMisura>pz</UnitaMisura><PrezzoUnitario>50</PrezzoUnitario><PrezzoTotale>100</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee><DatiRiepilogo><AliquotaIVA>22</AliquotaIVA><ImponibileImporto>100</ImponibileImporto><Imposta>22</Imposta></DatiRiepilogo></DatiBeniServizi>
<DatiPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2026-11-01</DataScadenzaPagamento><IBAN>IT00DEMO</IBAN></DettaglioPagamento></DatiPagamento>
</FatturaElettronicaBody></p:FatturaElettronica>`;

const letta = leggiFatturaPA(XML, new LettoreXmlMinimo())!;
const archiviata = (extra: Riga = {}): Riga => ({
  id: "inv-1", company_id: "az-1", external_provider: "xml_import", external_id: "FPR 10/26|2026-10-01",
  external_xml_url: null, invoice_number: letta.numero, issue_date: letta.data, document_type: letta.documentType,
  client_company_name: letta.cliente.nome, client_fiscal_code: letta.cliente.cf, client_address: letta.cliente.indirizzo,
  client_city: letta.cliente.citta, client_zip: letta.cliente.cap, client_country: letta.cliente.paese,
  subtotal: letta.imponibile, tax_amount: letta.imposta, total: letta.totale, paid_amount: 80,
  piano_pagamento: letta.rate, condizioni_pagamento: letta.condizioniPagamento, due_date: letta.scadenza, bank_iban: letta.iban, payment_method: letta.modalitaPagamento, ...extra,
});

let carica: ReturnType<typeof vi.fn>;
let rimuovi: ReturnType<typeof vi.fn>;
let scarica: ReturnType<typeof vi.fn>;
let handler: ((req: Request) => Promise<Response>) | null;

beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob);
  runtime.nascoste = []; runtime.righeNascoste = []; runtime.tettoRighe = 1000; runtime.pagineRighe = 0;
  runtime.db = new DbMinimo(); runtime.accesso = true; runtime.autenticato = true; handler = null;
  runtime.db.tabelle.companies = [{ id: "az-1", vat_number: "12345678901", name: "Impresa demo" }];
  runtime.db.tabelle.profiles = [{ id: "utente-1", company_id: "az-1", is_blocked: false }];
  runtime.db.tabelle.user_roles = [{ user_id: "utente-1", role: "company_admin" }];
  const rpcOriginale = runtime.db.rpc.bind(runtime.db);
  runtime.db.rpc = ((nome: string, args: Record<string, unknown> = {}) => {
    if (nome !== "importa_xml_emessa_atomica") return rpcOriginale(nome, args);
    runtime.db.rpcChiamate.push({ nome, args });
    const corpi = args.p_corpi as Array<{ documento: Riga; righe: Riga[] }>;
    const fatture = runtime.db.tabelle.invoices ?? [];
    if (corpi.some((c) => fatture.some((f) => f.company_id === args.p_company && f.invoice_number === c.documento.invoice_number && f.document_type === c.documento.document_type && String(f.issue_date).slice(0, 4) === String(c.documento.issue_date).slice(0, 4)))) {
      return Promise.resolve({ data: null, error: { code: "23505", message: "collisione" } });
    }
    const ids = corpi.map((c, i) => `invoices-${fatture.length + i + 1}`);
    runtime.db.tabelle.invoices = [...fatture, ...corpi.map((c, i) => ({ ...c.documento, id: ids[i] }))];
    runtime.db.tabelle.invoice_lines = [...(runtime.db.tabelle.invoice_lines ?? []), ...corpi.flatMap((c, i) => c.righe.map((r, j) => ({ ...r, id: `riga-${ids[i]}-${j}`, invoice_id: ids[i] })))];
    return Promise.resolve({ data: ids, error: null });
  }) as typeof runtime.db.rpc;
  runtime.db.rpcs.importa_xml_emessa_originale_completo = ({ p_riferimento, p_fatture, p_righe }) => {
    const ids = (runtime.db.tabelle.invoices ?? []).filter(i => i.external_xml_url === p_riferimento).map(i => i.id);
    const righe = (runtime.db.tabelle.invoice_lines ?? []).filter(l => ids.includes(l.invoice_id)).map(l => l.id);
    return JSON.stringify(ids.sort()) === JSON.stringify([...(p_fatture as string[])].sort()) &&
      JSON.stringify(righe.sort()) === JSON.stringify([...(p_righe as string[])].sort());
  };
  runtime.db.rpcs.riconcilia_cliente_emessa_importata = () => ({ status:"ok",anagrafica_id:"anag-1",customer_id:null,cliente_operativo_mancante:true });
  runtime.db.tabelle.marketing_contacts = [{ id: "cliente-1", company_id: "az-1", fiscal_code: letta.cliente.cf, deleted_at: null }];
  carica = vi.fn(async () => ({ error: null })); rimuovi = vi.fn(async () => ({ error: null }));
  scarica = vi.fn(async () => ({ data: new NodeBlob([XML]), error: null }));
  Object.assign(runtime.db, { auth: { getUser: async () => ({ data: { user: runtime.autenticato ? { id: "utente-1" } : null } }) },
    storage: { from: vi.fn(() => ({ upload: carica, remove: rimuovi })) } });
});
afterEach(() => vi.unstubAllGlobals());

async function importa(corpo: Riga = {}, token = "Bearer demo") {
  const deno = denoFinto({ SUPABASE_URL: "https://example.invalid", SUPABASE_ANON_KEY: "test-anon", SUPABASE_SERVICE_ROLE_KEY: "test-service" });
  if (!handler) {
    vi.resetModules(); vi.stubGlobal("Deno", deno.finto);
    const file = "../../../supabase/functions/importa-fattura-attiva-xml/index.ts";
    await import(/* @vite-ignore */ file);
    handler = deno.gestore() as (req: Request) => Promise<Response>;
  }
  vi.stubGlobal("Deno", deno.finto);
  const response = await handler(new Request("https://example.invalid/import", { method: "POST", headers: { Authorization: token, "Content-Type": "application/json" },
    body: JSON.stringify({ company_id: "az-1", xml_content: XML, ...corpo }) }));
  return { status: response.status, data: await response.json() };
}

function esistente(extra: Riga = {}) {
  runtime.db.tabelle.invoices = [archiviata(extra)];
  runtime.db.tabelle.invoice_lines = letta.righe.map((r, i) => ({ ...r, id: `riga-${i}`, invoice_id: "inv-1" }));
}

describe("Originale emessa: confronto prima di collegarlo allo storico", () => {
  it("un cliente o dipendente senza accesso fatturazione non può importare emesse",async()=>{
    runtime.db.tabelle.user_roles=[{user_id:"utente-1",role:"customer"}];
    expect((await importa()).status).toBe(403);expect(runtime.db.scritture).toHaveLength(0);expect(carica).not.toHaveBeenCalled();
  });
  it("lo staff con sola lettura fatture viene fermato prima dell'archiviazione e della ricerca duplicati", async () => {
    runtime.db.tabelle.user_roles = [{user_id:"utente-1", role:"company_staff"}];
    runtime.db.tabelle.staff_permissions = [{user_id:"utente-1", company_id:"az-1", can_view_billing:true, can_manage_payments:false}];
    esistente({external_xml_url:"fatture-xml/az-1/originale.xml"});
    expect((await importa()).status).toBe(403);
    expect(carica).not.toHaveBeenCalled(); expect(scarica).not.toHaveBeenCalled();
    expect(runtime.db.rpcChiamate).toHaveLength(0);
  });
  it("lo staff abilitato alla scrittura può importare", async () => {
    runtime.db.tabelle.user_roles = [{user_id:"utente-1", role:"company_staff"}];
    runtime.db.tabelle.staff_permissions = [{user_id:"utente-1", company_id:"az-1", can_view_billing:true, can_manage_payments:true}];
    expect((await importa()).status).toBe(200);
  });
  it("un duplicato nascosto dalla RLS produce solo il conflitto generico senza ID e senza download", async () => {
    esistente({external_xml_url:"fatture-xml/az-1/originale.xml"});
    runtime.nascoste = ["inv-1"];
    const result = await importa();
    expect(result.status).toBe(409); expect(result.data).not.toHaveProperty("id");
    expect(result.data).not.toHaveProperty("ids"); expect(scarica).not.toHaveBeenCalled();
  });
  it.each(["corpo", "riga"])("verifica anche un %s aggiuntivo nascosto prima del confronto storage", async (tipo) => {
    const percorso = "fatture-xml/az-1/originale.xml";
    esistente({external_xml_url:percorso});
    if (tipo === "corpo") {
      runtime.db.tabelle.invoices.push(archiviata({id:"altro", external_id:"altro", external_xml_url:percorso}));
      runtime.nascoste = ["altro"];
    } else {
      runtime.db.tabelle.invoice_lines.push({id:"nascosta", invoice_id:"inv-1", description:"Riservata"});
      runtime.righeNascoste = ["nascosta"];
    }
    const result = await importa();
    expect(result.status).toBe(409); expect(result.data).not.toHaveProperty("ids");
    expect(scarica).not.toHaveBeenCalled(); expect(carica).not.toHaveBeenCalled();
  });
  it("una nuova emessa recupera l'anagrafica fiscale senza creare lead CRM",async()=>{
    const result=await importa();expect(result.status).toBe(200);expect(result.data.anagrafica_id).toBe("anag-1");
    expect(runtime.db.rpcChiamate).toContainEqual({nome:"riconcilia_cliente_emessa_importata",args:{p_company_id:"az-1",p_invoice_id:"invoices-1",p_apply:true}});
    expect(runtime.db.scritture.some(s=>s.tabella==="marketing_contacts"&&s.tipo==="insert")).toBe(false);
  });
  it("riconosce il documento, usando i totali dichiarati anche quando diversi dalla somma righe", () => {
    expect(letta.totale).toBe(122.02);
    expect(originaleCorrispondeAllaFattura(archiviata(), letta, letta.righe.map(r => ({ ...r })))).toBe(true);
  });
  it.each([
    ["client_fiscal_code", "ALTROCF"], ["client_address", "Via diversa"], ["subtotal", 101], ["total", 122],
    ["document_type", "credit_note"], ["invoice_number", "FPR 11/26"], ["issue_date", "2026-09-01"],
    ["bank_iban", "IT99ALTRO"], ["due_date", "2026-12-01"], ["tax_amount", null],
  ])("non collega un originale differente per %s", (campo, valore) => {
    expect(originaleCorrispondeAllaFattura(archiviata({ [campo]: valore }), letta, letta.righe.map(r => ({ ...r })))).toBe(false);
  });
  it.each(["description", "quantity", "unit_price", "line_net", "line_tax", "line_gross", "discount_percent", "tax_nature"])("controlla anche %s delle righe", campo => {
    const righe = letta.righe.map(r => ({ ...r, [campo]: typeof r[campo as keyof typeof r] === "number" ? 999 : "altra voce" }));
    expect(originaleCorrispondeAllaFattura(archiviata(), letta, righe)).toBe(false);
  });
  it("rifiuta rate o condizioni di pagamento diverse", () => {
    const righe = letta.righe.map(r => ({ ...r }));
    expect(originaleCorrispondeAllaFattura(archiviata({ condizioni_pagamento: "TP01" }), letta, righe)).toBe(false);
    expect(originaleCorrispondeAllaFattura(archiviata({ piano_pagamento: [{ ...letta.rate[0], importo: 999 }] }), letta, righe)).toBe(false);
    expect(originaleCorrispondeAllaFattura(archiviata({ piano_pagamento: [] }), letta, righe)).toBe(false);
  });
  it("senza righe rifiuta il collegamento automatico", () => {
    expect(originaleCorrispondeAllaFattura(archiviata(), letta, [])).toBe(false);
  });
});

describe("Gestore vero importa-fattura-attiva-xml (database e storage finti)", () => {
  it("archivia l'XML in privato senza sovrascriverlo e conserva i dettagli fiscali", async () => {
    const originale = new TextEncoder().encode(XML.replace(/\n/g, "\r\n"));
    const result = await importa({ originale_base64: bytesToBase64(originale), nome_originale: "IT01234567890_X123.xml" });
    expect(result.status).toBe(200);
    const invoice = runtime.db.tabelle.invoices[0];
    expect(invoice).toMatchObject({ client_fiscal_code: letta.cliente.cf, client_address: "Via Prova 10", total: 122.02, status: "issued" });
    expect(invoice.external_xml_url).toMatch(/^fatture-xml\/az-1\/emesse-importate\/.*\.xml$/);
    expect(String(invoice.external_xml_url).endsWith("/IT01234567890_X123.xml")).toBe(true);
    expect(carica).toHaveBeenCalledWith(expect.stringMatching(/^az-1\//), expect.any(Blob), { upsert: false });
    const blob = carica.mock.calls[0][1] as Blob;
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(originale));
    expect(runtime.db.tabelle.invoice_lines[0].description).toBe("Posa serramenti");
  });
  it("non collega automaticamente un originale allo storico anche se i dati fiscali coincidono", async () => {
    esistente(); const prima = structuredClone(runtime.db.tabelle.invoices[0]);
    const result = await importa();
    expect(result.status).toBe(409);
    expect(result.data.error).toContain("Non è possibile verificare");
    expect(carica).not.toHaveBeenCalled();
    expect(runtime.db.scritture).toHaveLength(0);
    expect(runtime.db.tabelle.invoices[0]).toEqual(prima);
  });
  it("non collega un originale allo storico di un altro cliente con lo stesso numero e data", async () => {
    esistente({ client_fiscal_code: "VRDLGI80A01H501B", client_vat_number: null });
    const result = await importa();
    expect(result.status).toBe(409);
    expect(carica).not.toHaveBeenCalled();
    expect(runtime.db.scritture).toHaveLength(0);
  });
  it("non collega un originale allo storico se manca un identificativo fiscale verificabile del cliente", async () => {
    esistente({ client_vat_number: null, client_fiscal_code: null });
    const result = await importa();
    expect(result.status).toBe(409);
    expect(result.data.error).toContain("Non è possibile verificare");
    expect(carica).not.toHaveBeenCalled();
    expect(runtime.db.scritture).toHaveLength(0);
  });
  it("un originale già presente non viene rimpiazzato", async () => {
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    expect((await importa()).data).toMatchObject({ duplicate: true });
    expect(carica).not.toHaveBeenCalled(); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("stesso numero e data ma file diverso: non lo dichiara duplicato", async () => {
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    const result = await importa({ xml_content: XML.replace("Posa serramenti", "Fornitura serramenti") });
    expect(result.status).toBe(409);
    expect(result.data.error).toContain("non coincidono");
    expect(carica).not.toHaveBeenCalled(); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("originale non leggibile: non dichiara un duplicato non verificato", async () => {
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    scarica.mockResolvedValue({ data: null, error: { message: "offline" } });
    expect((await importa()).status).toBe(503);
    expect(runtime.db.scritture).toHaveLength(0);
  });
  it("importa e riconosce al retry un documento senza righe con originale identico", async () => {
    const vuota = XML.replace(/<DettaglioLinee>[\s\S]*?<\/DettaglioLinee>/, "");
    const prima = await importa({ xml_content: vuota });
    expect(prima.status).toBe(200);
    expect(runtime.db.tabelle.invoice_lines).toHaveLength(0);
    scarica.mockResolvedValue({ data: new NodeBlob([vuota]), error: null });
    const retry = await importa({ xml_content: vuota });
    expect(retry.data).toMatchObject({ duplicate: true, id: prima.data.id });
    expect(runtime.db.tabelle.invoices).toHaveLength(1);
  });
  it("retry di un XML senza righe è duplicato solo se l'originale coincide", async () => {
    const vuota = XML.replace(/<DettaglioLinee>[\s\S]*?<\/DettaglioLinee>/, "");
    const dati = leggiFatturaPA(vuota, new LettoreXmlMinimo())!;
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    runtime.db.tabelle.invoice_lines = [];
    scarica.mockResolvedValue({ data: new NodeBlob([vuota]), error: null });
    expect(dati.righe).toHaveLength(0);
    expect((await importa({ xml_content: vuota })).data).toMatchObject({ duplicate: true });
    scarica.mockResolvedValue({ data: new NodeBlob([XML]), error: null });
    expect((await importa({ xml_content: vuota })).status).toBe(409);
  });
  it("riconosce tutte le 1.005 righe con un tetto REST di 137 righe per richiesta", async () => {
    runtime.tettoRighe = 137;
    const riga = XML.match(/<DettaglioLinee>[\s\S]*?<\/DettaglioLinee>/)![0];
    const molte = XML.replace(riga, Array.from({length:1005}, (_, i) =>
      riga.replace("<NumeroLinea>1</NumeroLinea>", `<NumeroLinea>${i+1}</NumeroLinea>`)).join(""));
    const prima = await importa({xml_content: molte});
    expect(prima.status).toBe(200);
    scarica.mockResolvedValue({data:new NodeBlob([molte]), error:null});
    expect((await importa({xml_content: molte})).data).toMatchObject({duplicate:true, id:prima.data.id});
    expect(runtime.pagineRighe).toBe(9);
    const verifica = runtime.db.rpcChiamate.find(r => r.nome === "importa_xml_emessa_originale_completo");
    expect(verifica?.args.p_righe).toHaveLength(1005);
  });
  it("il nuovo tentativo non presenta come completa una fattura senza righe", async () => {
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    runtime.db.tabelle.invoice_lines = [];
    const result = await importa();
    expect(result.status).toBe(409);
    expect(result.data.error).toContain("righe");
    expect(runtime.db.scritture).toHaveLength(0);
  });
  it("se il salvataggio atomico fallisce non conserva testate parziali", async () => {
    const rpc = runtime.db.rpc.bind(runtime.db);
    runtime.db.rpc = ((nome: string, args: Record<string, unknown> = {}) => nome === "importa_xml_emessa_atomica"
      ? Promise.resolve({ data: null, error: { code: "23502", message: "riga non valida" } }) : rpc(nome, args)) as typeof runtime.db.rpc;
    const result = await importa();
    expect(result.status).toBe(500);
    expect(runtime.db.tabelle.invoices ?? []).toHaveLength(0);
    expect(rimuovi).toHaveBeenCalledExactlyOnceWith([carica.mock.calls[0][0]]);
  });
  it("non legge un file appartenente a un'altra azienda", async () => {
    esistente({ external_xml_url: "fatture-xml/az-2/originale.xml" });
    expect((await importa()).status).toBe(409);
    expect(scarica).not.toHaveBeenCalled();
  });
  it("stesso numero ma dati diversi: rifiuta, senza duplicare o cambiare lo storico", async () => {
    esistente({ total: 999 });
    expect((await importa()).status).toBe(409);
    expect(carica).not.toHaveBeenCalled(); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("non sostituisce una fattura emessa nativamente", async () => {
    esistente({ external_provider: null });
    expect((await importa()).status).toBe(409);
    expect(rimuovi).toHaveBeenCalledExactlyOnceWith([carica.mock.calls[0][0]]); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("rifiuta una fattura ricevuta prima di qualsiasi scrittura", async () => {
    runtime.db.tabelle.companies[0].vat_number = "99999999999";
    expect((await importa()).status).toBe(422);
    expect(carica).not.toHaveBeenCalled(); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("l'azienda non autorizzata non può leggere o archiviare il documento", async () => {
    runtime.accesso = false;
    expect((await importa()).status).toBe(403);
    expect(carica).not.toHaveBeenCalled(); expect(runtime.db.scritture).toHaveLength(0);
  });
  it("senza autenticazione rifiuta", async () => {
    expect((await importa({}, "")).status).toBe(401);
    runtime.autenticato = false;
    expect((await importa()).status).toBe(401);
    expect(carica).not.toHaveBeenCalled();
  });
  it("il testo dichiarato non può cambiare i dati del file originale", async () => {
    expect((await importa({ originale_base64: bytesToBase64(new TextEncoder().encode(XML)), xml_content: XML.replace("122.02", "999") })).status).toBe(200);
    expect(runtime.db.tabelle.invoices[0].total).toBe(122.02);
  });
  it("file originale invalido: non si ripiega sul testo XML dichiarato", async () => {
    expect((await importa({ originale_base64: bytesToBase64(new TextEncoder().encode("non XML")) })).status).toBe(422);
    expect(runtime.db.scritture).toHaveLength(0); expect(carica).not.toHaveBeenCalled();
  });
  it("un XML multicorpo invia entrambi i documenti alla stessa operazione atomica", async () => {
    const body = XML.match(/<FatturaElettronicaBody>[\s\S]*?<\/FatturaElettronicaBody>/)![0];
    const split = body.replace("FPR 10/26", "FPR 11/26").replace("</Imposta>", "</Imposta><EsigibilitaIVA>S</EsigibilitaIVA>");
    const multicorpo = XML.replace("</p:FatturaElettronica>", split + "</p:FatturaElettronica>");
    const result = await importa({ xml_content: multicorpo });
    expect(result.status).toBe(200);
    expect(result.data.ids).toHaveLength(2);
    expect(runtime.db.rpcChiamate.filter(x => x.nome === "importa_xml_emessa_atomica")).toHaveLength(1);
    expect(runtime.db.tabelle.invoices.map(x => x.invoice_number)).toEqual(["FPR 10/26", "FPR 11/26"]);
    expect(runtime.db.tabelle.invoices.map(x => x.external_tax_summary)).toEqual([
      [{ aliquota: "22", natura: null, imponibile: 100, imposta: 22, esigibilita: "I" }],
      [{ aliquota: "22", natura: null, imponibile: 100, imposta: 22, esigibilita: "S" }],
    ]);
    scarica.mockResolvedValue({ data: new NodeBlob([multicorpo]), error: null });
    expect((await importa({ xml_content: multicorpo })).data).toMatchObject({ duplicate: true });

    scarica.mockClear();
    runtime.db.tabelle.invoices[1].external_tax_summary = runtime.db.tabelle.invoices[0].external_tax_summary;
    expect((await importa({ xml_content: multicorpo })).status).toBe(409);
    expect(scarica).not.toHaveBeenCalled();
    expect(carica).toHaveBeenCalledOnce();
  });
  it.each(["<Imposta>errata</Imposta>", "<Imposta>22errata</Imposta>", ""])(
    "ferma l'intero lotto se l'imposta del secondo corpo non è valida (%s)", async (campo) => {
    const body = XML.match(/<FatturaElettronicaBody>[\s\S]*?<\/FatturaElettronicaBody>/)![0];
    const errato = body.replace("FPR 10/26", "FPR 11/26").replace("<Imposta>22</Imposta>", campo);
    const lotto = XML.replace("</p:FatturaElettronica>", errato + "</p:FatturaElettronica>");
    expect((await importa({ xml_content: lotto })).status).toBe(422);
    expect(carica).not.toHaveBeenCalled();
    expect(runtime.db.rpcChiamate).toHaveLength(0);
    expect(runtime.db.tabelle.invoices ?? []).toHaveLength(0);
  });
  it("conserva l'imposta zero e un totale esplicito pari a zero", async () => {
    const esente = XML.replaceAll("<AliquotaIVA>22</AliquotaIVA>", "<AliquotaIVA>0</AliquotaIVA><Natura>N2.2</Natura>")
      .replace("<Imposta>22</Imposta>", "<Imposta>0.00</Imposta>")
      .replace("<ImportoTotaleDocumento>122.02</ImportoTotaleDocumento>", "<ImportoTotaleDocumento>0.00</ImportoTotaleDocumento>");
    expect((await importa({ xml_content: esente })).status).toBe(200);
    expect(runtime.db.tabelle.invoices[0]).toMatchObject({
      tax_amount: 0, total: 0,
      external_tax_summary: [{ aliquota: "0", natura: "N2.2", imponibile: 100, imposta: 0, esigibilita: "I" }],
    });
  });
  it("un corpo nascosto al retry blocca il lotto prima di scaricare l'originale del primo", async () => {
    const corpo = XML.match(/<FatturaElettronicaBody>[\s\S]*?<\/FatturaElettronicaBody>/)![0];
    const lotto = XML.replace("</p:FatturaElettronica>", corpo.replace("FPR 10/26", "FPR 11/26") + "</p:FatturaElettronica>");
    const primo = await importa({xml_content: lotto});
    runtime.nascoste = [primo.data.ids[1]];
    const retry = await importa({xml_content: lotto});
    expect(retry.status).toBe(409); expect(retry.data).not.toHaveProperty("ids");
    expect(scarica).not.toHaveBeenCalled(); expect(carica).toHaveBeenCalledTimes(1);
  });
  it("al retry multicorpo verifica file e posizione di ogni documento", async () => {
    const corpo = XML.match(/<FatturaElettronicaBody>[\s\S]*?<\/FatturaElettronicaBody>/)![0];
    const lotto = XML.replace("</p:FatturaElettronica>", corpo.replace("FPR 10/26", "FPR 11/26") + "</p:FatturaElettronica>");
    expect((await importa({ xml_content: lotto })).status).toBe(200);
    expect(runtime.db.tabelle.invoices.map((f) => f.external_xml_body_index)).toEqual([0, 1]);
    scarica.mockResolvedValue({ data: new NodeBlob([lotto]), error: null });
    expect((await importa({ xml_content: lotto })).data).toMatchObject({ duplicate: true });
    runtime.db.tabelle.invoices[1].external_xml_body_index = 0;
    expect((await importa({ xml_content: lotto })).status).toBe(409);
  });
  it("il vecchio invio di solo testo con encoding non UTF-8 chiede il file, senza archiviarlo corrotto", async () => {
    expect((await importa({ xml_content: XML.replace("UTF-8", "ISO-8859-1") })).status).toBe(422);
    expect(carica).not.toHaveBeenCalled();
  });
  it("la fattura nel cestino non viene modificata o duplicata", async () => {
    esistente({ deleted_at: "2026-10-08T10:00:00Z" });
    expect((await importa()).status).toBe(409);
    expect(runtime.db.scritture).toHaveLength(0); expect(carica).not.toHaveBeenCalled();
  });
  it("errore nella lettura dei doppioni: nessuna creazione basata su un'assenza non verificata", async () => {
    const from = runtime.db.from.bind(runtime.db);
    runtime.db.from = ((tabella: string) => {
      const q = from(tabella);
      if (tabella === "invoices") Object.assign(q, { maybeSingle: async (): Promise<{ data: null; error: { message: string } }> => ({ data: null, error: { message: "offline" } }) });
      return q;
    }) as typeof runtime.db.from;
    expect((await importa()).status).toBe(500);
    expect(runtime.db.scritture).toHaveLength(0); expect(carica).not.toHaveBeenCalled();
  });
  it("errore SQL certo: rimuove soltanto l'originale appena caricato", async () => {
    const rpc = runtime.db.rpc.bind(runtime.db);
    runtime.db.rpc = ((nome: string, args: Record<string, unknown> = {}) => nome === "importa_xml_emessa_atomica"
      ? Promise.resolve({ data: null, error: { code: "23514", message: "insert failed" } }) : rpc(nome, args)) as typeof runtime.db.rpc;
    expect((await importa()).status).toBe(500);
    expect(rimuovi).toHaveBeenCalledExactlyOnceWith([carica.mock.calls[0][0]]);
    expect(runtime.db.tabelle.invoices ?? []).toHaveLength(0);
  });
  it("esito di rete incerto: conserva il file che potrebbe essere già collegato", async () => {
    const rpc = runtime.db.rpc.bind(runtime.db);
    runtime.db.rpc = ((nome: string, args: Record<string, unknown> = {}) => nome === "importa_xml_emessa_atomica"
      ? Promise.resolve({ data: null, error: { code: "", message: "timeout" } }) : rpc(nome, args)) as typeof runtime.db.rpc;
    expect((await importa()).status).toBe(503);
    expect(carica).toHaveBeenCalledOnce(); expect(rimuovi).not.toHaveBeenCalled();
  });
  it("storage fallito: non registra una nuova fattura", async () => {
    carica.mockResolvedValue({ error: { message: "offline" } });
    expect((await importa()).status).toBe(500);
    expect(runtime.db.tabelle.invoices ?? []).toHaveLength(0);
    expect(runtime.db.scritture).toHaveLength(0);
  });
  it("fattura e nota di credito con stesso numero e data usano identità distinte", async () => {
    esistente({ external_xml_url: "fatture-xml/az-1/originale.xml" });
    const nota = XML.replace("<TipoDocumento>TD01</TipoDocumento>", "<TipoDocumento>TD04</TipoDocumento>");
    const result = await importa({ xml_content: nota });
    expect(result.status).toBe(200);
    expect(runtime.db.tabelle.invoices).toHaveLength(2);
    expect(runtime.db.tabelle.invoices[1]).toMatchObject({ document_type: "credit_note", external_id: `credit_note|${letta.numero}|${letta.data}` });
  });

});

describe("Nota di credito emessa: collegamento alla fattura citata dal file", () => {
  const collegate = (dati: string) => `<DatiFattureCollegate>${dati}</DatiFattureCollegate>`;
  const nota = (blocchi: string) => XML.replace("<TipoDocumento>TD01", "<TipoDocumento>TD04")
    .replace("</DatiGeneraliDocumento>", `</DatiGeneraliDocumento>${blocchi}`);
  const UNA = collegate("<IdDocumento> FPR 9/26 </IdDocumento><Data>2026-09-01</Data>");
  const chiamate = () => runtime.db.rpcChiamate.filter((r) => r.nome === "nota_emessa_da_xml").map((r) => r.args);

  it("legge numero e data, una volta sola; la data impossibile resta vuota; sulle fatture non legge niente", () => {
    const leggi = (x: string) => leggiFatturaPA(x, new LettoreXmlMinimo())!.fattureCollegate;
    expect(leggi(nota(UNA + UNA))).toEqual([{ numero: "FPR 9/26", data: "2026-09-01" }]);
    expect(leggi(nota(collegate("<IdDocumento>7</IdDocumento><Data>2026-02-31</Data>")))).toEqual([{ numero: "7", data: null }]);
    expect(leggi(nota(collegate("<Data>2026-09-01</Data>")))).toBeUndefined();
    expect(leggi(nota(UNA).replace("TD04", "TD01"))).toBeUndefined();
  });

  it("passa il riferimento al database e, se collega, non avvisa di niente", async () => {
    runtime.db.rpcs.nota_emessa_da_xml = () => ({ esito: "collegata" });
    const r = await importa({ xml_content: nota(UNA) });
    expect(r.status).toBe(200);
    expect(chiamate()).toEqual([{ p_nota: "invoices-1", p_riferimenti: [{ numero: "FPR 9/26", data: "2026-09-01" }] }]);
    expect(r.data.warning ?? "").not.toMatch(/storna/);
  });

  it.each([
    ["caso dubbio", () => ({ esito: "da_verificare", motivo: "non_trovata" })],
    ["errore del database", () => { throw new Error("lock timeout"); }],
  ])("%s: la nota resta importata e l'avviso dice dove collegarla", async (_nome, risposta) => {
    runtime.db.rpcs.nota_emessa_da_xml = risposta as never;
    const r = await importa({ xml_content: nota(UNA) });
    expect(r.data).toMatchObject({ success: true, ids: ["invoices-1"] });
    expect(r.data.warning).toContain("Nota di credito FPR 10/26: scegli dal dettaglio quale fattura storna.");
    expect(runtime.db.tabelle.invoices).toHaveLength(1);
  });

  it("una fattura normale non chiede nessun collegamento", async () => {
    expect((await importa()).status).toBe(200);
    expect(chiamate()).toEqual([]);
  });
});

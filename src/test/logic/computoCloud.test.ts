import "fake-indexeddb/auto";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ getUser:vi.fn(), from: vi.fn(), rpc: vi.fn(), upload: vi.fn(), download: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth:{getUser:api.getUser}, from: api.from, rpc: api.rpc, storage: { from: () => ({ upload: api.upload, download: api.download }) } } }));
import { computoCloudAttivo, confermaProgettoComputo, ConflittoComputoCloud, improntaComputo, leggiComputoCloud, percorsoAllegatoComputo, preparaAllegatiCloud, salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { bozzaVuota, voceVuota, type BozzaComputo } from "@/lib/computo/editorNativo";
import { nuovaPlanimetria } from "../../../shared/planimetrie/modello";
import { caricaAllegatoLocale, leggiAllegatoLocale } from "@/lib/computo/allegatiLocali";
import { DEMO_COMPANY_2_ID as company } from "@/lib/constants/demoCompany";
const id = "e2f3c53c-14b2-4e29-b68f-5dafcbb4acbd";
beforeAll(() => { vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("crypto", webcrypto); });
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.clearAllMocks(); api.getUser.mockResolvedValue({data:{user:{id:"actual-actor"}},error:null});api.rpc.mockReset(); api.rpc.mockImplementation((name:string,args:{p_id:string;p_revision:number})=>Promise.resolve({data:name.startsWith("commercial_")?"stage-id":{id:args.p_id,revision:args.p_revision+1,updated_at:"2026-12-01T10:00:00Z"},error:null})); api.upload.mockResolvedValue({ error: null }); });
function table(result: unknown) {
  const chain = { insert: vi.fn(), update: vi.fn(), select: vi.fn(), eq: vi.fn(), single: vi.fn(), maybeSingle: vi.fn() };
  for (const key of ["insert", "update", "select", "eq"] as const) chain[key].mockReturnValue(chain);
  chain.single.mockResolvedValue(result); chain.maybeSingle.mockResolvedValue(result); 
  // Nessuna offerta in mano al cliente: il controllo del vecchio link non c'entra con questi casi.
  const nessuna = { select: () => nessuna, eq: () => nessuna, maybeSingle: async (): Promise<unknown> => ({ data: null, error: null }) };
  api.from.mockImplementation((nome: string) => nome === "quotes" ? nessuna : chain); return chain;
}
describe("computo nel gestionale per ogni azienda", () => {
  it.each(["identiche", "bozza diversa", "pianta diversa"])("risposta persa dopo la conferma con copie %s", async caso => {
    const documento = nuovaPlanimetria();
    const origine: NonNullable<BozzaComputo["piantaOrigine"]> = { id: crypto.randomUUID(), titolo: "Piano terra", livelloId: documento.livelli[0].id, propostaId: null, versione: 1 };
    const prima = { ...bozzaVuota(), piantaOrigine: origine, voci: [{ ...voceVuota(), costo: "8", quantita: "2" }] };
    const dopo = { ...prima, piantaOrigine: { ...origine, versione: 2 } };
    const attesa = { ...dopo, voci: dopo.voci.map(v => ({ ...v, costo: "" })) };
    const bozzaArchiviata = table({ data: { id, revision: 2, payload: { ...attesa, titolo: caso === "bozza diversa" ? "Altro titolo" : attesa.titolo }, updated_at: "2026-11-28" } });
    const piantaArchiviata = table({ data: { numero: 2, documento: caso === "pianta diversa" ? { ...documento, titolo: "Altra pianta" } : documento } });
    api.from.mockImplementation(tabella => tabella === "computo_preventivo_drafts" ? bozzaArchiviata : piantaArchiviata);
    api.rpc.mockResolvedValue({ data: null, error: { code: "", message: "Failed to fetch" }, status: 0 });
    const conferma = confermaProgettoComputo(company, id, 1, { documento, versioneAttesa: 1, prima, dopo });
    if (caso === "identiche") await expect(conferma).resolves.toMatchObject({ id, revision: 2, bozza: { voci: [{ costo: "8" }] } });
    else await expect(conferma).rejects.toThrow("Conferma non verificata");
    expect(api.rpc).toHaveBeenCalledTimes(1);
  });
  it("si attiva per ogni azienda con un identificativo valido", () => {
    expect(computoCloudAttivo(company)).toBe(true);
    expect(computoCloudAttivo(undefined)).toBe(false);
    expect(computoCloudAttivo("altra-azienda")).toBe(false); // non è un identificativo
    expect(computoCloudAttivo("2bcf5b54-858b-42f4-8aab-6a13b8d6587f")).toBe(true); // ogni azienda, non solo Demo 2
  });
  it("rifiuta altri tenant e percorsi non UUID prima di contattare Supabase", async () => {
    await expect(leggiComputoCloud("altra-azienda", id)).rejects.toThrow(/non riconosciuti/);
    expect(() => percorsoAllegatoComputo(company, "../altro", id)).toThrow();
    expect(() => percorsoAllegatoComputo(company, id, "../altro")).toThrow();
    expect(api.from).not.toHaveBeenCalled();
  });
  it("conserva dati e IVA con revisione iniziale", async () => {
    const t = table({ data: { id, revision: 1, updated_at: "2026-10-28" }, error: null });
    const bozza = { ...bozzaVuota(), ivaModalita: "applicata" as const, ivaAliquota: "10" };
    const result = await salvaComputoCloud(company, id, "scope", bozza, 0);
    expect(result.bozza.ivaAliquota).toBe("10"); expect(api.rpc).toHaveBeenCalledWith("computo_preventivo_salva_progressivo",expect.objectContaining({p_company_id:company,p_revision:0,p_payload:expect.objectContaining({ivaAliquota:"10"})}));
    expect(t.insert).not.toHaveBeenCalled();
  });
  it("la lettura per il riuso cerca la bozza per azienda e documento, senza leggere la tabella dei costi", async () => {
    const t = table({ data: { id, revision: 1, payload: bozzaVuota(), updated_at: "2026-10-28" }, error: null });
    expect(await leggiComputoCloud(company, id, { includiCosti: false })).toMatchObject({ id, revision: 1 });
    expect(api.from).toHaveBeenCalledExactlyOnceWith("computo_preventivo_drafts");
    expect(t.eq).toHaveBeenCalledWith("company_id", company);
    expect(t.eq).toHaveBeenCalledWith("id", id);
  });
  it("costi non letti: lo dice invece di aprire il computo senza costi, che il salvataggio cancellerebbe", async () => {
    const bozza = table({ data: { id, revision: 1, payload: bozzaVuota(), updated_at: "2026-12-28" }, error: null });
    const costi = table({ data: null, error: { message: "giù" } });
    api.from.mockImplementation((nome: string) => nome === "computo_preventivo_costi" ? costi : bozza);
    await expect(leggiComputoCloud(company, id)).rejects.toThrow("I costi di questo computo non si leggono");
    // Chi non ha il permesso riceve zero righe senza errore: apre come prima.
    const nessuno = table({ data: null, error: null });
    api.from.mockImplementation((nome: string) => nome === "computo_preventivo_costi" ? nessuno : bozza);
    expect(await leggiComputoCloud(company, id)).toMatchObject({ id, revision: 1 });
  });
  it("aggiorna solo la revisione letta, mai con upsert", async () => {
    const t = table({ data: { id, revision: 3 }, error: null });
    await salvaComputoCloud(company, id, "scope", bozzaVuota(), 2);
    expect(api.rpc).toHaveBeenCalledWith("computo_preventivo_salva_progressivo",expect.objectContaining({p_id:id,p_revision:2}));
    expect(t.update).not.toHaveBeenCalled();
  });
  it.each([{ data: null, error: null }, { data: null, error: { code: "23505" } }])("segnala un conflitto senza sovrascrivere", async result => {
    table(result); api.rpc.mockResolvedValue({data:null,error:{code:"PT409"}}); await expect(salvaComputoCloud(company, id, "scope", bozzaVuota(), 1)).rejects.toBeInstanceOf(ConflittoComputoCloud);
  });
  it("non segnala successo e non avanza la revisione se il salvataggio atomico dei costi fallisce",async()=>{
    const bozza=bozzaVuota();table({data:null,error:null});
    api.rpc.mockResolvedValue({data:null,error:{code:'42501'}});
    await expect(salvaComputoCloud(company,id,'scope',bozza,1)).rejects.toThrow('Bozza e costi non salvati');
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith('computo_preventivo_salva_progressivo',expect.objectContaining({p_revision:1}));
    expect(api.from.mock.calls).toEqual([['quotes']]);
    api.rpc.mockResolvedValue({data:{id,revision:2,updated_at:'2026-12-01T10:00:00Z'},error:null});
    expect(await salvaComputoCloud(company,id,'scope',bozza,1)).toMatchObject({revision:2});
  });
  it("carica anche gli allegati esclusi dal PDF e tollera solo duplicati immutabili", async () => {
    const scope = crypto.randomUUID(); const meta = await caricaAllegatoLocale(scope, new NodeFile(["test"], "tavola.pdf", { type: "application/pdf" }) as unknown as File, "planimetria");
    table({ data: { id, revision: 1 }, error: null }); api.upload.mockResolvedValue({ error: { statusCode: "409" } });
    await salvaComputoCloud(company, id, scope, { ...bozzaVuota(), allegati: [{ ...meta, includi: false }] }, 0);
    expect(api.upload).toHaveBeenCalledWith(percorsoAllegatoComputo(company, id, meta.id), expect.anything(), { contentType: "application/pdf", upsert: false });
  });
  it.each([0,2])("autorizza la fonte vera prima del caricamento nella revisione %s", async revision => {
    const draftId=crypto.randomUUID(),scope=crypto.randomUUID();
    const meta=await caricaAllegatoLocale(scope,new NodeFile(["private"],"private.pdf",{type:"application/pdf"}) as unknown as File,"planimetria");
    table({data:{id:draftId,revision:revision+1},error:null});
    await salvaComputoCloud(company,draftId,scope,{...bozzaVuota(),allegati:[meta]},revision);
    expect(api.rpc).toHaveBeenCalledWith("commercial_storage_stage",expect.objectContaining({p_source_type:revision===0?"personal_upload":"computo_preventivo_drafts",p_source_id:revision===0?"actual-actor":draftId,p_path:percorsoAllegatoComputo(company,draftId,meta.id)}));
    expect(api.rpc.mock.invocationCallOrder[0]).toBeLessThan(api.upload.mock.invocationCallOrder[0]);
  });
  it("non carica allegati né aggiorna una bozza dopo revoca della fonte",async()=>{
    const draftId=crypto.randomUUID(),scope=crypto.randomUUID();const meta=await caricaAllegatoLocale(scope,new NodeFile(["private"],"private.pdf",{type:"application/pdf"}) as unknown as File,"planimetria");
    const t=table({data:{id:draftId,revision:2},error:null});api.rpc.mockResolvedValue({data:null,error:{code:"42501"}});
    await expect(salvaComputoCloud(company,draftId,scope,{...bozzaVuota(),allegati:[meta]},1)).rejects.toMatchObject({code:"42501"});expect(api.upload).not.toHaveBeenCalled();expect(t.update).not.toHaveBeenCalled();
  });
  it("non conferma i dati se un file manca", async () => {
    const scope = crypto.randomUUID(); const meta = await caricaAllegatoLocale(scope, new NodeFile(["test"], "foto.jpg", { type: "image/jpeg" }) as unknown as File, "foto");
    await expect(salvaComputoCloud(company, id, "altro-scope", { ...bozzaVuota(), allegati: [meta] }, 0)).rejects.toThrow(/mancante/);
    expect(api.from).not.toHaveBeenCalled();
  });
  it("recupera file e metadati in una cache completamente vuota", async () => {
    const scope = crypto.randomUUID(); const meta = await caricaAllegatoLocale(scope, new NodeFile(["test"], "tavola.pdf", { type: "application/pdf" }) as unknown as File, "planimetria");
    api.download.mockResolvedValue({ data: new NodeBlob(["test"], { type: "application/pdf" }), error: null });
    const fresh = crypto.randomUUID(); await preparaAllegatiCloud(company, id, fresh, { ...bozzaVuota(), allegati: [meta] });
    expect((await leggiAllegatoLocale(fresh, meta.id))?.size).toBe(4); expect(api.download).toHaveBeenCalledOnce();
  });
  it("non ripristina file parziali se il download fallisce", async () => {
    const scope = crypto.randomUUID(); const meta = await caricaAllegatoLocale(scope, new NodeFile(["test"], "tavola.pdf", { type: "application/pdf" }) as unknown as File, "planimetria");
    api.download.mockResolvedValue({ data: null, error: { message: "offline" } });
    const fresh = crypto.randomUUID(); await expect(preparaAllegatiCloud(company, id, fresh, { ...bozzaVuota(), allegati: [meta] })).rejects.toThrow(/Recupero/);
    expect(await leggiAllegatoLocale(fresh, meta.id)).toBeNull();
  });
  it("l’impronta normalizza l’ordine delle proprietà e i default prima del confronto",async()=>{
    const bozza=bozzaVuota();
    const inversa=Object.fromEntries(Object.entries(bozza).reverse()) as BozzaComputo;
    expect(await improntaComputo(inversa)).toBe(await improntaComputo(bozza));
  });
  it("l'impronta rileva una modifica IVA", async () => {
    expect(await improntaComputo(bozzaVuota())).not.toBe(await improntaComputo({ ...bozzaVuota(), ivaAliquota: "10" }));
  });
});

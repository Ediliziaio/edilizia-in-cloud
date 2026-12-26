import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto } from "../helpers/edgeFinto";
type Handler = (r: Request) => Promise<Response>;
const m = vi.hoisted(() => ({ db: null as unknown as DbMinimo, handler: null as Handler | null, azienda: true, fatturazione: true, fetch: vi.fn(), overlay: null as boolean | null, rpc: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => ({
  from: (t: string) => m.db.from(t), rpc: (...args:unknown[])=>m.rpc(...args), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
}) }));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({ serveConMetricheRapida: (_n: string, h: Handler) => { m.handler = h; } }));
vi.mock("../../../supabase/functions/_shared/companyAuth.ts", () => ({ verifyCompanyAccess: async () => { if (!m.azienda) throw new Error("Azienda estranea"); } }));
vi.mock("../../../supabase/functions/_shared/permessoDocumentoFiscale.ts", () => ({ puoGestireDocumento: async () => m.fatturazione }));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({ leggiImpostazionePiattaforma: async () => "" }));
const id = "00000000-0000-0000-0000-000000000001";
beforeEach(async () => {
  m.overlay=null;m.rpc.mockImplementation(async()=>({data:m.overlay,error:null}));
  m.db = new DbMinimo(); m.azienda = true; m.fatturazione = true; m.fetch.mockReset();
  m.db.tabelle.documenti_fiscali = [{ id, company_id: "c1", tipo: "fattura", stato: "in_invio" }];
  const d = denoFinto({ SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "service-finto", SUPABASE_ANON_KEY: "anon" });
  vi.stubGlobal("Deno", d.finto); vi.stubGlobal("fetch", m.fetch);
  if (!m.handler) {
    const percorso = "../../../supabase/functions/sdi-stato-tick/index.ts";
    await import(/* @vite-ignore */ percorso);
  }
});
afterEach(() => vi.unstubAllGlobals());
const chiama = (token = "utente") => m.handler!(new Request("https://example.test/sdi-stato-tick", {
  method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ documento_id: id }),
}));
it("un membro senza Fatturazione non può avviare il recupero", async () => {
  m.fatturazione = false; expect((await chiama()).status).toBe(403);
  expect(m.db.scritture).toHaveLength(0); expect(m.fetch).not.toHaveBeenCalled();
});
it("l'azienda estranea è negata prima di qualsiasi modifica", async () => {
  m.azienda = false; expect((await chiama()).status).toBe(403);
  expect(m.db.scritture).toHaveLength(0);
});
it("l'utente autorizzato può verificare un solo documento senza generare un invio", async () => {
  expect((await chiama()).status).toBe(200);
  expect(m.db.scritture).toHaveLength(0); expect(m.fetch).not.toHaveBeenCalled();
});
it("la lettura ordinaria degli esiti mantiene l'accesso precedente, senza abilitare il recupero", async () => {
  m.fatturazione = false; m.db.tabelle.documenti_fiscali[0].stato = "inviata_sdi";
  expect((await chiama()).status).toBe(200);
  expect(m.db.scritture).toHaveLength(0);
});

it("una concessione6 verificata abilita il recupero senza prestare il flag generale",async()=>{
 m.fatturazione=false;m.overlay=true;expect((await chiama()).status).toBe(200);
 expect(m.rpc).toHaveBeenCalledWith("authorization_billing_document_check",{_company:"c1",_document:id,_action:"can_view_billing.6"});
});
it("un diniego6 verificato blocca il recupero anche con Fatturazione legacy",async()=>{
 m.overlay=false;expect((await chiama()).status).toBe(403);expect(m.db.scritture).toHaveLength(0);
});
it("un documento non più visibile blocca anche l'aggiornamento ordinario",async()=>{
 m.overlay=false;m.db.tabelle.documenti_fiscali[0].stato="inviata_sdi";expect((await chiama()).status).toBe(403);expect(m.db.scritture).toHaveLength(0);
});
it("un guasto alla verifica non avvia il recupero",async()=>{
 m.rpc.mockResolvedValue({data:null,error:{message:"Unavailable"}});expect((await chiama()).status).toBe(403);expect(m.db.scritture).toHaveLength(0);
});

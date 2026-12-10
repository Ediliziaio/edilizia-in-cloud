import { describe, expect, it, vi } from "vitest";
import { associaImpiantoInstallato, cercaImpiantiInstallati, verbaliImpiantoInstallato, type ImpiantoInstallatoReale, type VerbaleInstallatoReale } from "@/lib/planimetrie/installatoReale";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
function client(data: unknown[] = [], error: unknown = null) {
  const q = { select: vi.fn(), eq: vi.fn(), or: vi.fn(), order: vi.fn(), limit: vi.fn() };
  q.select.mockReturnValue(q); q.eq.mockReturnValue(q); q.or.mockReturnValue(q); q.order.mockReturnValue(q);q.limit.mockResolvedValue({data,error});
  const c={from:vi.fn(()=>q)};return {q,c:c as unknown as Parameters<typeof cercaImpiantiInstallati>[3],from:c.from};
}
const impianto:ImpiantoInstallatoReale={id:"i",company_id:"a",codice:"IMP-1",tipo_impianto:"caldaia",marca:"Marca",modello:null,matricola:"S1",garanzia_scadenza:"2030-01-01",attivo:true};
describe("collegamenti reali dell'installato",()=>{
  it("filtra azienda e assegnazione, e scarta risultati estranei anche se il server li restituisse",async()=>{
    const c=client([impianto,{...impianto,id:"esterno",company_id:"b"}]);
    expect(await cercaImpiantiInstallati({aziendaId:"a",soloAssegnatiA:"tecnico"},"",undefined,c.c)).toEqual([impianto]);
    expect(c.q.eq).toHaveBeenCalledWith("company_id","a");expect(c.q.eq).toHaveBeenCalledWith("piani.tecnico_preferito","tecnico");expect(c.q.eq).toHaveBeenCalledWith("piani.company_id","a");
  });
  it("non legge senza azienda e riscontra separatamente un impianto collegato anche se archiviato",async()=>{
    const c=client([{...impianto,attivo:false}]);expect(await cercaImpiantiInstallati({aziendaId:""},"",undefined,c.c)).toEqual([]);expect(c.from).not.toHaveBeenCalled();
    const r=await cercaImpiantiInstallati({aziendaId:"a"},"","i",c.c);expect(r[0].attivo).toBe(false);expect(c.q.eq).not.toHaveBeenCalledWith("attivo",true);expect(c.q.eq).toHaveBeenCalledWith("id","i");
  });
  it("gli errori non diventano elenchi vuoti o una conferma di esistenza",async()=>{
    const c=client([],new Error("Accesso negato"));await expect(cercaImpiantiInstallati({aziendaId:"a"},"",undefined,c.c)).rejects.toThrow("Accesso negato");
  });
  it("la ricerca non può inserire sintassi PostgREST nel filtro",async()=>{
    const c=client();await cercaImpiantiInstallati({aziendaId:"a"},"x),company_id.eq.b",undefined,c.c);
    const filtro=c.q.or.mock.calls[0][0] as string;expect(filtro).not.toContain(")");expect(filtro).not.toContain("company_id.eq.b");
  });
  it("i rapportini provengono dall'impianto e dall'azienda corrente, limitati al tecnico se necessario",async()=>{
    const v:VerbaleInstallatoReale={id:"v",company_id:"a",impianto_id:"i",ticket_id:"t",numero:1,data_intervento:"2026-11-29",stato_chiusura:null,firmato_tecnico_at:null};
    const c=client([v,{...v,id:"altro",impianto_id:"j"}]);
    expect(await verbaliImpiantoInstallato({aziendaId:"a",soloAssegnatiA:"tecnico"},"i",c.c)).toEqual([v]);
    expect(c.q.eq).toHaveBeenCalledWith("impianto_id","i");expect(c.q.eq).toHaveBeenCalledWith("company_id","a");expect(c.q.eq).toHaveBeenCalledWith("tecnico_id","tecnico");
  });
  it("associa dati reali e invalida il riferimento al vecchio verbale quando cambia impianto",()=>{
    const base={elementoId:"e",versioneModello:"v3",matricola:"vecchia",garanzia:"",verbale:"Vecchio",asBuilt:"tavola",verbaleId:"vecchio-v"};
    const r=associaImpiantoInstallato(base,impianto,"a");expect(r).toMatchObject({elementoId:"e",versioneModello:"v3",matricola:"S1",impiantoId:"i",garanzia:"2030-01-01",asBuilt:"tavola"});expect(r.verbaleId).toBeUndefined();
    expect(()=>associaImpiantoInstallato(base,impianto,"b")).toThrow("azienda corrente");
  });
});

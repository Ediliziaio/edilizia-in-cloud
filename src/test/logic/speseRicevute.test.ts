import { beforeEach, describe, expect, it, vi } from "vitest";
import { ambitoSpesa, centesimiSpesa, nuovaSpesa, preparaSpesa, type SpesaRapida, type VoceArchivio } from "@/lib/costi/speseRicevute";
import { salvaSpesaRapida } from "@/lib/costi/salvaSpesaRapida";

const mock = vi.hoisted(()=>({ rpc:vi.fn(), from:vi.fn(), allega:vi.fn(), insert:vi.fn(), upload:vi.fn(), limite:vi.fn(), esistente:vi.fn() }));
vi.mock("@/integrations/supabase/client",()=>({supabase:{ rpc:mock.rpc, from:mock.from, storage:{from:()=>({upload:mock.upload})} }}));
vi.mock("@/components/fatturazione/AllegatiFattura",()=>({caricaAllegati:mock.allega}));
const oggi="2027-01-02";
const foto=new File(["demo"],"test.jpg",{type:"image/jpeg"});
const base:SpesaRapida={...nuovaSpesa(oggi),nome:"Bar",totale:"12,50",tipo:"pasto",pagamento:"carta",destinazione:"generale",ordine:"vecchio",mezzo:"altro"};
const prepara=(dati:Partial<SpesaRapida>={})=>preparaSpesa({...base,...dati},oggi,"azienda","utente","id");
beforeEach(()=>{
  vi.resetAllMocks();
  mock.rpc.mockResolvedValue({data:"azienda"});
  mock.insert.mockResolvedValue({error:null});
  mock.upload.mockResolvedValue({error:null});
  mock.limite.mockResolvedValue({data:[]});
  mock.from.mockImplementation(()=>({limit:mock.limite, is:vi.fn().mockReturnThis(),neq:vi.fn().mockReturnThis(),insert:mock.insert,select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:mock.esistente}));
});
describe("Costi, spese e ricevute",()=>{
  it("non conserva commesse o mezzi quando si torna alle spese generali",()=>{
    expect(prepara().riga).toMatchObject({order_id:null,mezzo_id:null,allocations:null,amount:12.5,is_paid:true,payment_method:"carta",senza_fattura:true,paid_date:oggi});
  });
  it("registra una sola uscita sulla commessa con foto intera",async()=>{
    await salvaSpesaRapida(prepara({destinazione:"commessa",ordine:"A",pagamento:"contanti"}),foto);
    expect(mock.from).toHaveBeenCalledWith("company_costs");
    expect(mock.insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({order_id:"A",mezzo_id:null,payment_method:"contanti"}));
    expect(mock.allega).toHaveBeenCalledWith({companyId:"azienda",madre:{costoId:"id"},tipo:"foto",files:[foto]});
  });
  it("il mezzo non eredita la commessa",()=>{
    expect(prepara({destinazione:"mezzo",mezzo:"furgone"}).riga).toMatchObject({mezzo_id:"furgone",order_id:null});
  });
  it.each([{destinazione:""},{tipo:""},{pagamento:""},{totale:"-4"},{data:"2026-02-31"},{data:"2027-01-03"},{destinazione:"commessa",ordine:""},{destinazione:"mezzo",mezzo:""},{destinazione:"mezzo",pagamento:"personale"}] as Partial<SpesaRapida>[])("blocca la scelta incompleta o incompatibile %o",d=>expect(()=>prepara(d)).toThrow());
  it("un anticipo resta da approvare, senza inserire alcun costo diretto",async()=>{
    await salvaSpesaRapida(prepara({pagamento:"personale",destinazione:"commessa",ordine:"A"}),foto);
    expect(mock.from).toHaveBeenLastCalledWith("campo_spese");
    expect(mock.insert).toHaveBeenCalledTimes(1);
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({order_id:"A",user_id:"utente",importo:12.5,pagata_con:"soldi_miei",foto_path:"azienda/utente/id.jpg"}));
    expect(mock.allega).not.toHaveBeenCalled();
  });
  it("blocca il cambio azienda prima di scrivere o caricare foto",async()=>{
    mock.rpc.mockResolvedValue({data:"altra"});
    await expect(salvaSpesaRapida(prepara(),foto)).rejects.toThrow(/azienda/);
    expect(mock.insert).not.toHaveBeenCalled();
    expect(mock.allega).not.toHaveBeenCalled();
  });
  it("l'errore del file non fa ripetere l'uscita",async()=>{
    mock.allega.mockRejectedValue(new Error("offline"));
    await expect(salvaSpesaRapida(prepara(),foto)).resolves.toEqual({allegatoMancante:true});
    expect(mock.insert).toHaveBeenCalledTimes(1);
  });
  it("se il caricamento personale fallisce non crea una richiesta priva di foto",async()=>{
    mock.upload.mockResolvedValue({error:{message:"offline"}});
    await expect(salvaSpesaRapida(prepara({pagamento:"personale"}),foto)).rejects.toThrow();
    expect(mock.insert).not.toHaveBeenCalled();
  });
  it("accetta un retry soltanto se esiste lo stesso id nell'azienda",async()=>{
    mock.insert.mockResolvedValue({error:{code:"23505"}});
    mock.esistente.mockResolvedValueOnce({data:null}).mockResolvedValueOnce({data:{id:"id"}});
    await expect(salvaSpesaRapida(prepara(),null)).rejects.toThrow();
    await expect(salvaSpesaRapida(prepara(),null)).resolves.toEqual({allegatoMancante:false});
  });
  it("non duplica il costo ripartito nelle somme e mostra il totale lordo",()=>{
    const r={amount:100,vat_rate:22,allocations:[{order_id:"a",pct:50},{order_id:"b",pct:50}]} as VoceArchivio;
    expect(ambitoSpesa(r)).toBe("commessa");
    expect(centesimiSpesa(r)).toBe(12200);
  });
});

it("avverte prima di caricare la foto o registrare un acquisto simile",async()=>{
  mock.limite.mockResolvedValueOnce({data:[{id:"prima"}]});
  await expect(salvaSpesaRapida(prepara(),foto)).rejects.toThrow(/stessi dati/);
  expect(mock.insert).not.toHaveBeenCalled();
  expect(mock.allega).not.toHaveBeenCalled();
  await salvaSpesaRapida(prepara(),foto,true);
  expect(mock.insert).toHaveBeenCalledTimes(1);
});

import {describe,expect,it,vi} from "vitest";
import {inviaMaterialiFineGiornata,scopeMateriali,validaFineGiornata} from "@/lib/campo/fineGiornataServer";
import {SyncPermanentError}from"@/lib/campo/sync-queue";
const row={order_id:"o",codice:"C",squadra_id:null as string | null,squadra_nome:null as string | null,rapportino_inviato:false,materiali:{stato:"non_risposto",revision:0,updated_at:null as string | null}};
const dto={company_id:"A",user_id:"u",giorno:"2026-12-04",can_write:true,cantieri:[row]};
const payload={company_id:"A",user_id:"u",order_id:"o",giorno:"2026-12-04",squadra_id:null as string | null,stato:"nessuna_necessita_dichiarata",expected_revision:0};
describe("Contratto server fine giornata",()=>{
 it("valida identità completa e revisioni",()=>{expect(validaFineGiornata(dto,"A","u",dto.giorno)).toBe(dto);for(const field of["company_id","user_id","giorno"]){expect(()=>validaFineGiornata({...dto,[field]:"ALTRO"},"A","u",dto.giorno)).toThrow();}expect(()=>validaFineGiornata({...dto,cantieri:[{...row,materiali:{...row.materiali,revision:-1}}]},"A","u",dto.giorno)).toThrow();});
 it("due squadre della stessa commessa hanno ambiti distinti senza inventare team",()=>{expect(scopeMateriali("o")).toBe("o");expect(scopeMateriali("o","t1")).not.toBe(scopeMateriali("o","t2"));expect(()=>validaFineGiornata({...dto,cantieri:[row,row]},"A","u",dto.giorno)).toThrow();});
 it("passa richiesta stabile/CAS e riconosce solo risposta esatta",async()=>{const rpc=vi.fn().mockResolvedValue({data:{request_id:"r",company_id:"A",order_id:"o",giorno:payload.giorno,squadra_id:null,stato:payload.stato,revision:1},error:null});await inviaMaterialiFineGiornata({rpc},payload,"r");expect(rpc).toHaveBeenCalledWith("campo_fine_giornata_materiali_salva",expect.objectContaining({p_request_id:"r",p_expected_revision:0,p_company:"A"}));rpc.mockResolvedValue({data:{},error:null});await expect(inviaMaterialiFineGiornata({rpc},payload,"r")).rejects.toThrow("non ha confermato");});
 it.each(["40001","42501","22023"])("errore %s non viene ritentato come nuova intenzione",async code=>{const rpc=vi.fn().mockResolvedValue({data:null,error:{code,message:"Da rivedere"}});await expect(inviaMaterialiFineGiornata({rpc},payload,"r")).rejects.toBeInstanceOf(SyncPermanentError);expect(rpc).toHaveBeenCalledTimes(1);});
});

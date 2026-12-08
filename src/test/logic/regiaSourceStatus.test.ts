import { describe, expect, it } from "vitest";
import { aggregaFonti, conteggioVerificato, fonteRegia } from "@/lib/regia/sourceStatus";
const ok = {isPending:false,isFetching:false,isError:false,dataUpdatedAt:100,error:null as Error | null};
describe("Regia: assenza di dati non è zero",()=>{
 it("un errore non riutilizza il timestamp del successo precedente",()=>expect(fonteRegia(true,false,{...ok,isError:true,error:new Error("offline")})).toEqual({status:"error",updatedAt:null}));
 it("un diniego attuale prevale sulla vecchia cache",()=>expect(fonteRegia(false,false,ok)).toEqual({status:"denied",updatedAt:null}));
 it("durante verifica dell'identità non espone una vecchia lettura riuscita",()=>expect(fonteRegia(true,true,ok).status).toBe("loading"));
 it("una rilettura in corso sospende il vecchio risultato",()=>expect(fonteRegia(true,false,{...ok,isFetching:true}).status).toBe("loading"));
 it("distingue autorizzazione server e errore rete",()=>expect(fonteRegia(true,false,{...ok,isError:true,error:{code:"42501"}}).status).toBe("denied"));
 it("il limite di anteprima non certifica un totale",()=>expect(fonteRegia(true,false,ok,true).status).toBe("partial"));
 it("lo zero è valido solo come conteggio effettivamente restituito",()=>{expect(conteggioVerificato(0)).toBe(0);for(const n of [null,-1,NaN,1.5])expect(()=>conteggioVerificato(n)).toThrow();});
 it("una fonte valida sopravvive a errore/diniego delle altre",()=>expect(aggregaFonti([{status:"ready",updatedAt:10},{status:"denied",updatedAt:null},{status:"error",updatedAt:null}])).toEqual({status:"partial",updatedAt:10}));
 it("tutte negate non diventano agenda vuota verificata",()=>expect(aggregaFonti([{status:"denied",updatedAt:null}]).status).toBe("denied"));
});

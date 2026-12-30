import {expect, it, vi} from "vitest";
import {elencoRendicontiAzienda} from "@/lib/rendiconti/rendicontiAzienda";

const prova=vi.hoisted(()=>({errore:false}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  from(tabella:string){
    const q={
      select:()=>q, eq:()=>q, not:()=>q, order:()=>q,
      in:()=>Promise.resolve({data:[{id:"ordine",description:"Prova"}]}),
      range:(inizio:number,fine:number)=>{
        if(tabella==="v_rendiconti_giornalieri") return Promise.resolve({data:[{id:"1000",order_id:"ordine",stato:"confermato"}]});
        if(prova.errore && inizio>0) return Promise.resolve({error:new Error("lettura interrotta")});
        const data=Array.from({length:1001},(_,i)=>({id:String(i),corretto_da:null as string|null,corretto_il:"2026-12-30"}));
        return Promise.resolve({data:data.slice(inizio,fine+1)});
      },
    };
    return q;
  }
}}));

it("la 1001ª correzione resta da controllare",async()=>{
  prova.errore=false;
  const r=await elencoRendicontiAzienda("az",null,null);
  expect(r[0].da_ricontrollare?.il).toBe("2026-12-30");
});

it("una seconda pagina non letta impedisce la conferma su dati parziali",async()=>{
  prova.errore=true;
  await expect(elencoRendicontiAzienda("az",null,null)).rejects.toThrow("Verifica delle correzioni");
});

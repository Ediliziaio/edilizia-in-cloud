import {it,expect} from "vitest";
import {selezionaRicordi,ricordiDaConfrontare,preferenzaRipetuta} from "../../../supabase/functions/_shared/memorySelection";
it("privilegia pertinenza e non ripete lo stesso testo",()=>{
 const rows=Array.from({length:10},(_,i)=>({id:String(i),content:"Testo "+i}));
 const result=selezionaRicordi([...rows,{id:"a",content:"Preventivi separati"},{id:"b",content:" preventivi   separati "}],"Prepara preventivi");
 expect(result).toHaveLength(5);
 expect(result[0].id).toBe("a");
 expect(result.some(r=>r.id==="b")).toBe(false);
});
it("separa aziende, utenti e memorie inattive",()=>{
 const r={id:"a",company_id:"a",user_id:"u",persona_key:"cfo",enabled:true,content:"Ricarico 25%"};
 expect([...ricordiDaConfrontare([r,{...r,id:"b",content:"Ricarico 35%"},{...r,id:"c",company_id:"b"},{...r,id:"d",user_id:null},{...r,id:"e",enabled:false}])]).toEqual(["a","b"]);
});
it("propone solo richieste ripetute dall’utente",()=>{
 const m={role:"user",content:"Preferisco testi brevi"};
 expect(preferenzaRipetuta([m,{...m,role:"assistant"}])).toBeNull();
 expect(preferenzaRipetuta([m,m])).toBe(m.content);
});
it("avvisa se due preferenze editoriali sono opposte",()=>{
 const r={id:"a",company_id:"a",user_id:null as string | null,persona_key:"marketing",enabled:true,content:"Usa emoji"};
 expect([...ricordiDaConfrontare([r,{...r,id:"b",content:"Senza emoji"}])]).toEqual(["a","b"]);
});

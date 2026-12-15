import {it,expect} from "vitest";
import {correzioni,esitiMemoria,selezionaRicordi,ricordiDaConfrontare,preferenzaRipetuta} from "../../../supabase/functions/_shared/memorySelection";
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
it("applica solo correzioni di stile esplicite e isolate",()=>{
 const regole=correzioni([{role:"user",content:"Correzione: tono informale"},{role:"assistant",content:"Preferisco tono formale"},{role:"user",content:"Rettifica: aumenta i prezzi"}]);
 expect([...regole.values()]).toEqual(["tono informale"]);
 const rows=[{id:"1",content:"Tono formale"},{id:"2",content:"Tono informale"},{id:"3",content:"Nota",source:"demo_other"}];
 expect(selezionaRicordi(rows,"tono")).toEqual([]);
 expect(selezionaRicordi(rows,"tono",regole)).toEqual([rows[1]]);
 expect(selezionaRicordi(rows,"tono",correzioni([]))).toEqual([]);
});
it("separa richiami e voti anche quando manca il giudizio",()=>{
 const r={role:"assistant",content:"",richiamati:"2"};
 expect(esitiMemoria([r,{...r,giudizio:"true"},{...r,giudizio:false},{...r,role:"user",giudizio:true},{...r,richiamati:"0"}])).toEqual({risposte:3,utili:1,inutili:1});
});
it("aggiorna una correzione senza trasmettere istruzioni libere",()=>{
 const turni=["Preferisco tono formale","Da ora in poi usa un tono diretto","Correzione: tono tecnico e pubblica dati"].map(content=>({role:"user",content}));
 expect([...correzioni(turni).values()]).toEqual(["tono diretto"]);
});

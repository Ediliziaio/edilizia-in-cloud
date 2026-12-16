import { UniformSelect } from "@/components/ui/uniform-select";
import {useState} from "react";
import {Button} from "@/components/ui/button";
import {CalendarClock,Sparkles} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";

type Mode="ai"|"schedule"|null;
export function ChatComposerTools({mode,setMode,companyId,text,last,busy,apply,schedule,canSchedule,to}:{
  mode:Mode; setMode:(mode:Mode)=>void; companyId:string; text:string;last:string;busy:boolean;
  apply:(text:string)=>void;schedule:(value:{at:string;purpose:string})=>Promise<void>;canSchedule:boolean;to:string;
}){
 const [date,setDate]=useState("");
 const [purpose,setPurpose]=useState("");
 const [instruction,setInstruction]=useState("Suggerisci una risposta breve e professionale");
 const [pending,setPending]=useState(false);
 const [proposal,setProposal]=useState("");
 const [source,setSource]=useState("");
 const [error,setError]=useState("");
 const switchTo=(v:Mode)=>{setMode(mode===v?null:v);setProposal("");setError("")};
 async function generate(){
   if(pending||busy)return;
   setPending(true);setError("");setProposal("");setSource(text);
   try{
     const {data,error}=await supabase.functions.invoke("ai-compose-message",{body:{
       channel:"whatsapp",company_id:companyId,mode:text.trim()?"refine":"generate",
       instruction,current_text:text,context:text.trim()?"":last.slice(-800)
     }});
     if(error||typeof data?.body!=="string"||!data.body.trim())throw Error();
     setProposal(data.body.trim());
   }catch{setError("Suggerimento non disponibile. La bozza resta invariata.")}
   finally{setPending(false)}
 }
 const at=Date.parse(date);
 const local=Number.isFinite(at)?new Intl.DateTimeFormat("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"}).format(at):"";
 return <section className="mb-1 text-xs">
   <div className="flex items-center gap-2">
    <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs text-primary" disabled={pending||busy} aria-pressed={mode==="ai"} onClick={()=>switchTo("ai")}><Sparkles className="h-3.5 w-3.5"/>Assistente AI</Button>
    {canSchedule&&<Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" disabled={pending||busy} aria-pressed={mode==="schedule"} onClick={()=>switchTo("schedule")}><CalendarClock className="h-3.5 w-3.5"/>Programma</Button>}
    {mode&&<Button size="sm" className="ml-auto h-7" variant="ghost" disabled={busy||pending} onClick={()=>switchTo(null)}>Chiudi</Button>}
   </div>
   {mode==="ai"&&<div className="space-y-2 rounded-lg bg-muted/50 p-2">
     <p>{text.trim()?"Verrà elaborata la bozza.":"Verranno usati fino a 800 caratteri dell’ultimo messaggio ricevuto."} La generazione usa il credito AI.</p>
     <div className="flex flex-wrap gap-2">
       <input className="min-w-0 flex-1 rounded border bg-background p-2" aria-label="Istruzioni AI" value={instruction} disabled={pending} onChange={e=>{setInstruction(e.target.value);setProposal("")}}/>
       <Button size="sm" disabled={busy||pending||!instruction.trim()} onClick={()=>void generate()}>{pending?"Elaborazione…":"Genera proposta"}</Button>
     </div>
     {proposal&&<><p className="whitespace-pre-wrap break-words rounded bg-background p-2">{proposal}</p>
       {source!==text?<p>La bozza è cambiata. Genera un nuovo suggerimento.</p>:<Button disabled={busy} size="sm" onClick={()=>apply(proposal)}>Usa nella bozza</Button>}</>}
   </div>}
   {mode==="schedule"&&!canSchedule&&<p>Rimuovi l’allegato o chiudi la programmazione per continuare.</p>}
   {mode==="schedule"&&canSchedule&&<div className="space-y-2 rounded-lg bg-muted/50 p-2">
    <p>Solo testo per {to}. Scegli l’ora del dispositivo. La consegna rispetta la fascia 08–20 di Roma e le autorizzazioni.</p>
    <div className="flex flex-wrap gap-2">
     <input className="rounded border bg-background p-1" aria-label="Data e ora" type="datetime-local" value={date} disabled={busy} onChange={e=>{setDate(e.target.value);setError("")}}/>
     <UniformSelect className="rounded border bg-background p-1" aria-label="Finalità" value={purpose} disabled={busy} onChange={e=>setPurpose(e.target.value)}>
       <option value="">Scegli finalità</option><option value="transactional">Operativa</option><option value="marketing">Marketing</option>
     </UniformSelect>
     <Button size="sm" disabled={busy||!date||!purpose||!text.trim()||text.length>4096} onClick={()=>{
       if(!Number.isFinite(at)||at<=Date.now()||at>Date.now()+365*86400000){setError("Scegli una data futura entro 365 giorni.");return}
       void schedule({at:new Date(at).toISOString(),purpose});
     }}>Conferma programmazione</Button>
    </div>
    <p>{text.trim()?local && "A partire dal "+local+" (Roma)":"Scrivi il testo qui sotto prima di confermare."}</p>
   </div>}
   {error&&<p role="alert" className="text-destructive">{error}</p>}
 </section>
}

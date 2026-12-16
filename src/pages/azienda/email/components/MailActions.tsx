import { UniformSelect } from "@/components/ui/uniform-select";
import {lazy,Suspense,useState} from "react";
import {tones,useMailMarks,type Mark} from "../hooks/useMailMarks";
const AdminTask=lazy(()=>import("@/components/admin/tasks/NewTaskDialog").then(m=>({default:m.NewTaskDialog})));
const Task=lazy(()=>import("@/components/tasks/TaskDialog").then(m=>({default:m.TaskDialog})));
export function MailActions({id,last,title,admin}:{id:string;last:string;title:string;admin:boolean}){
 const {marks,change,now}=useMailMarks();
 const mark=marks[id]??{};
 const [task,setTask]=useState(false);
 const [label,setLabel]=useState(mark.label??"");
 const [tone,setTone]=useState(mark.tone??"Blu");
 const [date,setDate]=useState("");
 const until=Date.parse(date);
 const save=(value:Mark)=>change(id,{...value,label:label.trim(),tone});
 return <details className="border-b bg-slate-50 px-4 py-2 text-xs">
   <summary className="cursor-pointer font-medium text-slate-700">Organizza · {mark.label||"Etichetta"} · {mark.until?new Date(mark.until).toLocaleString("it-IT"):"Promemoria"} · Assegna</summary>
   <div className="mt-2 flex flex-wrap items-center gap-2 [&_button]:rounded-md [&_button]:border [&_button]:bg-white [&_button]:px-2 [&_button]:py-1 [&_button]:text-blue-700">
    <input className="w-36 rounded border p-1" aria-label="Etichetta" placeholder="Etichetta" maxLength={32} value={label} onChange={e=>setLabel(e.target.value)}/>
    <UniformSelect aria-label="Colore" className={tones[tone]} value={tone} onChange={e=>setTone(e.target.value as keyof typeof tones)}>{Object.keys(tones).map(k=><option key={k}>{k}</option>)}</UniformSelect>
    <button onClick={()=>save(mark)}>Salva etichetta</button>
    <input aria-label="Promemoria" type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/>
    <button disabled={!(until>now)} onClick={()=>until>Date.now()&&save({until})}>Posticipa</button>
    <button disabled={!!date&&!(until>now)} onClick={()=>save({until:until>Date.now()?until:Date.now()+48*3600000,follow:true,last})}>Ricordami se nessuno risponde {date?"":"tra 48 ore"}</button>
    {mark.until&&<button onClick={()=>save({})}>Rimuovi promemoria</button>}
    <button onClick={()=>setTask(true)}>Assegna attività</button>
   </div>
   <p className="mt-2 text-slate-500">Etichette e promemoria su questo dispositivo. Un nuovo messaggio nella conversazione interrompe il sollecito. Nessun invio automatico.</p>
   {task&&<Suspense fallback="Caricamento…">{admin?<AdminTask open onOpenChange={setTask} prefill={{title}}/>:<Task open defaultTitle={title} onOpenChange={setTask} onSaved={()=>setTask(false)}/>}</Suspense>}
 </details>;
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import type { Extra } from "./TaskDocuments";

const catalog = [
  ["suppliers","Fornitore","impostazioni/fornitori","canViewSettingsSuppliers","fornitore"],
  ["fatture_ricevute","Fattura ricevuta","documenti/fatture-ricevute","canViewBilling","fattura"],
  ["invoice_payments","Pagamento fattura","fatturazione","canManagePayments","pagamento"],
  ["scadenze","Scadenza","scadenzario","canViewScadenzario","scadenza"],
  ["appointments","Appuntamento","marketing/calendario","canViewMarketingAppointments","appuntamento"],
  ["surveys","Sopralluogo","sopralluoghi","canViewSopralluoghi",""],
  ["signature_requests","Verbale di consegna","ordini","canViewOrders","verbale"],
  ["ai_fish_calls","Chiamata centralino AI","centralino","canViewMarketingAiAgent","chiamata"],
  ["whatsapp_messages","Messaggio WhatsApp","whatsapp","canViewCompanyWhatsappInbox","messaggio"],
  ["quotes","Preventivo","marketing/preventivi","canViewPreventivi",""],
  ["tickets","Ticket","assistenza","canViewTickets",""],
  ["purchase_orders","Ordine di acquisto","ordini-acquisto","canViewOrders",""],
  ["ddt_ricezione","DDT","ddt","canViewOrders",""],
  ["invoices","Fattura","fatturazione","canManagePayments",""],
  ["campo_rapportini","Rapportino","ordini","canViewOrders","rapportino"],
] as const;
type Entry = typeof catalog[number];
const ref = z.object({kind:z.string(),id:z.string().uuid()});
export type TaskRef = z.infer<typeof ref>;
const records=z.array(z.object({id:z.string().uuid(),label:z.string(),parent:z.string().uuid().nullable()}));

function useCatalog() {
  const p=usePermissions();
  const { effectiveCompany }=useAuth();
  return catalog.filter(([kind,,,permission])=> effectiveCompany?.id!==PLATFORM_ADMIN_COMPANY_ID &&
    !p.isLoading && (p.isAdmin || (p[permission] && (kind!=="whatsapp_messages" || p.canViewMarketingWhatsapp))));
}
function useLookup(company:string,kind:string,id?:string,search="") {
  const {user,effectiveCompany,role}=useAuth();
  return useQuery({
    queryKey:["task-docs",company,user?.id,role,"secondary",kind,id,search],
    enabled:!!kind && !!user && effectiveCompany?.id===company, retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("attivita_collegamenti",
        {p_company:company,p_kind:kind,p_id:id||null,p_search:search});
      if(error) throw error;
      return records.parse(data);
    }
  });
}
function RecordLink({entry,company,id}:{entry:Entry;company:string;id:string}) {
  const [kind,label,path,,param]=entry;
  const lookup=useLookup(company,kind,id);
  const doc=lookup.data?.[0];
  if (!doc) return <span>{lookup.isLoading?"Caricamento…":"Collegamento non disponibile"}</span>;
  const target=param ? (doc.parent?"/"+doc.parent:"")+"?"+(kind==="suppliers"?"tab=operativo&":"")+param+"="+id : "/"+id;
  const day=kind==="appointments" && /^\d{4}-\d{2}-\d{2}/.test(doc.label)?"&giorno="+doc.label.slice(0,10):"";
  return <Link className="min-w-0 break-words text-primary hover:underline" to={"/azienda/"+path+target+day}>{label} · {doc.label}</Link>;
}
export function TaskLinks({company,taskId,patch,change}:{company:string;taskId?:string;patch:Extra;change:(x:Extra)=>void}) {
  const {user,effectiveCompany}=useAuth();
  const allowed=useCatalog();
  const [kind,choose]=useState("");
  const [search,find]=useState("");
  const active=allowed.some(r=>r[0]===kind)?kind:"";
  const lookup=useLookup(company,active,undefined,search);
  const current=useQuery({
    queryKey:["tasks","secondary",company,user?.id,taskId],
    enabled:!!taskId && !!allowed.length && !!user && effectiveCompany?.id===company,
    retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("tasks").select("linked_documents,source_kind,source_id")
        .eq("company_id",company).eq("id",taskId!).single();
      if(error) throw error;
      return z.object({linked_documents:z.array(ref),source_kind:z.string().nullable(),source_id:z.string().nullable()}).parse(data);
    }
  });
  if(!allowed.length) return null;
  if(taskId && !current.data) return <small>{current.isError?"Collegamenti aggiuntivi non disponibili":"Caricamento…"}</small>;
  const links=patch.linked_documents??current.data?.linked_documents??[];
  const primary={...current.data,...patch};
  const options=lookup.data?.filter(d=>!(primary.source_kind===active && primary.source_id===d.id)
    && !links.some(l=>l.kind===active && l.id===d.id));
  const css="min-w-0 rounded-lg border bg-background p-2 text-sm";
  return <div className="space-y-2 sm:col-span-2">
    <h4 className="text-sm font-medium">Altri collegamenti · {links.length}/20</h4>
    {links.map((link,i)=>{
      const entry=allowed.find(r=>r[0]===link.kind);
      return <div key={link.kind+link.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
        {entry?<RecordLink entry={entry} company={company} id={link.id}/>:<span>Collegamento riservato</span>}
        <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={()=>change({...patch,linked_documents:links.filter((_,j)=>j!==i)})}>Rimuovi</button>
      </div>;
    })}
    {links.length<20 && <div className="grid gap-2 sm:grid-cols-2">
      <select aria-label="Tipo di collegamento" className={css} value={active} onChange={e=>{choose(e.target.value);find("");}}>
        <option value="">+ Collega un altro elemento</option>
        {allowed.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      {active && <><input aria-label="Cerca elemento" className={css} value={search} placeholder="Cerca per nome, numero o data" onChange={e=>find(e.target.value)}/>
      <select className={css+" sm:col-span-2"} aria-label="Aggiungi collegamento" value="" onChange={e=>{
        const item=options?.find(d=>d.id===e.target.value);
        if(item){change({...patch,linked_documents:[...links,{kind:active,id:item.id}]});find("");}
      }}>
        <option value="">{lookup.isError?"Ricerca non disponibile":lookup.isLoading?"Caricamento…":options?.length?"Scegli un elemento":"Nessun altro risultato"}</option>
        {options?.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
      </select></>}
    </div>}
  </div>;
}

export function useSecondaryTasks(company:string,path:string,params:URLSearchParams) {
  const {user,effectiveCompany}=useAuth();
  const match=useCatalog().find(([, ,route,,param])=>{
    const base="/azienda/"+route;
    return param ? (path===base || path.startsWith(base+"/")) && params.has(param)
      : path.startsWith(base+"/") && !path.slice(base.length+1).includes("/");
  });
  const id=match?.[4]?params.get(match[4]):path.split("/").pop();
  const kind=match?.[0];
  const valid=!!kind && z.string().uuid().safeParse(id).success && !!user && effectiveCompany?.id===company;
  const query=useQuery({
    queryKey:["tasks","related-secondary",company,user?.id,kind,id],
    enabled:valid,retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("tasks").select("id,title,status").eq("company_id",company)
        // Come testo JSON: un elenco di oggetti il client lo scrive «[object Object]» e la ricerca fallisce.
        .contains("linked_documents",JSON.stringify([{kind,id}])).order("updated_at",{ascending:false}).limit(50);
      if(error) throw error;
      return data;
    }
  });
  return valid ? query.data??[] : [];
}

import { Link2, Plus, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useDebounce } from "@/hooks/useDebounce";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Extra } from "./TaskDocuments";
import type { DirectLink } from "./TaskCorrelationPicker";

const catalog = [
  ["suppliers","Fornitore","impostazioni/fornitori","canViewSettingsSuppliers","fornitore","Acquisti e magazzino"],
  ["fatture_ricevute","Fattura ricevuta","documenti/fatture-ricevute","canViewBilling","fattura","Soldi"],
  ["invoice_payments","Pagamento fattura","fatturazione","canManagePayments","pagamento","Soldi"],
  ["scadenze","Scadenza","scadenzario","canViewScadenzario","scadenza","Soldi"],
  ["appointments","Appuntamento","marketing/calendario","canViewMarketingAppointments","appuntamento","Clienti e vendite"],
  ["surveys","Sopralluogo","sopralluoghi","canViewSopralluoghi","","Cantiere"],
  ["signature_requests","Verbale di consegna","ordini","canViewOrders","verbale","Cantiere"],
  ["ai_fish_calls","Chiamata centralino AI","centralino","canViewMarketingAiAgent","chiamata","Clienti e vendite"],
  ["whatsapp_messages","Messaggio WhatsApp","whatsapp","canViewCompanyWhatsappInbox","messaggio","Clienti e vendite"],
  ["quotes","Preventivo","marketing/preventivi","canViewPreventivi","","Clienti e vendite"],
  ["tickets","Ticket","assistenza","canViewTickets","","Clienti e vendite"],
  ["purchase_orders","Ordine di acquisto","ordini-acquisto","canViewOrders","","Acquisti e magazzino"],
  ["ddt_ricezione","Bolla","ddt","canViewOrders","","Acquisti e magazzino"],
  ["documenti_fiscali","Fattura o documento emesso","documenti","canViewBilling","","Soldi"],
  ["invoices","Fattura importata","documenti/importata","canManagePayments","","Soldi"],
  ["campo_rapportini","Rapportino","ordini","canViewOrders","rapportino","Cantiere"],
  ["mezzi","Mezzo","mezzi","canViewMezzi","","Cantiere"],
  ["subappaltatori_sicurezza","Subappaltatore","subappaltatori","canViewSubappaltatori","","Cantiere"],
  ["pos_documents","Piano di sicurezza (POS)","sicurezza-cantiere/pos","canViewSicurezzaCantiere","","Cantiere"],
  ["supplier_rfqs","Richiesta d’offerta","richieste-offerta","canViewOrders","","Acquisti e magazzino"],
] as const;
const groups=["Cantiere","Clienti e vendite","Acquisti e magazzino","Soldi"];
type Entry = typeof catalog[number];
export type TaskKind = Entry[0];
const ref = z.object({kind:z.string(),id:z.string().uuid()});
export type TaskRef = z.infer<typeof ref>;
const records=z.array(z.object({id:z.string().uuid(),label:z.string(),parent:z.string().uuid().nullable()}));

function useCatalog() {
  const p=usePermissions();
  const { effectiveCompany }=useAuth();
  return catalog.filter(([kind,,,permission])=> effectiveCompany?.id!==PLATFORM_ADMIN_COMPANY_ID &&
    !p.isLoading && (p.isAdmin || (p[permission] && (kind!=="whatsapp_messages" || p.canViewMarketingWhatsapp))));
}
/** I tipi di scheda che la persona può aprire. */
export function useSchedeVisibili() {
  return new Set<string>(useCatalog().map(r=>r[0]));
}
/** Chi non vede quel tipo di scheda non può nemmeno collegarla. */
export function usePuoCollegare(kind:TaskKind) {
  return useSchedeVisibili().has(kind);
}
/** Indirizzo della scheda, lo stesso che la barra in alto riconosce per mostrare «Attività (n)». */
export function taskRecordPath(kind:TaskKind,id:string) {
  const [, ,route,,param]=catalog.find(r=>r[0]===kind)!;
  const base="/azienda/"+route;
  return param ? {path:base,search:"?"+param+"="+id} : {path:base+"/"+id+(kind==="documenti_fiscali"?"/dettaglio":""),search:""};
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
  const t=useT();
  const [kind,,path,,param]=entry;
  const lookup=useLookup(company,kind,id);
  const doc=lookup.data?.[0];
  if (!doc) return <span>{lookup.isLoading?t("Caricamento…"):t("Collegamento non disponibile")}</span>;
  const target=param ? (doc.parent?"/"+doc.parent:"")+"?"+(kind==="suppliers"?"tab=operativo&":"")+param+"="+id : "/"+id+(kind==="documenti_fiscali"?"/dettaglio":"");
  const day=kind==="appointments" && /^\d{4}-\d{2}-\d{2}/.test(doc.label)?"&giorno="+doc.label.slice(0,10):"";
  return <Link className="min-w-0 break-words text-primary hover:underline" target="_blank" rel="noopener noreferrer" to={"/azienda/"+path+target+day}>{doc.label}</Link>;
}
export function TaskLinks({company,taskId,patch,change,direct=[],openDirect,readOnly}:{
  company:string;taskId?:string;patch:Extra;change:(x:Extra)=>void;
  direct?:DirectLink[];openDirect?:(key:string)=>void;readOnly?:boolean;
}) {
  const t=useT();
  const {user,effectiveCompany}=useAuth();
  const allowed=useCatalog();
  const [kind,choose]=useState("");
  const [search,find]=useState("");
  const term=useDebounce(search.trim(),300);
  const active=allowed.some(r=>r[0]===kind)?kind:"";
  const lookup=useLookup(company,active,undefined,term);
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
  if(!allowed.length && !direct.length) return null;
  if(taskId && !!allowed.length && !current.data) return <small>{current.isError?t("Collegamenti aggiuntivi non disponibili"):t("Caricamento…")}</small>;
  const links=patch.linked_documents??current.data?.linked_documents??[];
  const primary={...current.data,...patch};
  const options=lookup.data?.filter(d=>!(primary.source_kind===active && primary.source_id===d.id)
    && !links.some(l=>l.kind===active && l.id===d.id));
  // Il ticket ha già il suo collegamento diretto: finché è libero si offre solo quello.
  const kinds=links.length<20 ? allowed.filter(([key])=>key!=="tickets" || !direct.some(d=>d.key==="ticket_id")) : [];
  const chosen=allowed.find(r=>r[0]===active);
  const close=()=>{choose("");find("");};
  return <>
    {links.map((link,i)=>{
      const entry=allowed.find(r=>r[0]===link.kind);
      return <div key={link.kind+link.id} className="task-line">
        <span><Link2 size={15} aria-hidden className="task-line-icon"/>{t(entry?entry[1]:"Collegamento")}</span>
        <div className="flex min-h-10 min-w-0 items-center gap-2 ps-2.5 text-sm">
          <div className="min-w-0 flex-1">{entry?<RecordLink entry={entry} company={company} id={link.id}/>:<span>{t("Riservato")}</span>}</div>
          {!readOnly && <button type="button" title={t("Rimuovi")} aria-label={t("Rimuovi")+" · "+t(entry?entry[1]:"Collegamento")}
            className="grid size-9 shrink-0 place-items-center text-muted-foreground hover:text-destructive"
            onClick={()=>change({...patch,linked_documents:links.filter((_,j)=>j!==i)})}><X size={14} aria-hidden/></button>}
        </div>
      </div>;
    })}
    {!readOnly && chosen && <div className="task-line">
      <span><Link2 size={15} aria-hidden className="task-line-icon"/>{t(chosen[1])}</span>
      <div className="min-w-0 text-sm">
        <div className="flex items-center"><input key={active} type="search" autoFocus aria-label={t("Cerca elemento")} value={search} placeholder={t("Cerca per nome, numero o data")}
          onChange={e=>find(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
          <button type="button" aria-label={t("Annulla")+" · "+t(chosen[1])} onClick={close} className="grid size-9 shrink-0 place-items-center text-muted-foreground"><X size={14} aria-hidden/></button></div>
        <div className="max-h-44 overflow-auto px-2 pb-2 text-muted-foreground" aria-live="polite">
          {lookup.isError?t("Ricerca non disponibile"):lookup.isLoading?t("Caricamento…"):!options?.length?t("Nessun risultato"):options.map(d=><button key={d.id} type="button"
            className="block min-h-9 w-full truncate rounded p-2 text-start text-foreground hover:bg-muted"
            onClick={()=>{change({...patch,linked_documents:[...links,{kind:active,id:d.id}]});close();}}>{d.label}</button>)}
        </div>
      </div>
    </div>}
    {!readOnly && (kinds.length>0 || direct.length>0) && <div className="flex min-w-0 items-center">
      <Plus size={15} aria-hidden className="ms-3 shrink-0 text-eic-orange-deep dark:text-orange-300"/>
      <select aria-label={t("Tipo di collegamento")} value="" className="text-muted-foreground" onChange={e=>{
        const key=e.target.value;
        if(direct.some(d=>d.key===key)) {close();openDirect?.(key);} else {choose(key);find("");}
      }}>
        <option value="">{t("Collega a…")}</option>
        {groups.map(group=>{
          const items=[...direct.filter(d=>d.group===group).map(d=>[d.key,d.label]),...kinds.filter(k=>k[5]===group).map(k=>[k[0],k[1]])];
          return items.length>0 && <optgroup key={group} label={t(group)}>{items.map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}</optgroup>;
        })}
      </select>
    </div>}
  </>;
}

export function useSecondaryTasks(company:string,path:string,params:URLSearchParams) {
  const {user,effectiveCompany}=useAuth();
  const match=useCatalog().find(([kind, ,route,,param])=>{
    const base="/azienda/"+route;
    if(kind==="documenti_fiscali") return /^\/azienda\/documenti\/[0-9a-f-]{36}(\/dettaglio)?$/i.test(path);
    return param ? (path===base || path.startsWith(base+"/")) && params.has(param)
      : path.startsWith(base+"/") && !path.slice(base.length+1).includes("/");
  });
  const id=match?.[4]?params.get(match[4]):path.replace(/\/dettaglio$/,"").split("/").pop();
  const kind=match?.[0];
  const valid=!!kind && z.string().uuid().safeParse(id).success && !!user && effectiveCompany?.id===company;
  const query=useQuery({
    queryKey:["tasks","related-secondary",company,user?.id,kind,id],
    enabled:valid,retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("tasks").select("id,title,status").eq("company_id",company)
        .contains("linked_documents",JSON.stringify([{kind,id}])) // testo JSON: un elenco di oggetti diventerebbe «[object Object]»
        .order("updated_at",{ascending:false}).limit(50);
      if(error) throw error;
      return data;
    }
  });
  return valid ? query.data??[] : [];
}

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExternalLink, X, Euro, LifeBuoy, ListChecks, Package } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useDebounce } from "@/hooks/useDebounce";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { OFFICE_STAGES, officeStage } from "@/lib/orders/officeWorkspace";
import { OfficeSelect } from "@/components/orders/OfficeSelect";

const sources = [
  ["stock_item_id","warehouse_stock","Magazzino","canViewWarehouse","/azienda/magazzino?articolo=",Package,"Acquisti e magazzino"],
  ["cost_id","company_costs","Costo","canViewCosts","/azienda/costi?costo=",Euro,"Soldi"],
  ["ticket_id","tickets","Ticket","canViewTickets","/azienda/assistenza/",LifeBuoy,"Clienti e vendite"],
] as const;
type Source = typeof sources[number];
export type RelatedPatch = Partial<Record<Source[0] | "office_stage", string | null>>;

export type DirectLink = { key: string; label: string; group: string };

interface Props {
  company: string;
  taskId?: string;
  patch: RelatedPatch;
  onChange: (value: RelatedPatch) => void;
  disabled: boolean;
  /** Riceve i collegamenti ancora vuoti, da offrire in «Collega a…», e il modo per aprirne uno. */
  children?: (free: DirectLink[], open: (key: string) => void) => ReactNode;
}

export function TaskCorrelationPicker(props: Props) {
  const t = useT();
  const access = usePermissions();
  const {user, role} = useAuth();
  const {company, taskId, patch, onChange, disabled, children} = props;
  const [opened, setOpened] = useState<string[]>([]);
  const allowed = sources.filter(s => access.isAdmin || access[s[3]]);
  const current = useQuery({
    queryKey: ["tasks","related",company,user?.id,role,taskId],
    enabled: !!taskId && !access.isLoading,
    gcTime: 0, retry: false,
    queryFn: async () => {
      const {data,error} = await supabase.from("tasks")
        .select("stock_item_id,cost_id,ticket_id,office_stage,activity_scope")
        .eq("company_id",company).eq("id",taskId!).single();
      if(error) throw error;
      return data;
    },
  });
  if (access.isLoading || (taskId && current.isPending)) return null;
  if (current.isError) return <button type="button" onClick={()=>void current.refetch()}>{t("Errore caricamento")} · {t("Riprova")}</button>;
  const values = {...current.data,...patch};
  const shown = allowed.filter(s => values[s[0]] || opened.includes(s[0]));
  return <>
    {values.activity_scope==="ufficio" && (access.isAdmin || access.canViewOrders) &&
      <div className="task-line"><span><ListChecks size={15} aria-hidden className="task-line-icon" />{t("Fase dell’ufficio")}</span>
        <OfficeSelect label={t("Fase dell’ufficio")} disabled={disabled}
          value={officeStage(values.office_stage)}
          onValueChange={office_stage=>onChange({...patch,office_stage})}
          options={OFFICE_STAGES.map(([value,label])=>({value,label:t(label)}))}/>
      </div>}
    {shown.map(source=><RelatedField key={source[0]} source={source} id={values[source[0]]}
      company={company} disabled={disabled} close={()=>setOpened(opened.filter(k=>k!==source[0]))}
      change={id=>onChange({...patch,[source[0]]:id})}/>)}
    {children?.(allowed.filter(s=>!shown.includes(s)).map(([key,,label,,,,group])=>({key,label,group})), key=>setOpened([...opened,key]))}
  </>;
}

function RelatedField({source,id,company,disabled,change,close}: {
  source:Source; id?:string|null; company:string; disabled:boolean; change:(value:string|null)=>void; close:()=>void;
}) {
  const t=useT();
  const {user,role}=useAuth();
  const [,table,label,,path,Icon]=source;
  const [text,setText]=useState("");
  const term=useDebounce(text.trim(),300);
  const items=useQuery({
    queryKey:["task-correlation-picker",company,user?.id,role,table,id,term],
    enabled:!!id || (!disabled && term.length>=2),
    retry:false, gcTime:0,
    queryFn:async()=>{
      const column=table==="tickets"?"subject":"name";
      const query=supabase.from(table).select("id,label:"+column).eq("company_id",company);
      const {data,error}=await (id ? query.eq("id",id) :
        query.ilike(column,"%"+term.replace(/[\\%_]/g,"\\$&")+"%").order(column).limit(12));
      if(error) throw error;
      return data as unknown as {id:string;label:string}[];
    }
  });
  const selected=items.data?.[0];
  return <div className="task-line">
    <span><Icon size={15} aria-hidden className="task-line-icon" />{t(label)}</span>
    <div className="min-w-0 text-sm">{id ? <div className="flex min-h-10 items-center gap-2 ps-2.5">
      {selected ? <Link className="flex min-h-9 min-w-0 flex-1 items-center gap-1 text-primary"
        to={path+encodeURIComponent(id)} target="_blank" rel="noopener noreferrer">
        <span className="truncate">{selected.label}</span><ExternalLink className="size-3 shrink-0"/>
      </Link> : <span className="flex-1">{items.isFetching?t("Caricamento…"):t("Nome non disponibile")}</span>}
      {!disabled && <button type="button" aria-label={t("Rimuovi correlazione")+" · "+t(label)}
        onClick={()=>{change(null);close();}} className="p-2"><X className="size-4"/></button>}
    </div> : <>
      <div className="flex items-center"><input type="search" autoFocus aria-label={t(label)} className="w-full"
        placeholder={t("Cerca…")} value={text} onChange={event=>setText(event.target.value)}
        onKeyDown={event=>{if(event.key==="Enter")event.preventDefault();}}/>
      <button type="button" aria-label={t("Annulla")+" · "+t(label)} onClick={close} className="grid size-9 shrink-0 place-items-center text-muted-foreground"><X className="size-4"/></button></div>
      {term===text.trim() && term.length>=2 && <div className="max-h-40 overflow-auto px-2 pb-2 text-muted-foreground">
        {items.isFetching ? t("Caricamento…") : items.isError ? t("Errore caricamento") :
          items.data?.length ? items.data.map(item=><button type="button" key={item.id}
            className="block w-full truncate rounded p-2 text-start text-foreground hover:bg-muted"
            onClick={()=>{change(item.id);setText("");}}>{item.label}</button>) : t("Nessun risultato")}
      </div>}
    </>}</div>
  </div>;
}

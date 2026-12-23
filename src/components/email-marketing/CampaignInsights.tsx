import { queryKeys } from "@/lib/queryKeys";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addMonths, startOfMonth, format, startOfWeek, endOfWeek, endOfMonth, eachDayOfInterval, isSameDay, isSameMonth } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";

export function CampaignInsights({companyId, onResult}: {companyId:string; onResult:(row:{id:string;name:string})=>void}) {
  const t=useT();
  const [open,setOpen]=useState(false);
  const [month,setMonth]=useState(()=>startOfMonth(new Date()));
  const [day,setDay]=useState<Date>();
  const [selected,setSelected]=useState<string[]>([]);
  const query=useQuery({
    queryKey:[...queryKeys.emailCampaigns.all,"month",companyId,month.toISOString()], enabled:open,
    queryFn:async()=>{
      const rows=[];
      for(let offset=0;;offset+=500){
        const {data,error}=await supabase.rpc("email_month_results",{p_company:companyId,p_start:month.toISOString(),p_end:addMonths(month,1).toISOString()}).range(offset,offset+499);
        if(error) throw error;
        rows.push(...data);
        if(data.length<500)return rows;
      }
    },
  });
  const rows=query.data??[];
  const days=eachDayOfInterval({start:startOfWeek(month,{weekStartsOn:1}),end:endOfWeek(endOfMonth(month),{weekStartsOn:1})});
  const visible=rows.filter(r=>!day||isSameDay(new Date(r.run_at),day));
  const pct=(n:number,total:number)=>total?(n/total).toLocaleString(intlCampo(),{style:"percent",maximumFractionDigits:1}):"—";
  return <>
    <Button size="sm" variant="outline" onClick={()=>setOpen(true)}><CalendarDays className="mr-1 h-4 w-4"/>{t("Calendario")}</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-w-3xl max-h-[90dvh] overflow-auto">
      <DialogTitle>{t("Calendario")} · {t("Campagne")}</DialogTitle>
      <DialogDescription>{t("Pianificate")} / {t("Inviate")} · {t("Confronto")}</DialogDescription>
      <div className="flex items-center justify-between">
        {[-1,1].map(n=><Button key={n} size="icon" className={n===1?"order-last":""} variant="outline" aria-label={t(n===1?"Successiva":"Precedente")}
          onClick={()=>{setMonth(addMonths(month,n));setDay(undefined);setSelected([]);}}>
          {n===1?<ChevronRight/>:<ChevronLeft/>}</Button>)}
        <strong>{format(month,"MMMM yyyy",{locale:dateFnsCampo()})}</strong>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.slice(0,7).map(d=><span key={+d} className="text-center text-xs text-muted-foreground">{format(d,"EEE",{locale:dateFnsCampo()})}</span>)}
        {days.map(d=>{
          const events=rows.filter(r=>isSameDay(new Date(r.run_at),d));
          return <button type="button" key={+d} disabled={!events.length} aria-pressed={!!day&&isSameDay(day,d)}
            title={events.map(r=>r.name).join(", ")} onClick={()=>{setDay(day&&isSameDay(day,d)?undefined:d);setSelected([]);}}
            className={"rounded border p-1 text-xs aria-pressed:ring-2 aria-pressed:ring-primary "+(!isSameMonth(month,d)?"opacity-20":events.length?"bg-primary/10 font-semibold":"text-muted-foreground")}>
            {d.getDate()}<span className="block h-4 text-primary">{events.length||""}</span></button>;
        })}
      </div>
      <div className="flex justify-between items-center"><Button size="sm" variant="ghost" onClick={()=>{setSelected([]);setDay(undefined);}}>{t("Mostra tutte")} ({rows.length})</Button>
        <span className="text-xs">{t("Confronta")} · {selected.length}</span></div>
      {query.isError?<Button onClick={()=>query.refetch()}>{t("Riprova")}</Button>:query.isLoading?t("Caricamento…"):!visible.length?t("Nessun risultato"):
      <div className="overflow-auto"><table className="w-full text-right text-xs">
        <thead><tr>{["Campagna","Inviate","Aperture","Clic"].map(k=><th key={k} className="p-2 first:text-left">{t(k)}</th>)}</tr></thead>
        <tbody>{visible.filter(r=>selected.length<2||selected.includes(r.id)).map(r=><tr key={r.id} className="border-t">
          <td className="p-2 text-left"><input type="checkbox" className="mr-2" aria-label={t("Confronta")+" "+r.name} checked={selected.includes(r.id)}
            onChange={()=>setSelected(selected.includes(r.id)?selected.filter(id=>id!==r.id):[...selected,r.id])}/>
            <button type="button" className="text-primary underline disabled:no-underline disabled:text-foreground" disabled={r.status==="scheduled"} onClick={()=>{setOpen(false);onResult(r);}}>{r.name}</button>
            <div className="text-muted-foreground">{format(new Date(r.run_at),"dd/MM HH:mm")} · {r.subject}</div></td>
          <td>{r.status==="scheduled"?t("Pianificata"):r.status==="failed"?t("Fallita")+" · "+r.sent:r.status==="sending"?t("In invio"):r.sent}</td><td>{pct(r.opened,r.sent)}</td><td>{pct(r.clicked,r.sent)}</td>
        </tr>)}</tbody>
      </table></div>}
    </DialogContent></Dialog>
  </>;
}

export function ClickPaths({companyId,campaignId}:{companyId:string;campaignId:string}){
  const t=useT();
  const [open,setOpen]=useState(false);
  const query=useQuery({queryKey:["email-paths",companyId,campaignId],enabled:open,queryFn:async()=>{
    const {data,error}=await supabase.rpc("email_click_paths",{p_company:companyId,p_campaign:campaignId});
    if(error)throw error;
    return data;
  }});
  return <details onToggle={e=>setOpen(e.currentTarget.open)} className="rounded-xl border bg-card p-3 text-sm">
    <summary className="cursor-pointer font-medium">{t("Clic per link")} · Top 50</summary>
    {query.isError?<Button onClick={()=>query.refetch()}>{t("Riprova")}</Button>:query.isLoading?t("Caricamento…"):!query.data?.length?t("Nessun dato"):
      query.data.map(row=><div key={row.destination} className="mt-2 flex justify-between gap-2 border-t pt-2 text-xs">
        <span className="break-all">{row.destination}</span><span className="shrink-0">{row.clicks} {t("Clic")} · {row.contacts} {t("Contatti")}</span>
      </div>)}
  </details>;
}

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity, Globe, Timer, TriangleAlert, Wrench } from "lucide-react";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useCompanyEconomics } from "@/hooks/useCompanyEconomics";
import { companyEconomics, euro } from "@/lib/companyEconomics";
import type { AdminCompany } from "@/lib/admin/dashboardPayloads";
import { dataSalute, formattaPercentuale, statoJob, type Salute } from "../platform-health/data";
import { format, subDays, subYears } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";

export function RevenueHistory({userId}:{userId:string}) {
  const [period,setPeriod]=useState(30);
  const history=useQuery({
    queryKey:["admin-home-history",userId],retry:false,staleTime:300000,
    queryFn:async({signal})=>{
      const {data,error}=await supabase.from("mrr_snapshots").select("data,mrr_stripe_cents").order("data",{ascending:false}).limit(370).abortSignal(signal);
      if(error) throw error;
      return (data??[]).flatMap(row=>typeof row.mrr_stripe_cents==="number" && row.mrr_stripe_cents>=0 ? [{day:row.data,value:row.mrr_stripe_cents/100}] : []).reverse();
    }
  });
  if(history.isLoading) return null;
  const today=new Date();
  const start=format(period===365 ? subYears(today,1) : subDays(today,period-1),"yyyy-MM-dd");
  const points=(history.data??[]).filter(point=>point.day>=start);
  if(!history.data?.length) return <p className="text-xs text-muted-foreground">Confronto Stripe {history.error?"non disponibile":"in attesa di due rilevazioni"}.</p>;
  const first=points[0],last=points[points.length-1];
  const delta=last && first ? last.value-first.value : 0;
  const min=Math.min(...points.map(p=>p.value));
  const max=Math.max(...points.map(p=>p.value));
  const duration=last && first ? Date.parse(last.day)-Date.parse(first.day) : 0;
  const line=points.map(p=>{
    const x=(Date.parse(p.day)-Date.parse(first.day))*600/(duration||1);
    const y=max===min ? 25 : 45-40*(p.value-min)/(max-min);
    return x+","+y;
  }).join(" ");
  return <section aria-label="Andamento canoni Stripe" className="grid items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-2.5 text-xs md:grid-cols-[auto_1fr_auto]">
    <div>
      <h2 className="font-medium text-muted-foreground">Canoni Stripe · ultima rilevazione</h2>
      <div className="mt-1 flex items-center gap-3">
        <strong className="text-xl tabular-nums">{last?formatCurrency(last.value):"—"}</strong>
        {points.length>1 && <span className={delta<0?"text-destructive":delta>0?"text-emerald-700":"text-muted-foreground"}>{delta===0?(min===max?"Stabili":"Saldo invariato"):(delta>0?"+":"")+formatCurrency(delta)}</span>}
      </div>
    </div>
    {points.length<2 ? <span>Servono due rilevazioni nel periodo.</span> : <div className="min-w-0">
      <svg viewBox="0 0 600 50" preserveAspectRatio="none" className="h-10 w-full text-[color:var(--blu)] dark:text-sky-300" role="img" aria-label={"Da "+formatCurrency(first.value)+" a "+formatCurrency(last.value)}>
        <polygon points={"0,50 "+line+" 600,50"} fill="currentColor" opacity=".07"/>
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div className="flex justify-between gap-2 text-[11px] text-muted-foreground"><span>{dataSalute(first.day,"d MMM yy")}</span><span>{points.length} rilevazioni</span><span>{dataSalute(last.day,"d MMM yy")}</span></div>
    </div>}
    <VisteElenco label="Periodo canoni" className="justify-self-start" valore={String(period)} onCambia={(v) => setPeriod(Number(v))}
      viste={[7, 30, 90, 365].map((n) => ({ id: String(n), nome: n === 365 ? "12 mesi" : `${n}g` }))} />
  </section>;
}
export function Collections({userId}:{userId:string}) {
  const month=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date()).slice(0,7);
  const payments=useQuery({
    queryKey:["admin-home-paid",userId,month],retry:false,staleTime:300000,
    queryFn:async({signal})=>{
      const start=new Date(month+"-01T00:00:00Z");
      const {data,error,count}=await supabase.from("subscription_invoices")
        .select("amount_paid,paid_at",{count:"exact"}).eq("status","paid").eq("currency","eur")
        .gte("paid_at",subDays(start,1).toISOString()).lte("paid_at",new Date().toISOString()).abortSignal(signal);
      if(error || !data || count!==data.length) throw Error("Incassi incompleti");
      const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"});
      return data.filter(r=>r.paid_at && date.format(new Date(r.paid_at)).startsWith(month));
    }
  });
  const rows=payments.data;
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm">
    <strong className="font-semibold">Incassi Stripe · mese corrente</strong>
    <span className="font-semibold tabular-nums">{payments.isLoading?"…":payments.error?"Non disponibili":rows?.length?euro(rows.reduce((sum,row)=>sum+row.amount_paid,0)/100):"Nessuna fattura pagata rilevata"}</span>
    <span className="text-xs text-muted-foreground">Solo fatture di abbonamento in euro registrate come pagate. Rimborsi esclusi dal calcolo.</span>
  </div>
}

export function SystemPanel({userId}:{userId:string}) {
  const health=useQuery({queryKey:["admin-home-health",userId,"with-jobs"],retry:false,queryFn:async({signal})=>{
    const {data,error}=await supabase.rpc("admin_platform_health").abortSignal(signal);
    if(error) throw error;
    const report=data as unknown as Salute;
    if (!report?.riepilogo || !Array.isArray(report.job) || !Array.isArray(report.job_falliti)) throw Error("Monitoraggio incompleto");
    const past=new Map(report.job_falliti.map(j=>[j.job,j]));
    return {...report.riepilogo, failures:report.job.filter(j=>["guasti","fermi"].includes(statoJob(j,past.get(j.job),report.calcolato_il))).length};
  }});
  const h=health.data;
  const valore=(v: ReactNode)=>health.isLoading ? "…" : v ?? "Non disponibile";
  return <NumeriPagina titolo="Stato dei servizi" icona={Activity} numeri={[
    { nome: "Disponibilità esterna", spiega: "Ultime 24 ore", icona: Globe, valore: valore(h ? formattaPercentuale(h.disponibilita_24h_pct) : null), to: "/admin/salute" },
    { nome: "Errori HTTP misurati", spiega: "Ultime 24 ore", icona: TriangleAlert, valore: valore(h?.errori_edge_24h), tono: Number(h?.errori_edge_24h) > 0 ? "attenzione" : "neutro", to: "/admin/salute" },
    { nome: "Processi pianificati attivi", icona: Timer, valore: valore(h?.job_attivi), to: "/admin/salute?tab=job" },
    { nome: "Processi da verificare", spiega: "Ultime 48 ore", icona: Wrench, valore: valore(h?.failures), tono: Number(h?.failures) > 0 ? "attenzione" : "neutro", to: "/admin/salute?tab=job" },
  ]} />;
}

function Milestones({company:c}:{company:AdminCompany}) {
  const query=useQuery({queryKey:["admin-home-start",c.id],retry:false,queryFn:async({signal})=>{
    const [setup,quote,order,invoice]=await Promise.all([
      supabase.from("companies").select("onboarding_vertical_completed").eq("id",c.id).abortSignal(signal).maybeSingle(),
      supabase.from("quotes").select("created_at").eq("company_id",c.id).is("deleted_at",null).order("created_at").limit(1).abortSignal(signal).maybeSingle(),
      supabase.from("orders").select("created_at").eq("company_id",c.id).order("created_at").limit(1).abortSignal(signal).maybeSingle(),
      supabase.from("documenti_fiscali").select("data_emissione").eq("company_id",c.id).is("deleted_at",null).in("tipo",["fattura","fattura_pa"]).not("stato","in","(bozza,annullata,rifiutata)").order("data_emissione").limit(1).abortSignal(signal).maybeSingle()
    ]);
    const day=(date?:string|null)=>date?new Date(date).toLocaleDateString("it-IT",{timeZone:"Europe/Rome"}):"Non rilevata";
    return [
      ["Registrazione",day(c.creata_il)],
      ["Configurazione iniziale",setup.data?.onboarding_vertical_completed?"Completata":setup.data?"Da completare":"N/D"],
      ["Primo preventivo",quote.error?"N/D":day(quote.data?.created_at)],
      ["Prima commessa",order.error?"N/D":day(order.data?.created_at)],
      ["Prima fattura nel gestionale",invoice.error?"N/D":day(invoice.data?.data_emissione)],
      ["Abbonamento Stripe",c.stripe??"Non rilevato"]
    ];
  }});
  return <section><h3 className="mb-2 font-semibold">Percorso di avvio</h3>
    {query.isLoading?"Caricamento…":query.data?.map(([name,value])=><div key={name} className="flex justify-between gap-2 border-b py-2"><span>{name}</span><strong>{value}</strong></div>)??"Percorso non disponibile"}
    <p className="mt-2 text-xs text-muted-foreground">Prime date visibili con i tuoi permessi. I documenti importati possono precedere la registrazione.</p>
  </section>;
}

export function CompanyPanel({company:c,close}:{company:AdminCompany;close:()=>void}) {
  const report=useCompanyEconomics();
  const item=report.data && companyEconomics(report.data,c.id);
  const url="/admin/aziende/"+encodeURIComponent(c.id);
  return <Sheet open onOpenChange={open=>{if(!open)close()}}><SheetContent className="space-y-6 overflow-y-auto text-sm">
    <SheetHeader><SheetTitle>{c.nome}</SheetTitle><SheetDescription>{c.piano??"Senza piano"} · {c.utenti_attivi_7g} utenti con login negli ultimi 7 giorni su {c.utenti_totali}</SheetDescription></SheetHeader>
    <Milestones key={c.id} company={c}/>
    <div className="rounded-xl bg-muted/50 p-4"><h3 className="mb-2 font-semibold">Ultimo rapporto costi</h3>
    {item && report.data ? <>
      <p className="my-2 rounded-md bg-background p-2 text-xs">Dal {dataSalute(report.data.period_start,"d MMM yyyy")} al {dataSalute(report.data.measured_at,"d MMM yyyy")}</p>
      {Object.entries({"Canone alla rilevazione":item.mrr,"Consumi registrati":item.direct,"Quota infrastruttura":item.shared,"Totale costi rilevati":item.knownCost,"Residuo parziale":item.margin}).map(([label,value])=><p key={label} className="flex justify-between gap-2 py-1">{label}<strong>{euro(value)}</strong></p>)}
      <p className="mt-2 text-xs text-muted-foreground">Eventi senza costo {item.missing} · Con stima {item.estimated}. Residuo provvisorio. Totali calcolati prima degli arrotondamenti.</p>
    </>:report.isLoading?"Caricamento…":"Costi non disponibili"}</div>
    <nav className="flex flex-wrap gap-4 font-medium text-primary"><Link to={url}>Scheda azienda</Link><Link to={url+"?tab=onboarding"}>Avvio</Link><Link to={url+"?tab=economia"}>Costi e margine</Link></nav>
  </SheetContent></Sheet>;
}

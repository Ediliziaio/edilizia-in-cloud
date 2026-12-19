import { useState } from "react";
import { Link } from "react-router-dom";
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { usePermissions } from "@/hooks/usePermissions";
import { riepilogoFattureCommessa, statoIncassoDocumento } from "@/lib/orders/fattureCommessa";
import { normalizeLossReason, type CommercialOpportunityRow, type CommercialOrderRow } from "@/lib/reporting/commercialPerformanceReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const valuta = new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
const euro=(x:number|null)=>x===null?"N/D":valuta.format(x);

function Incassi({id}:{id:string}){
  const q=useFattureByOrdine(id);
  const t=useT();
  if(q.isError) return <p role="alert">{t("Incassi non disponibili.")} <button className="underline" onClick={()=>void q.refetch()}>{t("Riprova")}</button></p>;
  if(!q.data) return <p>{t("Caricamento…")}</p>;
  if(!q.data.length) return <p>{t("Nessuna fattura collegata visibile.")}</p>;
  const v=riepilogoFattureCommessa(q.data);
  return <div className="rounded-lg bg-muted/50 p-3">
    <p>{t("Fatturato lordo")} <b>{euro(v.fatturato)}</b> · {t("Incassato")} <b>{euro(v.incassato)}</b> · {t("Residuo")} <b>{euro(v.residuo)}</b></p>
    {q.ambito==="native" && <small>{t("Solo documenti emessi nel gestionale")}</small>}
    {q.data.map(d=><p key={d.id}>{d.numero} · {d.data_emissione} · {t(statoIncassoDocumento(d))}</p>)}
  </div>;
}

export function PercorsoIncassi({ordini}:{ordini:CommercialOrderRow[]}){
  const t=useT();
  const p=usePermissions();
  const prefix=useMarketingRoutePrefix();
  const [id,apri]=useState("");
  const [max,mostra]=useState(10);
  if(p.isLoading || p.loadError || !p.canViewOrders || !p.canViewOrderAmounts || !p.canViewBilling || !p.canViewOrderPaymentStatus || prefix.startsWith("/admin")) return null;
  return <details className="rounded-xl border bg-card p-4 text-sm" onToggle={e=>{if(!e.currentTarget.open)apri("");}}>
    <summary className="cursor-pointer font-semibold">{t("Dalla commessa agli incassi")} · {ordini.length}</summary>
    <p className="my-2 text-xs text-muted-foreground">{t("Commesse create nel periodo con preventivo o trattativa collegati. Apri una commessa per vedere i documenti e gli incassi aggiornati a oggi.")}</p>
    {ordini.slice(0,max).map((o,i)=><div key={o.id} className="border-t py-2">
      <div className="flex flex-wrap items-center gap-3">
        {p.canViewPreventivi && o.quote_id && <Link className="underline" to={prefix+"/preventivi/"+o.quote_id}>{t("Preventivo")} {o.quote_number}</Link>}
        <Link className="underline" to={"/azienda/ordini/"+o.id}>{t("Commessa")} {o.order_code||i+1}</Link>
        <span>{o.created_at?.slice(0,10)} · {o.total_amount==null?"—":euro(Number(o.total_amount))}</span>
        <button className="ml-auto rounded-md border px-3 py-2" aria-expanded={id===o.id} onClick={()=>apri(id===o.id?"":o.id)}>{t("Fatture e incassi")}</button>
      </div>
      {id===o.id && <Incassi id={id}/>}
    </div>)}
    {max<ordini.length && <button className="underline" onClick={()=>mostra(max+20)}>{t("Mostra altre")}</button>}
  </details>;
}

export function PerditePeriodo({righe,da,a}:{righe:CommercialOpportunityRow[];da:Date;a:Date}){
  const p=usePermissions();
  const t=useT();
  const prefix=useMarketingRoutePrefix();
  const [motivo,scegli]=useState("");
  const [max,mostra]=useState(10);
  if(!p.canViewMarketingOpportunities || p.isLoading || p.loadError) return null;
  const perse=righe.filter(r=>r.status==="lost");
  const datate=perse.filter(r=>r.lost_at && Date.parse(r.lost_at)>=da.getTime() && Date.parse(r.lost_at)<=a.getTime());
  const gruppi=new Map<string,CommercialOpportunityRow[]>();
  for(const r of datate){
    const causa=normalizeLossReason(r.lost_reason_category || r.lost_reason || r.loss_reason || r.competitor_won);
    if(!gruppi.has(causa))gruppi.set(causa,[]);
    gruppi.get(causa)!.push(r);
  }
  const elenco=gruppi.get(motivo)??[];
  return <details className="rounded-xl border bg-card p-4 text-sm">
    <summary className="cursor-pointer font-semibold">{t("Trattative perse nel periodo")} · {datate.length}</summary>
    <p className="my-2 text-xs text-muted-foreground">{t("Per data di perdita. Escluse le trattative storiche senza data")} · {perse.filter(r=>!r.lost_at).length}</p>
    <div className="flex flex-wrap gap-2">{[...gruppi].sort((a,b)=>b[1].length-a[1].length).map(([k,v])=><button key={k} className="rounded-md border p-2 aria-pressed:bg-orange-50 aria-pressed:text-orange-900" aria-pressed={motivo===k} onClick={()=>{scegli(motivo===k?"":k);mostra(10);}}>
      {k} · {v.length} · {v.some(r=>r.value==null)?"—":euro(v.reduce((s,r)=>s+Math.round(Number(r.value)*100),0)/100)}</button>)}</div>
    {elenco.slice(0,max).map(r=><Link className="block border-b py-2 text-primary underline" key={r.id} to={prefix+"/opportunita?apri="+r.id+"&pipeline="+r.pipeline_id}>{r.name} · {r.lost_at?.slice(0,10)}</Link>)}
    {max<elenco.length && <button className="underline" onClick={()=>mostra(max+20)}>{t("Mostra altre")}</button>}
  </details>;
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { usePermissions } from "@/hooks/usePermissions";
import { riepilogoFattureCommessa, statoIncassoDocumento } from "@/lib/orders/fattureCommessa";
import { normalizeLossReason, type CommercialOpportunityRow, type CommercialOrderRow } from "@/lib/reporting/commercialPerformanceReport";
import { parseISO } from "date-fns";
import { ArrowDownToLine, CircleX } from "lucide-react";
import { BarreConfronto, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Approfondimento, importoReport } from "@/components/reporting/PezziReport";
import { Button } from "@/components/ui/button";
import { intervalloInParole } from "@/lib/cruscotto/periodoCruscotti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const euro=(x:number|null)=>importoReport(x===null?null:Math.round(x*100));
/** «2026-12-25» come si legge: «25 dic». */
const giorno=(g?:string|null)=>g?intervalloInParole(parseISO(g.slice(0,10)),parseISO(g.slice(0,10))):"—";

function Incassi({id}:{id:string}){
  const q=useFattureByOrdine(id);
  const t=useT();
  if(q.isError) return <p role="alert">{t("Incassi non disponibili.")} <button type="button" className="font-semibold underline" onClick={()=>void q.refetch()}>{t("Riprova")}</button></p>;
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
  return <Approfondimento icona={ArrowDownToLine} titolo={t("Dalla commessa agli incassi")} conta={ordini.length} onChiudi={()=>apri("")}>
    {ordini.length===0 && <Vuoto>{t("Nessuna commessa del periodo è collegata a un preventivo o a una trattativa.")}</Vuoto>}
    <ul className="divide-y divide-border/60">{ordini.slice(0,max).map((o,i)=><li key={o.id} className="space-y-2 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link className="font-medium hover:underline" to={"/azienda/ordini/"+o.id}>{t("Commessa")} {o.order_code||i+1}</Link>
        {p.canViewPreventivi && o.quote_id && <Link className="text-xs text-muted-foreground hover:underline" to={prefix+"/preventivi/"+o.quote_id}>{t("Preventivo")} {o.quote_number}</Link>}
        <span className="text-xs text-muted-foreground">{giorno(o.created_at)}</span>
        <span className="ml-auto font-semibold tabular-nums">{o.total_amount==null?"—":euro(Number(o.total_amount))}</span>
        <Button type="button" variant="outline" size="sm" className="h-8 text-xs" aria-expanded={id===o.id} onClick={()=>apri(id===o.id?"":o.id)}>{t("Fatture e incassi")}</Button>
      </div>
      {id===o.id && <Incassi id={id}/>}
    </li>)}</ul>
    {max<ordini.length && <Button type="button" variant="ghost" size="sm" onClick={()=>mostra(max+20)}>{t("Mostra altre")}</Button>}
  </Approfondimento>;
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
  const senzaData=perse.filter(r=>!r.lost_at).length;
  const ordinati=[...gruppi].sort((a,b)=>b[1].length-a[1].length);
  return <Approfondimento icona={CircleX} titolo={t("Trattative perse nel periodo")} conta={datate.length}>
    {datate.length===0 ? <Vuoto>{t("Nessuna trattativa persa nel periodo.")}</Vuoto> : <>
      <BarreConfronto righe={ordinati.map(([k,v])=>({id:k,nome:k,valore:v.length,testo:String(v.length),nota:v.some(r=>r.value==null)?"—":euro(v.reduce((s,r)=>s+Math.round(Number(r.value)*100),0)/100)}))}/>
      <div className="flex flex-wrap gap-1.5">{ordinati.map(([k])=><Button type="button" key={k} size="sm" variant={motivo===k?"scelta":"outline"} className="h-8 text-xs" aria-pressed={motivo===k} onClick={()=>{scegli(motivo===k?"":k);mostra(10);}}>{k}</Button>)}</div>
      {elenco.length>0 && <ul className="divide-y divide-border/60">{elenco.slice(0,max).map(r=><li key={r.id}><Link className="flex items-baseline justify-between gap-3 py-2 hover:underline" to={prefix+"/opportunita?apri="+r.id+"&pipeline="+r.pipeline_id}><span className="min-w-0 truncate">{r.name}</span><span className="shrink-0 text-xs text-muted-foreground">{giorno(r.lost_at)}</span></Link></li>)}</ul>}
      {max<elenco.length && <Button type="button" variant="ghost" size="sm" onClick={()=>mostra(max+20)}>{t("Mostra altre")}</Button>}
    </>}
    {senzaData>0 && <p className="text-xs text-muted-foreground">{t("{n} trattative perse senza data non sono contate.",{n:senzaData})}</p>}
  </Approfondimento>;
}

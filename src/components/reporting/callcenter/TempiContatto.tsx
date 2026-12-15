import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { supabase } from "@/integrations/supabase/client";
import { leggiReport, perContatti } from "@/lib/reporting/reportRows";
import { minuti, tempiContatto, fasceRisposte } from "@/lib/reporting/tempiContatto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function TempiContatto({azienda,da,a,operatore}:{azienda:string;da:string;a:string;operatore?:string}) {
  const {user,role,viewAsUserId}=useAuth();
  const p=usePermissions();
  const t=useT();
  const prefix=useMarketingRoutePrefix();
  const [aperto,apri]=useState(false);
  const [orario,cambia]=useState({inizio:"09:00",fine:"18:00",sabato:false});
  const [filtro,seleziona]=useState("Senza chiamata registrata");
  const [limite,mostra]=useState(10);
  const abilitato=p.canViewMarketingContacts && p.canViewMarketingReports && !p.isLoading && !p.loadError && !!user;
  const q=useQuery({
    queryKey:["report-primo-contatto",azienda,user?.id,role,viewAsUserId,operatore,da,a],
    enabled:aperto && abilitato, staleTime:60000,
    queryFn:async()=>{
      const lead=await leggiReport((from,to)=>{
        let req=supabase.from("marketing_contacts").select("id,first_name,last_name,created_at").eq("company_id",azienda)
          .is("deleted_at",null).gte("created_at",da).lte("created_at",a);
        if(operatore) req=req.eq("call_center_id",operatore);
        return req.order("created_at").order("id").range(from,to);
      });
      const eventi=await perContatti(lead.map(c=>c.id),ids=>leggiReport((from,to)=>supabase.from("call_logs")
        .select("id,contact_id,started_at,outcome").eq("company_id",azienda).in("contact_id",ids).gte("started_at",da).lte("started_at",a).order("id").range(from,to)));
      return {lead,eventi};
    }
  });
  const righe=useMemo(()=>q.data?tempiContatto(q.data.lead,q.data.eventi,orario):[],[q.data,orario]);
  const fasce = useMemo(() => q.data ? fasceRisposte(q.data.lead,q.data.eventi) : [], [q.data]);
  if(!abilitato)return null;
  const gruppi:Record<string,typeof righe>={"Senza chiamata registrata":righe.filter(r=>!r.tentativi),"Un solo tentativo":righe.filter(r=>r.tentativi===1)};
  for(const n of [5,15,30,60]) gruppi["Oltre "+n+" min"]=righe.filter(r=>r.lavoro!==null && r.lavoro>n);
  const lista=gruppi[filtro];
  return <details className="rounded-xl border bg-card p-4 text-sm" onToggle={e=>apri(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{t("Prima chiamata · tempi lavorativi e solari")}</summary>
    <p className="my-2 text-xs text-muted-foreground">{t("Contatti creati nel periodo, per operatore assegnato. Vale la prima chiamata registrata da chiunque entro la fine del periodo. Simulazione in ora italiana, dal lunedì al venerdì, festivi inclusi. Le soglie si sovrappongono.")}</p>
    <div className="flex flex-wrap items-center gap-3">
      {(["inizio","fine"] as const).map(k=><label key={k}>{t(k==="inizio"?"Dalle":"Alle")} <input type="time" className="rounded-md border bg-background p-2" value={orario[k]} onChange={e=>cambia({...orario,[k]:e.target.value})}/></label>)}
      <label><input type="checkbox" checked={orario.sabato} onChange={e=>cambia({...orario,sabato:e.target.checked})}/> {t("Sabato")}</label>
    </div>
    {q.isError?<button onClick={()=>void q.refetch()}>{t("Dati non disponibili. Riprova")}</button>:q.isLoading?t("Caricamento…"):!(minuti(orario.inizio)<minuti(orario.fine))?<p role="alert">{t("Controlla la fascia oraria")}</p>:<>
      <details className="my-3">
        <summary className="cursor-pointer font-medium">{t("Quando rispondono i nuovi contatti?")}</summary>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[380px] text-center text-xs">
            <caption className="py-2 text-left">{t("Risposte su tutte le chiamate registrate dopo l’ingresso dei nuovi contatti, anche fuori orario. Ora italiana. Il trattino indica zero chiamate.")}</caption>
            <thead><tr>{["Giorno","00–09","09–13","13–18","18–24"].map(x=><th className="p-2" key={x}>{t(x)}</th>)}</tr></thead>
            <tbody>{fasce.map((r,i)=><tr key={i}>
              <th scope="row">{t(["Lun","Mar","Mer","Gio","Ven","Sab","Dom"][i])}</th>
              {r.map(({totale,risposte},j)=><td key={j} className="border p-2 tabular-nums" style={{backgroundColor:totale?"rgba(16,185,129,"+(0.04+0.32*risposte/totale)+")":undefined}}>
                {totale?risposte+" / "+totale:"—"}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
      <div className="my-3 flex flex-wrap gap-2">{Object.entries(gruppi).map(([k,v])=><button key={k} className="rounded-md border p-2 aria-pressed:bg-orange-50 aria-pressed:text-orange-900" aria-pressed={filtro===k} onClick={()=>{seleziona(k);mostra(10);}}>{t(k)} <b>{v.length}</b></button>)}</div>
      <p>{lista.length} / {righe.length} {t("contatti")}</p>
      {lista.slice(0,limite).map(r=><div key={r.id} className="grid gap-2 border-b py-2 sm:grid-cols-3">
        <Link className="underline" to={prefix+"/contatti/"+r.id}>{[r.first_name,r.last_name].join(" ").trim()||t("Apri contatto")}</Link>
        <span>{r.ingresso} · {r.tentativi} {t("tentativi")}</span>
        <span>{r.lavoro===null?"—":r.lavoro+" "+t("min lavorativi")+" · "+r.solari+" "+t("min solari")}</span>
      </div>)}
      {limite<lista.length && <button className="underline" onClick={()=>mostra(limite+20)}>{t("Mostra altri")}</button>}
    </>}
  </details>;
}

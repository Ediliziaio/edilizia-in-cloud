import {documentiNumero} from "@/lib/agentMeasures";
import {leggiReport,perContatti} from "@/lib/reporting/reportRows";
import {isMarketingCalendarAppointment,isSalesAppointment} from "@/lib/reporting/commercialPerformanceReport";
import {useAuth} from "@/contexts/AuthContext";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "react-router-dom";
import {usePermissions} from "@/hooks/usePermissions";
import {supabase} from "@/integrations/supabase/client";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import {Button} from "@/components/ui/button";

export function AttivitaNumero({azienda,agente,storico=false}:{azienda:string;agente:string;storico?:boolean}) {
  const t=useT();
  const p=usePermissions();
  const [pagina,vai]=useState(0);
  const [giorni,periodo]=useState(30);
  const [verso,filtra]=useState("tutti");
  const [inizio]=useState(Date.now);
  const {user,role,viewAsUserId}=useAuth();
  const permesso=p.canViewMarketingWhatsapp && !p.isLoading && !p.loadError;
  const q=useQuery({
    queryKey:["attivita-numero-ai",azienda,agente,storico,giorni,verso,pagina,inizio,user?.id,role,viewAsUserId],
    enabled:permesso,
    queryFn:async()=>{
      const {data:linee,error}=await supabase.from("ai_whatsapp_numbers").select("id,display_name,purpose")
        .eq("company_id",azienda).eq("agent_id",agente).is("deleted_at",null);
      if(error) throw error;
      if(!linee?.length) return null;
      const base=()=>supabase.from("whatsapp_messages")
        .select("id,created_at,direction,message_type,wa_number_id,contact_id,linked_record_type",{count:"exact"})
        .eq("company_id",azienda).in("wa_number_id",linee.map(x=>x.id))
        .gte("created_at",new Date(inizio-giorni*86400000).toISOString()).lte("created_at",new Date(inizio).toISOString());
      const query=base();
      if(verso!=="tutti") query.eq("direction",verso);
      const [lista,entrate,uscite]=await Promise.all([
        query.order("created_at",{ascending:false}).order("id").range(pagina*20,pagina*20+(storico?19:0)),
        base().eq("direction","inbound").limit(0),base().eq("direction","outbound").limit(0)
      ]);
      if(lista.error || entrate.error || uscite.error) throw new Error("Lettura non riuscita");
      return {linee,righe:lista.data??[],totale:lista.count??0,entrate:entrate.count,uscite:uscite.count};
    }
  });
  if(p.isLoading || q.isLoading) return <p>{t("Caricamento…")}</p>;
  if(!permesso) return <p>{t("Serve accesso a WhatsApp per vedere i dati del numero.")}</p>;
  if(q.isError) return <p role="alert">{t("Attività non disponibile.")} <Button onClick={()=>void q.refetch()}>{t("Riprova")}</Button></p>;
  const d=q.data;
  if(!d) return <p>{t("Nessun numero collegato. Lo storico non è attribuibile a questo agente.")}</p>;
  return <section className="space-y-3 rounded-xl border p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t("WhatsApp")} · {d.linee.map(n=>n.display_name||t("Numero aziendale")).join(", ")}</h3>
      <select aria-label={t("Periodo")} className="rounded-md border bg-background p-2" value={giorni} onChange={e=>{periodo(Number(e.target.value));vai(0)}}>
        {[7,30,90,365].map(n=><option key={n} value={n}>{n} {t("giorni")}</option>)}
      </select>
    </div>
    <p className="text-xs text-muted-foreground">{t("Messaggi dei numeri attualmente collegati, inclusi quelli degli operatori e quelli precedenti al collegamento. I contenuti restano nella chat di origine.")}</p>
    <div className="flex flex-wrap gap-4">
      <span>{t("Ricevuti")} <b>{d.entrate??"—"}</b></span><span>{t("Inviati")} <b>{d.uscite??"—"}</b></span>
    </div>
    {!storico && <EsitiNumero azienda={azienda} numeri={d.linee.map(n=>n.id)} inizio={inizio} giorni={giorni}/>}
    {storico && <>
      <select aria-label={t("Direzione")} className="rounded-md border bg-background p-2" value={verso} onChange={e=>{filtra(e.target.value);vai(0)}}>
        <option value="tutti">{t("Tutti i messaggi")}</option><option value="inbound">{t("Ricevuti")}</option><option value="outbound">{t("Inviati")}</option>
      </select>
      {!d.righe.length && <p>{t("Nessun messaggio visibile per questi filtri.")}</p>}
      {d.righe.map(r=><div key={r.id} className="flex flex-wrap justify-between gap-2 border-t py-2">
        <time>{r.created_at && new Date(r.created_at).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"})}</time>
        <span>{t(r.direction==="inbound"?"Ricevuto":r.direction==="outbound"?"Inviato":"Altro")} · {r.message_type}</span>
        {r.contact_id && p.canViewMarketingContacts && <Link className="text-primary underline" to={"/azienda/marketing/contatti/"+r.contact_id}>{t("Apri contatto")}</Link>}
      </div>)}
      {d.totale>20 && <div className="flex items-center gap-2"><Button disabled={!pagina} onClick={()=>vai(pagina-1)}>{t("Indietro")}</Button>{pagina+1} / {Math.ceil(d.totale/20)}<Button disabled={(pagina+1)*20>=d.totale} onClick={()=>vai(pagina+1)}>{t("Avanti")}</Button></div>}
    </>}
  </section>;
}

function EsitiNumero({azienda,numeri,inizio,giorni}:{azienda:string;numeri:string[];inizio:number;giorni:number}) {
  const t=useT();
  const p=usePermissions();
  const {user,role,viewAsUserId}=useAuth();
  const [aperto,apri]=useState(false);
  const crm=p.canViewMarketingContacts && p.canViewMarketingReports;
  const agenda=crm && p.canViewMarketingAppointments;
  const offerte=crm && p.canViewMarketingOpportunities;
  const q=useQuery({
    enabled:aperto && p.canViewMarketingWhatsapp && !p.loadError,
    queryKey:["esiti-numero",azienda,numeri,inizio,giorni,user?.id,role,viewAsUserId,crm,agenda,offerte],
    queryFn:async()=>{
      const da=new Date(inizio-giorni*86400000).toISOString(),a=new Date(inizio).toISOString();
      const messaggi=await leggiReport((i,j)=>supabase.from("whatsapp_messages")
        .select("contact_id,linked_record_type,linked_record_id")
        .eq("company_id",azienda).in("wa_number_id",numeri).gte("created_at",da).lte("created_at",a).order("id").range(i,j));
      const ids=[...new Set(messaggi.flatMap(m=>m.contact_id?[m.contact_id]:[]))];
      const data=(iso:string)=>new Date(iso).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
      const incontri=agenda ? await perContatti(ids,lotto=>leggiReport((i,j)=>supabase.from("appointments")
        .select("id,appointment_date,calendar_id,order_id,is_blocked_slot,appointment_type,is_completed,status")
        .eq("company_id",azienda).in("contact_id",lotto).gte("appointment_date",data(da)).lte("appointment_date",data(a))
        .order("id").range(i,j))) : [];
      const validi=incontri.filter(r=>isMarketingCalendarAppointment(r)&&isSalesAppointment(r));
      const annullati=validi.filter(r=>["annullato","annullata","canceled","cancelled"].includes(r.status?.toLowerCase()??""));
      const vinte=offerte ? await perContatti(ids,lotto=>leggiReport((i,j)=>supabase.from("marketing_opportunities")
        .select("id,status").eq("company_id",azienda).in("contact_id",lotto).is("deleted_at",null)
        .gte("won_at",da).lte("won_at",a).order("id").range(i,j))) : [];
      return {
        contatti:ids.length,documenti:documentiNumero(messaggi),appuntamenti:validi.length-annullati.length,
        svolti:validi.filter(r=>r.is_completed && !annullati.includes(r)).length,annullati:annullati.length,
        vinte:vinte.filter(v=>["won","closed won","vinto"].includes(v.status?.toLowerCase()??"")).length
      };
    }
  });
  const d=q.data;
  return <details onToggle={e=>apri(e.currentTarget.open)} className="rounded-lg bg-muted/50 p-3">
    <summary className="cursor-pointer font-medium">{t("Documenti collegati e attività CRM")}</summary>
    {q.isError?<Button onClick={()=>void q.refetch()}>{t("Dati non disponibili. Riprova")}</Button>:!d?<p>{t("Caricamento…")}</p>:<>
      <p className="my-2 text-xs text-muted-foreground">{t("Documenti distinti citati nei messaggi. Gli esiti CRM riguardano gli stessi contatti nel periodo, anche quando segue la trattativa un collega.")}</p>
      <div className="flex flex-wrap gap-3">
        {d.documenti.length===0 && <span>{t("Nessun documento collegato")}</span>}
        {d.documenti.map(x=><span key={x.tipo}>{x.tipo.replaceAll("_"," ")} <b>{x.totale}</b></span>)}
        {crm && <span>{t("Contatti CRM")} <b>{d.contatti}</b></span>}
        {agenda && <><span>{t("Appuntamenti validi")} <b>{d.appuntamenti}</b></span><span>{t("Di cui svolti")} <b>{d.svolti}</b></span><span>{t("Annullati")} <b>{d.annullati}</b></span></>}
        {offerte && <span>{t("Opportunità vinte")} <b>{d.vinte}</b></span>}
      </div>
    </>}
  </details>;
}

import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import DOMPurify from "dompurify";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { useDebounce } from "@/hooks/useDebounce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { personalizeBody } from "../../../supabase/functions/send-email-campaign/policy";

export function inspectCampaign(html:string) {
  const tpl=document.createElement("template");
  tpl.innerHTML=html;
  const body=tpl.content;
  body.querySelectorAll("style,script,noscript").forEach(el=>el.remove());
  const links=Array.from(body.querySelectorAll("a"),a=>(a.getAttribute("href")??"").trim());
  const invalid=links.filter(link=>{
    if (/^\{\{\s*unsubscribe_url\s*\}\}$/i.test(link))return false;
    if (/^(mailto:|tel:)\S+$/i.test(link))return false;
    if (!/^https?:\/\//i.test(link)||/[{}\s]/.test(link))return true;
    try{return !new URL(link).hostname;}catch{return true;}
  });
  const images=Array.from(body.querySelectorAll("img")).filter(img=>!img.getAttribute("alt")?.trim()).length;
  return {invalid,images,text:(body.textContent??"").replace(/\s+/g," ").trim()};
}

type Props={companyId:string; html:string; subject:string; apply:(value:string)=>void};
export function CampaignReview({companyId,html,subject,apply}:Props){
  const t=useT();
  const report=useMemo(()=>inspectCampaign(html),[html]);
  const review=useMutation({mutationFn:async()=>{
    const now=new Date();
    const history=await supabase.rpc("email_month_results",{p_company:companyId,p_start:new Date(+now-90*86400000).toISOString(),p_end:now.toISOString()});
    const top=(history.data??[]).filter(r=>r.sent>0&&["sent","completed"].includes(r.status))
      .sort((a,b)=>b.clicked/b.sent-a.clicked/a.sent).slice(0,3)
      .map(r=>({caratteri:r.subject?.length,inviate:r.sent,clic:r.clicked,aperture:r.opened}));
    const {data,error}=await supabase.functions.invoke("ai-compose-message",{body:{
      channel:"email",company_id:companyId,mode:"review_campaign",
      context:top.length?"Campagne recenti ordinate per tasso di clic "+JSON.stringify(top):"",
      current_text:("Oggetto "+subject+"\n"+report.text).slice(0,6000),
    }});
    if(error||!data?.ok||!data?.body)throw Error();
    return {subject:String(data.subject??"").replace(/[\r\n]/g," ").trim(),body:String(data.body),source:subject};
  }});
  return <details className="rounded-lg border p-3 text-xs" open={report.invalid.length>0}>
    <summary className="cursor-pointer font-medium">{t("Controlli")} · {t("Link")} ({report.invalid.length}) · {t("AI")}</summary>
    <div className="mt-2 space-y-2">
      <p>{t("Oggetto")} · {subject.length}/200 · {t("Immagini")} · ALT {t("Mancante")} ({report.images})</p>
      {report.invalid.length>0&&<div role="alert" className="break-all text-amber-800">{t("Da verificare")} · {report.invalid.map(v=>v||"—").join(" · ")}</div>}
      <Button size="sm" type="button" variant="outline" disabled={!report.text||review.isPending} onClick={()=>review.mutate()}>
        {review.isPending?t("Caricamento…"):review.isError?t("Riprova"):t("Analizza con AI")}
      </Button>
      {review.data&&review.data.source===subject&&<div className="space-y-2 whitespace-pre-wrap">
        <p>{review.data.body}</p>
        {review.data.subject&&<><strong className="block">{review.data.subject}</strong>
          <Button type="button" size="sm" variant="outline" onClick={()=>apply(review.data.subject)}>{t("Applica")} · {t("Oggetto variante B")}</Button></>}
      </div>}
    </div>
  </details>;
}

export function PersonalizedPreview({companyId,brand,subject,html,mobile}:Omit<Props,"apply">&{brand:string;mobile:boolean}){
  const t=useT();
  const [search,setSearch]=useState("");
  const [selected,setSelected]=useState("");
  const term=useDebounce(search.trim(),300);
  const query=useQuery({queryKey:["email-preview-contact",companyId,term],gcTime:0,
    enabled:!!companyId&&term.length>=2,
    queryFn:async()=>{
      const field=term.includes("@")?"email":"first_name";
      const {data,error}=await supabase.from("marketing_contacts")
        .select("id,first_name,last_name,email,city,province,company_name,phone")
        .eq("company_id",companyId).eq("unsubscribed",false).not("optout_email","is",true).is("deleted_at",null)
        .ilike(field,"%"+term.replace(/[\\%_]/g,"\\$&")+"%").order("id").limit(8);
      if(error)throw error;
      return data;
    }});
  const contact=term===search.trim()&&query.data?.find(row=>row.id===selected);
  const safe=DOMPurify.sanitize(contact?personalizeBody(html,contact,brand):html,{WHOLE_DOCUMENT:true,FORBID_TAGS:["form","base","meta","link","iframe"]});
  return <div className="flex min-h-0 flex-1 flex-col gap-2">
    <div className="flex flex-wrap gap-2">
      <Input className="min-w-0 flex-1" aria-label={t("Cerca contatto per anteprima")} placeholder={t("Cerca un contatto per nome o email…")}
        value={search} onChange={e=>{setSearch(e.target.value);setSelected("");}}/>
      {query.isError?<Button onClick={()=>query.refetch()}>{t("Riprova")}</Button>:term===search.trim()&&term.length>=2&&<UniformSelect className="max-w-full rounded border bg-background p-1 text-sm" aria-label={t("Contatti")} value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">{query.isLoading?t("Caricamento…"):query.data?.length?t("Seleziona"):t("Nessun risultato")}</option>
        {query.data?.map(row=><option key={row.id} value={row.id}>{row.first_name} {row.last_name} · {row.email}</option>)}
      </UniformSelect>}
    </div>
    <strong className="break-words text-sm">{contact?personalizeBody(subject,contact,brand,false):subject}</strong>
    <iframe sandbox="" referrerPolicy="no-referrer" title={t("Anteprima email")} className="mx-auto h-[55vh] max-w-full rounded border bg-white"
      style={{width:mobile?"375px":"100%"}} srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'">${safe}`}/>
  </div>;
}

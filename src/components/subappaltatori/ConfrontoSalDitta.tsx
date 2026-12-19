import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";

type Riga={firma?:string|null;id:string;misura:string|null;verbale:string|null;titolo:string;testo:string;risposta:string|null;data:string|null;sha:string|null;path:string|null;ritirato:string|null};
type Props={children?:React.ReactNode;contratto:string;app?:boolean;misura?:string;verbale?:string;sha?:string;scrive?:boolean};

export function ConfrontoSalDitta({contratto,app=false,misura,verbale,sha,scrive,children}:Props){
  const t=useT();
  const [aperto,setAperto]=useState(false);
  const q=useQuery({
    queryKey:["confronti-sal",contratto,app],retry:false,gcTime:0,staleTime:15000,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("confronti_sal_app" as never,{p_contratto:contratto,p_app:app} as never);
      if(error||!Array.isArray(data))throw Error();
      return data as unknown as Riga[];
    }
  });
  const righe=q.data?.filter(x=>app||(misura?x.misura===misura:x.verbale===verbale))??[];
  const pendente=righe.some(x=>!x.risposta&&!x.ritirato);
  if(q.isError)return <button type="button" className="text-xs text-destructive" onClick={()=>q.refetch()}>{t("Richieste non disponibili. Riprova")}</button>;
  if(!q.data)return null;
  if(!righe.length&&(app||!scrive))return children??null;
  return <div className="w-full space-y-2 text-sm">
    {righe.map(r=><div key={r.id} className="space-y-2 break-words rounded-lg border bg-muted/30 p-3">
      <strong>{r.titolo}</strong>
      <p>{r.testo}</p>
      {r.ritirato?<p>{t("Richiesta ritirata")}</p>:r.risposta?
        <p className="font-medium text-primary">{r.firma==="signed"?t("Firmato con codice da"):r.verbale?t("Accettato da"):t("Risposta della ditta")} · {r.risposta} · {new Date(r.data!).toLocaleDateString("it-IT")}</p>:
        app||scrive?<Azione contratto={contratto} r={r} app={app}/>:<p>{t("In attesa di risposta")}</p>}
    </div>)}
    {!app&&scrive&&!pendente&&(!verbale||!righe.some(r=>r.risposta))&&
      (aperto?<Azione contratto={contratto} misura={misura} verbale={verbale} sha={sha} chiudi={()=>setAperto(false)}/>:
      <Button type="button" variant="outline" className="h-auto whitespace-normal" size="sm" onClick={()=>setAperto(true)}>
        {verbale?t("Richiedi firma con codice"):t("Contesta misura")}
      </Button>)}
    {!app&&verbale&&!pendente&&!righe.some(r=>r.firma==="signed")&&children}
    {!app&&verbale&&pendente&&scrive&&<p className="text-xs text-muted-foreground">{t("Per registrare una conferma ricevuta fuori dall’app, ritira prima la richiesta.")}</p>}
  </div>;
}

function Azione({contratto,r,app,misura,verbale,sha,chiudi}:Props&{r?:Riga;chiudi?:()=>void}){
  const t=useT();
  const qc=useQueryClient();
  const [testo,setTesto]=useState("");
  const [letto,setLetto]=useState(false);
  const [conferma,setConferma]=useState(false);
  const ritira=r&&!app;
  const accetta=app&&r?.verbale;
  const firma=useMutation({mutationFn:async()=>{
    if(!accetta||!r?.sha||!letto||!conferma)throw Error();
    const {data,error}=await supabase.functions.invoke("firma-verbale-ditta",{
      body:{contratto,richiesta:r.id,sha:r.sha,nome:testo.trim()}
    });
    if(error||typeof data?.token!=="string"||!/^[a-f0-9]{32}$/.test(data.token))throw Error();
    window.location.assign("/firma-fea/"+data.token);
  }});
  const pdf=useMutation({mutationFn:async()=>{
    setLetto(false);setConferma(false);
    if(!r?.path)throw Error();
    const {data,error}=await supabase.functions.invoke("firma-verbale-ditta",{
      body:{azione:"pdf",contratto,richiesta:r.id,sha:r.sha}
    });
    if(error||!data)throw Error();
    const digest=await crypto.subtle.digest("SHA-256",await data.arrayBuffer());
    if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("")!==r.sha)throw Error();
    const link=document.createElement("a");
    link.href=URL.createObjectURL(data);link.download="verbale-"+r.verbale+".pdf";link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);setLetto(true);
  }});
  const salva=useMutation({mutationFn:async()=>{
    const {error}=await supabase.rpc("confronto_sal_scrivi" as never,{
      p_contratto:contratto,p_id:r?.id??misura??verbale,p_azione:ritira?"ritira":app?"rispondi":misura?"misura":"verbale",
      p_testo:verbale?"Controlla il verbale e gli allegati prima di firmare.":testo.trim(),p_sha:r?.sha??sha??null
    } as never);
    if(error)throw error;
  },onSuccess:async()=>{
    toast.success(t("Operazione registrata"));
    await qc.invalidateQueries({queryKey:["confronti-sal",contratto]});
    await qc.invalidateQueries({queryKey:["verbali-sal-sub"]});
    chiudi?.();
  }});
  const label=accetta?t("Nome e cognome di chi firma"):app?t("Risposta alla contestazione"):t("Motivo della contestazione");
  if(app&&r?.firma==="refused")return <p>{t("Firma rifiutata. Per una nuova richiesta contatta l’ufficio.")}</p>;
  return <fieldset disabled={salva.isPending||firma.isPending} className="space-y-2">
    {r?.firma==="refused"&&<p>{t("Firma rifiutata. Ritira la richiesta per crearne una nuova.")}</p>}
    {r?.firma==="expired"&&<p>{t("Sessione scaduta. La ditta può ripartire dal PDF.")}</p>}
    {["pending","otp_verified"].includes(r?.firma??"")&&<p>{t("Firma in corso")}</p>}
    {firma.isError&&<p role="alert" className="text-destructive">{t("Firma non disponibile. Verifica l’email dell’account e usa lo stesso nome se hai già iniziato. Riapri la richiesta e riprova.")}</p>}
    {accetta&&<>
      <p>{t("Nella prossima schermata potrai richiedere il codice all’email verificata del tuo account e confermare la firma.")}</p>
      <Button type="button" variant="outline" disabled={pdf.isPending} onClick={()=>pdf.mutate()}>{t("Scarica e verifica PDF")}</Button>
      {pdf.isError&&<p role="alert">{t("PDF non verificabile. Riprova prima di accettare.")}</p>}
      <label className="flex items-start gap-2"><input type="checkbox" disabled={!letto} checked={conferma} onChange={e=>setConferma(e.target.checked)}/>
        {t("Ho letto il PDF e sono autorizzato a firmare per la ditta.")}</label>
    </>}
    {verbale&&<p>{t("La ditta collegata potrà scaricare il PDF completo di allegati. Controlla il contenuto prima di condividerlo.")}</p>}
    {!ritira&&!verbale&&<Textarea aria-label={label} placeholder={label} maxLength={app?120:600} value={testo} onChange={e=>setTesto(e.target.value)}/>}
    {misura&&<p className="text-xs">{t("La ditta riceve la contestazione in app. Quantità e importi restano invariati.")}</p>}
    {salva.isError&&<p role="alert" className="text-destructive">{t("Operazione non riuscita. Verifica account collegato, permessi, visibilità dei pagamenti e stato della richiesta.")}</p>}
    <div className="flex flex-wrap gap-2">
      {chiudi&&<Button type="button" size="sm" variant="outline" onClick={chiudi}>{t("Annulla")}</Button>}
      <Button type="button" size="sm" variant={ritira?"outline":"default"}
        disabled={(!ritira&&!verbale&&testo.trim().length<3)||!!(accetta&&(!letto||!conferma))}
        className="h-auto min-h-11 whitespace-normal" onClick={()=>accetta?firma.mutate():salva.mutate()}>{ritira?t("Ritira richiesta"):accetta?t("Continua alla firma con codice"):app?t("Invia risposta"):t("Condividi in app")}</Button>
    </div>
  </fieldset>;
}

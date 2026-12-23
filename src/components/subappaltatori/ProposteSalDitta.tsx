import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";
import { euroSub } from "@/lib/subappaltatori/lavoriMisure";

const esiti = {presa_in_carico:"Presa in carico", integrazione:"Integrazione richiesta", archiviata:"Archiviata"};
type Esito = keyof typeof esiti;
type Proposta = {id:string;data:string;lordo:number;lavori:string;esito:Esito|null;risposta:string|null};

export function ProposteSalDitta({contratto,app,scrive,residuo}:{contratto:string;app:boolean;scrive:boolean;residuo?:number}) {
  const {user} = useAuth();
  const t = useT();
  const oggi = format(new Date(),"yyyy-MM-dd");
  const [aperto,setAperto] = useState(false);
  const [data,setData] = useState(oggi);
  const [lordo,setLordo] = useState("");
  const [testo,setTesto] = useState("");
  const [richiesta,setRichiesta] = useState(()=>crypto.randomUUID());
  const [scelta,setScelta] = useState<Proposta|null>(null);
  const [esito,setEsito] = useState<Esito>("presa_in_carico");
  const importo = parseDecimalITStrict(lordo);
  const q = useQuery({
    queryKey:["proposte-sal-ditta",user?.id,contratto,app], enabled:!!user?.id,
    retry:false,refetchInterval:query=>query.state.data===null?false:60000,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("proposte_sal_leggi" as never,{p_contratto:contratto,p_app:app} as never);
      if(error?.code==="PGRST202") return null;
      if(error) throw error;
      return (data??[]) as unknown as Proposta[];
    }
  });
  const righe=q.data??[];
  const pendenti=righe.filter(p=>!p.esito||p.esito==="presa_in_carico");
  const duplicata=app && pendenti.some(p=>p.data===data);
  const valido=!!scrive && testo.trim().length>=3 && (app
    ? !duplicata && data>="2000-01-01" && data<=oggi && importo>0 && importo<1e12 && Math.abs(importo*100-Math.round(importo*100))<1e-6
    : !!scelta && righe.some(p=>p.id===scelta.id && p.esito===scelta.esito));
  const salva=useMutation({
    retry:false,networkMode:"always",
    mutationFn:async()=>{
      if(!valido) throw new Error();
      const {error}=app
        ? await supabase.rpc("proposta_sal_invia" as never,{p_id:richiesta,p_contratto:contratto,p_data:data,p_lordo:importo,p_lavori:testo.trim()} as never)
        : await supabase.rpc("proposta_sal_rispondi" as never,{p_id:scelta!.id,p_contratto:contratto,p_esito:esito,p_risposta:testo.trim(),p_precedente:scelta!.esito} as never);
      if(error) throw error;
    },
    onError:(e:{message?:string}|null)=>toast.error(t(e?.message==="La data non può essere nel futuro."
      ?"La data non può essere nel futuro.":"Operazione non confermata. Controlla le proposte e riprova.")),
    onSuccess:()=>{
      if(app)setData("");
      setTesto("");setLordo("");setScelta(null);setRichiesta(crypto.randomUUID());
      toast.success(t(app?"Proposta inviata":"Risposta registrata"));
    },
    onSettled:async()=>{await q.refetch()}
  });
  if(q.isError) return <p role="alert">{t("Proposte SAL non disponibili")} <Button variant="link" onClick={()=>void q.refetch()}>{t("Riprova")}</Button></p>;
  if(!q.data || (!righe.length && (!app||!scrive))) return null;
  const invia=<Button type="button" disabled={!valido||salva.isPending} onClick={()=>salva.mutate()}>
    {t(salva.isPending?"Salvataggio…":app?"Invia proposta all’ufficio":"Invia risposta alla ditta")}
  </Button>;
  return <section className="my-3 rounded-xl border bg-card text-sm">
    <Button className="h-auto min-h-11 w-full justify-between whitespace-normal" variant="ghost" aria-expanded={aperto}
      onClick={()=>setAperto(!aperto)}>{t(app&&scrive?"Proposte SAL · Nuova proposta":"Proposte SAL")} · {pendenti.length} {t("aperte")} <span aria-hidden>{aperto?"−":"+"}</span></Button>
    {aperto && <div className="space-y-3 border-t p-3">
      <p className="text-xs text-muted-foreground">{t("La proposta e la risposta non registrano SAL o pagamenti. L’ufficio verifica e contabilizza a parte.")}</p>
      {app&&scrive&&<fieldset disabled={salva.isPending} className="grid gap-3">
        <label>{t("Lavori fino al")}<Input type="date" value={data} min="2000-01-01" max={oggi} onChange={e=>setData(e.target.value)}/></label>
        {app&&salva.isSuccess&&!data&&<p role="status" className="text-sm text-primary">{t("Proposta inviata. Per crearne un’altra scegli una nuova data.")}</p>}
        {duplicata&&<p role="alert">{t("Esiste già una proposta aperta per questa data.")}</p>}
        {residuo != null && Number.isFinite(residuo) && (
          Math.round(residuo*100)===0
            ? <p role="status" className="rounded-md border bg-muted p-3 text-sm">{t("I SAL coprono già tutto il contratto. Verifica con l’ufficio eventuali lavori extra prima di inviare la proposta.")}</p>
            : Math.round(importo*100)>Math.round(residuo*100) && <p role="status" className="rounded-md border bg-muted p-3 text-sm">{t("La proposta supera il residuo disponibile ({residuo}). Verifica gli importi con l’ufficio.",{residuo:euroSub(residuo)})}</p>
        )}
        <label>{t("Lordo del periodo (€)")}<Input inputMode="decimal" placeholder="1.250,00" value={lordo} onChange={e=>setLordo(e.target.value)}/></label>
        {lordo && <p aria-live="polite">{importo>0 && importo<1e12 && Math.abs(importo*100-Math.round(importo*100))<1e-6?euroSub(importo):t("Verifica l’importo. Usa massimo due decimali.")}</p>}
        <label>{t("Lavorazioni e quantità")}<Textarea maxLength={1500} value={testo} onChange={e=>setTesto(e.target.value)}/></label>
        {invia}
      </fieldset>}
      {righe.map(p=><article key={p.id} className="space-y-2 border-t pt-3">
        <div className="flex flex-wrap justify-between gap-2"><strong>{format(parseISO(p.data),"dd/MM/yyyy")} · {euroSub(p.lordo)}</strong>
          <span>{t(p.esito?esiti[p.esito]:"Da esaminare")}</span></div>
        <p className="whitespace-pre-wrap break-words">{p.lavori}</p>
        {p.risposta&&<p className="break-words rounded-lg bg-muted p-2">{p.risposta}</p>}
        {!app&&scrive&&(!p.esito||p.esito==="presa_in_carico")&&(scelta?.id===p.id?
          <fieldset disabled={salva.isPending} className="grid gap-2">
            <UniformSelect aria-label={t("Esito proposta")} value={esito} onChange={e=>setEsito(e.target.value as Esito)}>
              {Object.entries(esiti).filter(([k])=>k!==p.esito).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}
            </UniformSelect>
            <label>{t("Messaggio per la ditta")}<Textarea value={testo} maxLength={500} onChange={e=>setTesto(e.target.value)}/></label>
            <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>{setScelta(null);setTesto("")}}>{t("Annulla")}</Button>{invia}</div>
          </fieldset>:
          <Button size="sm" variant="outline" disabled={!!scelta||salva.isPending} onClick={()=>{setScelta(p);setEsito(p.esito?"archiviata":"presa_in_carico")}}>{t("Esamina proposta")}</Button>)}
      </article>)}
    </div>}
  </section>;
}

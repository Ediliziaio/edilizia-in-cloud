import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { codiciSviluppo } from "@/lib/orders/generali/controlliSviluppo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { toast } from "sonner";

// Solo i controlli esplicitamente collegati alla versione visualizzata. Una lettura
// in cache può mostrare la scheda, ma non basta a completare un'attività.
export default function ChiudiVerifiche({id,versione,aggiornando,aperte}:{
  id:string; versione:string; aggiornando:boolean; aperte:string[];
}) {
  const azienda=useEffectiveCompanyId();
  const permessi=usePermissions();
  const abilitato=!!azienda && permessi.canEditOrders && !permessi.solaLettura;
  const client=useQueryClient();
  const [errore,impostaErrore]=useState(false);
  const [verificata,conferma]=useState("");
  const q=useQuery({
    queryKey:["sviluppo-verifiche",azienda,id,versione],enabled:abilitato,
    refetchOnMount:"always",retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.from("tasks").select("id,updated_at,verifica_sviluppo")
        .eq("company_id",azienda!).eq("order_id",id).eq("status","da_fare").eq("is_recurring",false)
        .in("verifica_sviluppo",codiciSviluppo.map(c=>versione+":"+c));
      if(error) throw error;
      return data;
    }
  });
  type Righe = NonNullable<typeof q.data>;
  const pronte=(q.data??[]).filter(t=>t.verifica_sviluppo && !aperte.includes(t.verifica_sviluppo.slice(versione.length+1)));
  const firma=pronte.length ? JSON.stringify(pronte) : "";
  const attendi=verificata===firma && aggiornando;
  useEffect(()=>{
    if (!firma) {
      if (!verificata) return;
      const reset = setTimeout(()=>conferma(""),0);
      return ()=>clearTimeout(reset);
    }
    if (!abilitato || !azienda || errore || q.isFetching || q.isError || q.isPaused) return;
    let attivo=true;
    async function esegui(){
      if (verificata!==firma) {
        await client.refetchQueries({type:"active",predicate:q=>{
          const k=String(q.queryKey[0]);
          return (k.startsWith("generale-piano-") || k.startsWith("generale-fonti") ||
            k==="generale-unita" || k==="generale-varianti" || k==="commessa-generale-riepilogo")
            && (q.queryKey.includes(id) || q.queryKey.includes(versione) || q.queryKey.includes(azienda));
        }},{throwOnError:true,cancelRefetch:false});
        if(attivo) conferma(firma);
        return;
      }
      if(attendi) return;
      const righe=JSON.parse(firma) as Righe;
      let completate=0;
      for(const r of righe){
        if(!attivo) break;
        const {data,error}=await supabase.from("tasks").update({status:"completata",completed_at:new Date().toISOString()})
          .eq("company_id",azienda!).eq("order_id",id).eq("id",r.id).eq("status","da_fare")
          .eq("updated_at",r.updated_at).eq("is_recurring",false).eq("verifica_sviluppo",r.verifica_sviluppo!)
          .select("id").maybeSingle();
        if(error) throw error;
        if(!data) throw Error("Attività modificata o non aggiornabile");
        completate++;
      }
      if(completate){
        toast.success("Verifiche risolte · "+completate+" attività completate");
        void client.invalidateQueries({queryKey:queryKeys.tasks.all});
        void client.invalidateQueries({queryKey:["order-next-task",id]});
        invalidateOfficeWorkspace(client,id);
      }
      void client.invalidateQueries({queryKey:["sviluppo-verifiche",azienda,id]});
    }
    const timer=setTimeout(()=>void esegui().catch(()=>{if(attivo) impostaErrore(true);}),150);
    return ()=>{attivo=false;clearTimeout(timer);};
  },[abilitato,azienda,client,errore,firma,id,q.isError,q.isFetching,q.isPaused,verificata,versione,attendi]);
  if(!abilitato || (!errore && !q.isError)) return null;
  return <p role="alert">Chiusura automatica non verificata. <button className="underline" onClick={()=>{impostaErrore(false);conferma("");void q.refetch();}}>Riprova</button></p>;
}

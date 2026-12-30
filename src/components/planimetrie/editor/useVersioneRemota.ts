import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Il canale avvisa, la versione letta dal server decide. Non si sostituiscono le modifiche locali. */
export function useVersioneRemota(id:string|undefined,companyId:string,base:number|undefined,salvando:boolean,conflitto:()=>void,live=false) {
  useEffect(()=>{
    if (!id || !base || salvando || typeof supabase.channel !== "function") return;
    let attivo=true;
    async function verifica(){
      const {data,error}=await supabase.from("planimetrie").select("versione_corrente")
        .eq("company_id",companyId).eq("id",id!).maybeSingle();
      if(attivo && !error && data && data.versione_corrente>base!) conflitto();
    }
    const controlla=()=>{if(attivo) void verifica().catch((): void => {});};
    const channel=supabase.channel("versione-pianta-"+id+"-"+crypto.randomUUID())
      .on("postgres_changes",{schema:"public",table:"planimetrie",event:"UPDATE",filter:"id=eq."+id},controlla)
      .subscribe(s=>{if(s==="SUBSCRIBED") controlla();});
    const timer=live?window.setInterval(()=>{if(!document.hidden)controlla();},15000):undefined;
    window.addEventListener("focus",controlla);
    return ()=>{attivo=false;window.clearInterval(timer);window.removeEventListener("focus",controlla);void supabase.removeChannel(channel);};
  },[id,companyId,base,salvando,conflitto,live]);
}

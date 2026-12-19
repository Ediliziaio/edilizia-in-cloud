import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ContattiFase({azienda,ids,chiudi}:{azienda:string;ids:string[];chiudi:()=>void}) {
  const t=useT();
  const prefix=useMarketingRoutePrefix();
  const {user,viewAsUserId,role}=useAuth();
  const [indice,pagina]=useState(0);
  const da=Math.min(indice,Math.max(0,Math.floor((ids.length-1)/10)*10));
  const lotto=ids.slice(da,da+10);
  const q=useQuery({
    queryKey:["report-contatti-fase",azienda,user?.id,role,viewAsUserId,lotto],
    enabled:!!user && lotto.length>0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("marketing_contacts").select("id,first_name,last_name,company_name,city")
        .eq("company_id",azienda).is("deleted_at",null).in("id",lotto);
      if(error) throw error;
      return data;
    }
  });
  return <section className="mt-4 rounded-lg border p-3 text-sm">
    <div className="flex items-center justify-between"><strong>{t("Contatti della fase")} · {ids.length}</strong><button onClick={chiudi}>{t("Chiudi")}</button></div>
    {q.isLoading ? t("Caricamento…") : q.isError ? <button onClick={()=>void q.refetch()}>{t("Riprova")}</button> :
      lotto.map((id,i)=>{
        const c=q.data?.find(row=>row.id===id);
        return c ? <Link className="block border-b py-2 text-primary hover:underline" key={id} to={prefix+"/contatti/"+id}>
          {da+i+1}. {[c.first_name,c.last_name].filter(Boolean).join(" ") || c.company_name || t("Apri contatto")} {c.city && " · "+c.city}
        </Link> : <p key={id}>{da+i+1}. {t("Contatto non disponibile")}</p>;
      })}
    {ids.length>10 && <div className="mt-2 flex justify-between"><button disabled={!da} onClick={()=>pagina(da-10)}>{t("Precedenti")}</button>
      {da+1}–{da+lotto.length} / {ids.length}
      <button disabled={da+10>=ids.length} onClick={()=>pagina(da+10)}>{t("Successivi")}</button></div>}
  </section>;
}

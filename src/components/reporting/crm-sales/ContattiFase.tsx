import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Attesa, DatoNonLetto } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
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
  return (
    <section className="mt-3 border-t pt-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p><strong>{t("Contatti della fase")}</strong> <span className="text-muted-foreground">{ids.length}</span></p>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={chiudi}>{t("Chiudi")}</Button>
      </div>
      {q.isLoading ? <Attesa righe={4} /> : q.isError ? <DatoNonLetto testo={t("I contatti non sono arrivati.")} onRiprova={() => void q.refetch()} /> : (
        <ul className="divide-y divide-border/60">{lotto.map((id) => {
          const c = q.data?.find((row) => row.id === id);
          return (
            <li key={id} className="truncate py-2">{c ? (
              <Link className="font-medium text-foreground hover:underline" to={prefix + "/contatti/" + id}>
                {[c.first_name, c.last_name].filter(Boolean).join(" ") || c.company_name || t("Senza nome")}{c.city && <span className="font-normal text-muted-foreground"> · {c.city}</span>}
              </Link>
            ) : <span className="text-muted-foreground">{t("Contatto non disponibile")}</span>}</li>
          );
        })}</ul>
      )}
      {ids.length > 10 && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <Button variant="outline" size="sm" disabled={!da} onClick={() => pagina(da - 10)}>{t("Precedenti")}</Button>
          <span className="tabular-nums">{t("{da}–{a} di {totale}", { da: da + 1, a: da + lotto.length, totale: ids.length })}</span>
          <Button variant="outline" size="sm" disabled={da + 10 >= ids.length} onClick={() => pagina(da + 10)}>{t("Successivi")}</Button>
        </div>
      )}
    </section>
  );
}

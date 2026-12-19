import { useQuery, useQueryClient } from "@tanstack/react-query";
import { OpportunityDetailDialog } from "@/components/opportunities/OpportunityDetailDialog";
import { useAuth } from "@/contexts/AuthContext";
import { enrichPage } from "@/hooks/useOpportunitiesData";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function SchedaReport({azienda,id,chiudi}:{azienda:string;id:string;chiudi:()=>void}) {
  const t=useT();
  const client=useQueryClient();
  const {user,effectiveCompany,viewAsUserId,role}=useAuth();
  const p=usePermissions();
  const abilitato=!!user && effectiveCompany?.id===azienda && !p.isLoading && !p.loadError && p.canViewMarketingOpportunities && p.canViewMarketingContacts;
  const query=useQuery({
    queryKey:["scheda-report",azienda,id,user?.id,role,viewAsUserId],
    enabled:abilitato, gcTime:0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("marketing_opportunities")
        .select("*, marketing_contacts(id, first_name, last_name, email, phone, city, address, province, region, postal_code, source, company_name, tags, last_activity_at, created_at)")
        .eq("company_id",azienda).eq("id",id).eq("status","open").is("deleted_at",null).maybeSingle();
      if(error) throw error;
      if(!data) return null;
      const [row]=await enrichPage([data],azienda);
      return row ?? null;
    }
  });
  function close() {
    chiudi();
    for(const key of ["sales-os","report-primo-contatto","pipeline-oggi","vendor-kpi","vendor-integration-health","commercial-performance-report","callcenter-kpi","callcenter-lead-handling","ads-callcenter-report","ads-sales-report"]) {
      void client.invalidateQueries({queryKey:[key],predicate:q=>q.queryKey.includes(azienda)});
    }
  }
  if(query.isLoading) return <p role="status">{t("Caricamento trattativa…")}</p>;
  if(!abilitato || !query.data || query.isError) return <p role="alert">{t("Trattativa chiusa o non disponibile.")} <button className="underline" onClick={close}>{t("Aggiorna elenco")}</button></p>;
  return <OpportunityDetailDialog opportunity={query.data} open onOpenChange={open=>{if(!open)close();}} stages={[]} canEdit={!p.solaLettura && p.canEditMarketingOpportunities}/>;
}

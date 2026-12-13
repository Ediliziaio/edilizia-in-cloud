import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { leggiCruscotto, type FiltriCruscotto } from '@/lib/programmazione/cruscotto';

export function useCruscottoProgrammazione(companyId:string|null,dal:string,al:string,filtri:FiltriCruscotto={}) {
  const {user}=useAuth();
  return useQuery({
    queryKey:['programmazione','cruscotto',companyId,user?.id,dal,al,filtri],
    enabled:!!companyId&&!!user?.id,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('programmazione_cruscotto' as never,{p_company_id:companyId,p_dal:dal,p_al:al,p_filtri:filtri} as never);
      if(error)throw error;
      return leggiCruscotto(data);
    },
    // Mantiene la tabella durante un cambio filtro, mai fra utenti o aziende.
    placeholderData:(previous,query)=>query?.queryKey[2]===companyId&&query?.queryKey[3]===user?.id?previous:undefined,
    staleTime:30_000,retry:false,
  });
}

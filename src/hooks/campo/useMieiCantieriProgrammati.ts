import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { oggiRoma } from '@/hooks/useOperai';
import { dataCivileValida } from '@/lib/programmazione/assegnazioni';
import { spostaGiorno } from '@/lib/programmazione/giornata';

import type { VistaMieiCantieri } from '@/lib/programmazione/linkCampo';
export { visteMieiCantieri, type VistaMieiCantieri } from '@/lib/programmazione/linkCampo';
export const schemaMieiCantieri=z.object({cantieri:z.array(z.object({id:z.string().uuid(),codice:z.string().nullable(),titolo:z.string(),indirizzo:z.string().nullable(),accessibile_oggi:z.boolean(),giorni:z.array(z.string()),origini:z.array(z.string()),oggi:z.boolean(),domani:z.boolean(),prossimi:z.boolean(),in_ritardo:z.boolean(),sovrapposizione:z.boolean()})).max(200),totale:z.number(),conteggi:z.object({oggi:z.number(),domani:z.number(),prossimi:z.number(),assegnati:z.number(),attenzione:z.number()}),offset:z.number(),limite:z.number()});
export function useMieiCantieriProgrammati(vista:VistaMieiCantieri,offset=0,giornoRichiesto?:string) {
  const {user,profile,effectiveCompany}=useAuth();
  const company=effectiveCompany?.id??profile?.company_id;
  const dataEsplicita=!!giornoRichiesto&&dataCivileValida(giornoRichiesto);
  const dal=dataEsplicita?giornoRichiesto:oggiRoma();
  const al=dataEsplicita?giornoRichiesto:spostaGiorno(dal,30);
  return useQuery({
    queryKey:['campo','miei-cantieri-periodo',company,user?.id,dal,al,vista,offset],
    enabled:!!user?.id&&!!company,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('programmazione_miei_cantieri_periodo' as never,{p_dal:dal,p_al:al,p_filtro:vista,p_offset:offset,p_limite:50} as never);
      if(error){
        // Solo endpoint nuovo assente: una dipendenza interna guasta deve restare visibile.
        const messaggio=error.message??'';
        const endpointAssente=error.code==='PGRST202'&&/could not find the function\s+(?:public\.)?programmazione_miei_cantieri_periodo\s*\(/i.test(messaggio)
          ||error.code==='42883'&&/function\s+(?:public\.)?programmazione_miei_cantieri_periodo\s*\([^\n)]*\)\s+does not exist/i.test(messaggio);
        if(endpointAssente)return null;
        throw error;
      }
      return schemaMieiCantieri.parse(data);
    },
    staleTime:60_000,retry:false,
  });
}

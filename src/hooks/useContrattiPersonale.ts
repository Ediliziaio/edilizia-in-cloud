import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {getCachedTokens} from "@/contexts/AuthContext";
import { aggiornaPresenze } from "@/lib/personale/aggiornaPresenze";
import {withClientTimeout} from "@/lib/query-timeout";
export interface ConfigurazioneContratto {id:string;company_id:string;profilo_id:string|null;revisione:number;valido_dal:string;dati:{ccnl:string;versioneCcnl:string;qualifica:"operaio"|"impiegato";livello:string;integrativoTerritoriale:string|null;minutiSettimana:number[];eccezioni:Record<string,number>};created_at:string;created_by:string}
async function richiesta(company:string,profile:string|null,body?:object){
 let token=getCachedTokens().accessToken;if(!token){const result=await supabase.auth.getSession();token=result.data.session?.access_token??null;}if(!token)throw new Error('Accedi per consultare i contratti');
 const result=await fetch(`/api/locale/personale-contratti?azienda=${encodeURIComponent(company)}${profile?'&profilo='+encodeURIComponent(profile):''}`,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000),cache:'no-store'});
 const data=await result.json();if(!result.ok)throw new Error(data.errore??'Contratti non disponibili');return data;
}
export function useContrattiPersonale(company:string,profile:string|null){
 const client=useQueryClient(),key=['hr-contratti-configurati',company,profile];
 const query=useQuery({queryKey:key,enabled:!!company,queryFn:async()=>{
  if((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true"))return await richiesta(company,profile) as ConfigurazioneContratto[];
  let q=supabase.from('hr_contratti_configurati' as never).select('*').eq('company_id',company).order('revisione',{ascending:false});
  q=profile?q.or(`profilo_id.is.null,profilo_id.eq.${profile}`):q.is('profilo_id',null);
  const {data,error}=await withClientTimeout(Promise.resolve(q),'Configurazioni contrattuali',12000);if(error)throw error;return data as unknown as ConfigurazioneContratto[];
 },retry:false,staleTime:30000});
 const salva=useMutation({mutationFn:async(input:{dal:string;dati:ConfigurazioneContratto['dati'];attesa:number;richiesta:string})=>{
  if((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true"))return richiesta(company,profile,input);
  const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,body:object)=>PromiseLike<{data:unknown;error:{message:string}|null}>;
  const {data,error}=await rpc('hr_salva_configurazione_contratto',{p_company:company,p_profilo:profile,p_dal:input.dal,p_dati:input.dati,p_attesa:input.attesa,p_richiesta:input.richiesta});if(error)throw new Error(error.message);return data;
 },onSuccess:async()=>{await Promise.all([client.invalidateQueries({queryKey:['hr-contratti-configurati',company]}),client.invalidateQueries({queryKey:['hr-registro-personale',company]}),aggiornaPresenze(client)]);}});
 return {...query,salva};
}

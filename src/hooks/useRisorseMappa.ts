import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import type {Intervento} from "@/lib/programmazione/giornata";
export interface NomePersonaMappa {id:string;nome:string;cognome:string;user_id:string|null}
export interface NomeMezzoMappa {id:string;nome:string}
/** Only names for current, authorized plan IDs; never falls back to the planner's legacy cache. */
export function useRisorseMappa(companyId:string|null,interventi:Intervento[],actorScope:string,consentiPersone:boolean,consentiMezzi:boolean){
 const personaIds=[...new Set(interventi.flatMap(i=>i.persone))].sort();
 const mezzoIds=[...new Set(interventi.flatMap(i=>i.mezzi))].sort();
 const persone=useQuery({queryKey:["programmazione","mappa-nomi-persone",companyId,actorScope,personaIds],enabled:!!companyId&&consentiPersone&&personaIds.length>0,gcTime:0,staleTime:0,retry:false,
  queryFn:async({signal})=>{
   const {data,error}=await supabase.from("hr_profili").select("id,nome,cognome,user_id").eq("company_id",companyId!).in("id",personaIds.slice(0,200)).limit(200).setHeader("x-azienda-scheda",companyId!).abortSignal(signal);
   if(error)throw error;signal.throwIfAborted();
   if(!Array.isArray(data)||data.some(p=>typeof p.id!=="string"||typeof p.nome!=="string"||typeof p.cognome!=="string"))throw new Error("Nomi delle risorse non verificabili");
   return (data as NomePersonaMappa[]).filter(row=>personaIds.includes(row.id));
  }});
 const mezzi=useQuery({queryKey:["programmazione","mappa-nomi-mezzi",companyId,actorScope,mezzoIds],enabled:!!companyId&&consentiMezzi&&mezzoIds.length>0,gcTime:0,staleTime:0,retry:false,
  queryFn:async({signal})=>{
   const {data,error}=await supabase.from("mezzi").select("id,nome").eq("company_id",companyId!).in("id",mezzoIds.slice(0,200)).limit(200).setHeader("x-azienda-scheda",companyId!).abortSignal(signal);
   if(error)throw error;signal.throwIfAborted();
   if(!Array.isArray(data)||data.some(p=>typeof p.id!=="string"||typeof p.nome!=="string"))throw new Error("Nomi dei mezzi non verificabili");
   return (data as NomeMezzoMappa[]).filter(row=>mezzoIds.includes(row.id));
  }});
 const personePronte=consentiPersone&&(personaIds.length===0||!persone.isPending&&!persone.isFetching&&!persone.isError);
 const mezziPronti=consentiMezzi&&(mezzoIds.length===0||!mezzi.isPending&&!mezzi.isFetching&&!mezzi.isError);
 return{persone:personePronte?persone.data??[]:[],mezzi:mezziPronti?mezzi.data??[]:[],personePronte,mezziPronti,
  personeErrore:persone.isError,parziale:personaIds.length>200||mezzoIds.length>200||(personePronte&&(persone.data?.length??0)<personaIds.length)||(mezziPronti&&(mezzi.data?.length??0)<mezzoIds.length)};
}

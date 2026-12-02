import {useEffect,useRef} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/contexts/AuthContext';
import {useFeatureFlags} from '@/hooks/useFeatureFlags';
import {COMMERCIAL_ACTIONS,DENIED_COMMERCIAL_CAPABILITIES,LEGACY_COMMERCIAL_CAPABILITIES,isCommercialFunctionMissing,isCommercialQuery,normalizeCommercialCapabilities,type CommercialAction,type CommercialCapabilities,type CommercialPolicy,type CommercialResourceType} from '@/lib/commercial/access';
export const COMMERCIAL_REVOKED_EVENT='eic:commercial-access-revoked';
import {commercialRpc} from '@/lib/commercial/api';
export {commercialRpc} from '@/lib/commercial/api';
export function useCommercialCapabilities(companyId:string|undefined,resourceType:CommercialResourceType,resourceIds:readonly string[]) {
 const {user}=useAuth();const flags=useFeatureFlags();const advanced=flags.isFeatureEnabled('crm_advanced_access');
 const ids=[...new Set(resourceIds)].filter(Boolean).sort();
 const query=useQuery({queryKey:['commercial-capabilities',companyId,user?.id,resourceType,ids,advanced],enabled:!!companyId&&!!user?.id&&ids.length>0,staleTime:0,retry:false,queryFn:async()=>{
  try {return {legacy:false,data:await commercialRpc<unknown>('commercial_capabilities',{p_company_id:companyId,p_resource_type:resourceType,p_resource_ids:ids})};}
  catch(error){if(!advanced&&isCommercialFunctionMissing(error)){const resolved=await commercialRpc<{feature_key:string;is_enabled:boolean}[]>('resolve_company_features',{p_company_id:companyId});if(!resolved.some(flag=>flag.feature_key==='crm_advanced_access'&&flag.is_enabled))return {legacy:true,data:null};}throw error;}
 }});
 const capabilities=(id:string):CommercialCapabilities=>{
  if(query.data?.legacy)return {...LEGACY_COMMERCIAL_CAPABILITIES};
  const raw=query.data?.data;const data=raw&&typeof raw==='object'&&!Array.isArray(raw)&&'resources' in raw?(raw as {resources:unknown}).resources:raw;let row:unknown;
  if(Array.isArray(data))row=data.find(x=>x&&typeof x==='object'&&((x as Record<string,unknown>).resource_id===id||(x as Record<string,unknown>).id===id));
  else if(data&&typeof data==='object')row=(data as Record<string,unknown>)[id];
  return normalizeCommercialCapabilities(row);
 };
 return {...query,capabilities,can:(id:string,action:CommercialAction)=>capabilities(id)[action],legacy:query.data?.legacy===true};
}
export function useCommercialResourceConfig(companyId:string|undefined,type:CommercialResourceType,id:string|undefined,enabled=true){return useQuery({queryKey:['commercial-config',companyId,type,id],enabled:enabled&&!!companyId&&!!id,retry:false,queryFn:()=>commercialRpc<CommercialPolicy>('commercial_resource_config',{p_company_id:companyId,p_resource_type:type,p_resource_id:id})});}
export function useSaveCommercialResource(companyId:string|undefined,type:CommercialResourceType,id:string|undefined){const cache=useQueryClient();return useMutation({mutationFn:(config:CommercialPolicy)=>commercialRpc<CommercialPolicy>('commercial_save_resource_access',{p_company_id:companyId,p_resource_type:type,p_resource_id:id,p_config:config}),onSuccess:async()=>{await cache.invalidateQueries({predicate:q=>isCommercialQuery(q.queryKey)});window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));}});}
export function useCommercialDecision(companyId:string|undefined,type:CommercialResourceType,id:string|undefined,subjectId:string|undefined,action:CommercialAction){return useQuery({queryKey:['commercial-decision',companyId,type,id,subjectId,action],enabled:!!companyId&&!!id&&!!subjectId,retry:false,queryFn:()=>commercialRpc<{allowed:boolean;reason:string}>('commercial_resource_decision',{p_company_id:companyId,p_resource_type:type,p_resource_id:id,p_action:action,p_subject_id:subjectId})});}
export function useCommercialAccessRevision(companyId:string|undefined){
 const cache=useQueryClient();const {user}=useAuth();const revision=useRef<string|null>(null);
 useEffect(()=>{revision.current=null;if(!companyId||!user?.id)return;let closed=false;
  const revoke=()=>{if(closed)return;window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));void cache.cancelQueries({predicate:q=>isCommercialQuery(q.queryKey)}).then(()=>{if(!closed)cache.removeQueries({predicate:q=>isCommercialQuery(q.queryKey)});});};
  const channel=supabase.channel(`commercial-revision:${companyId}:${user.id}:${crypto.randomUUID()}`).on('postgres_changes',{event:'*',schema:'public',table:'commercial_access_revisions',filter:`company_id=eq.${companyId}`},payload=>{const row=payload.new as Record<string,unknown>;const next=JSON.stringify(row);if(revision.current!==next){revision.current=next;revoke();}}).subscribe();
  return()=>{closed=true;void supabase.removeChannel(channel);};
 },[companyId,user?.id,cache]);
}
export function useCommercialRevocationReset(companyId:string|undefined,reset:()=>void){useEffect(()=>{const listener=(event:Event)=>{const detail=(event as CustomEvent<{companyId?:string}>).detail;if(!detail?.companyId||detail.companyId===companyId)reset();};window.addEventListener(COMMERCIAL_REVOKED_EVENT,listener);return()=>window.removeEventListener(COMMERCIAL_REVOKED_EVENT,listener);},[companyId,reset]);}
export const commercialActions=COMMERCIAL_ACTIONS;
export const commercialDenied=DENIED_COMMERCIAL_CAPABILITIES;

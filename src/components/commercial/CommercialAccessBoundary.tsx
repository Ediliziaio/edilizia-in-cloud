import { CommercialAccessVisibility } from "@/lib/commercial/visibilityContext";
import {removeIdentityQueryCache} from '@/lib/queryPersister';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useLocation} from 'react-router-dom';
import {useAuth} from '@/contexts/AuthContext';
import {useFeatureFlags} from '@/hooks/useFeatureFlags';
import {supabase} from '@/integrations/supabase/client';
import {COMMERCIAL_REVOKED_EVENT} from '@/hooks/useCommercialAccess';
import {commercialRpc} from '@/lib/commercial/api';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {Button} from '@/components/ui/button';
// A private opportunity can have descendants on every company module.
const COMMERCIAL_PATH=/^\/azienda(?:\/|$)/;
// La purga della cache persistita serve UNA volta per revisione: senza memoria fra una
// ricarica e l'altra ripartiva a ogni F5 (seenRevision e' un ref), cancellando IndexedDB
// e tutte le query in corso mentre l'utente guardava «Verifica autorizzazioni…».
// Una sola chiave: l'ULTIMA identita' + revisione per cui la cache e' stata ripulita. Se
// cambia l'utente, l'azienda o la revisione non corrisponde, si ripulisce — anche dopo un
// rimontaggio, quando il ref e' gia' tornato vuoto.
// La versione precedente poteva registrare la pulizia prima della sua conclusione.
const CHIAVE_PURGA='eic-commercial-purga-v2';
const improntaPurga=(userId:string|undefined,companyId:string|undefined,revision:number)=>`${userId??''}:${companyId??''}:${revision}`;
function purgaGiaFatta(impronta:string):boolean{
 try{return window.localStorage.getItem(CHIAVE_PURGA)===impronta;}catch{return false;}
}
function ricordaPurga(impronta:string){
 try{window.localStorage.setItem(CHIAVE_PURGA,impronta);}catch{/* niente memoria: si ripulisce di nuovo, come prima */}
}
function dimenticaPurga(){
 try{window.localStorage.removeItem(CHIAVE_PURGA);}catch{/* senza memoria il prossimo accesso ripete la pulizia */}
}
export function CommercialAccessBoundary({children}:{children:ReactNode}){
 const t=useT();const {effectiveCompany,user}=useAuth();const companyId=effectiveCompany?.id;const flags=useFeatureFlags();const advanced=flags.isFeatureEnabled('crm_advanced_access');const cache=useQueryClient();const location=useLocation();const relevant=COMMERCIAL_PATH.test(location.pathname);
 const identityKey=`${companyId??''}:${user?.id??''}`;const activeIdentity=useRef(identityKey);useLayoutEffect(()=>{activeIdentity.current=identityKey;},[identityKey]);
 const [acceptedIdentity,setAcceptedIdentity]=useState<string|null>(null);const [epoch,setEpoch]=useState(0);const [blocked,setBlocked]=useState(false);const [checking,setChecking]=useState(false);const seenRevision=useRef<{companyId:string;userId:string;revision:number}|null>(null);
 const schema=useQuery({queryKey:['commercial-revision-schema',companyId,user?.id,advanced],enabled:!!companyId&&!!user?.id,retry:false,staleTime:0,refetchInterval:30000,refetchOnWindowFocus:'always',queryFn:async()=>{
  const isCurrent=()=>activeIdentity.current===identityKey;const assertCurrent=()=>{if(!isCurrent())throw new DOMException('Stale commercial identity','AbortError');};
  const accept=()=>{assertCurrent();setAcceptedIdentity(identityKey);};
  try{
   const {data,error}=await supabase.from('commercial_access_revisions' as never).select('revision').eq('company_id',companyId!).maybeSingle();assertCurrent();
   if(error){if(!advanced&&['PGRST205','42P01'].includes(error.code)){const resolved=await commercialRpc<{feature_key:string;is_enabled:boolean}[]>('resolve_company_features',{p_company_id:companyId});assertCurrent();if(!resolved.some(flag=>flag.feature_key==='crm_advanced_access'&&flag.is_enabled)){accept();return {supported:false,revision:0};}}throw error;}
   const previous=seenRevision.current;const sameIdentity=previous?.companyId===companyId&&previous?.userId===user?.id;
   if(!data&&sameIdentity&&previous.revision>0)throw new Error('Membership or revision unavailable');
   const revision=Number((data as {revision?:number}|null)?.revision??0);
   const changedIdentity=!!previous&&!sameIdentity;
   // A previous deployment may have persisted private descendants under unknown
   // keys. Remove every cached row before allowing the first protected render.
   // Una volta per revisione: la memoria sta in localStorage, non in un ref, altrimenti
   // ogni ricarica della pagina rifaceva la purga da capo.
   const impronta=improntaPurga(user?.id,companyId,revision);
   if(changedIdentity||(!previous&&revision>0&&!purgaGiaFatta(impronta))){
    dimenticaPurga();
    await cache.cancelQueries({predicate:q=>q.queryKey[0]!=='commercial-revision-schema'});assertCurrent();
    const cancellata=await removeIdentityQueryCache(user?.id??null);assertCurrent();
    cache.removeQueries({predicate:q=>q.queryKey[0]!=='commercial-revision-schema'});
    if(cancellata)ricordaPurga(impronta);
    setBlocked(false);setChecking(false);
   }else if(sameIdentity&&previous.revision!==revision){dimenticaPurga();window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));}
   assertCurrent();seenRevision.current={companyId:companyId!,userId:user!.id,revision};accept();
   return {supported:true,revision};
  }catch(error){if(isCurrent())window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));throw error;}
 }});
 useEffect(()=>{
  if(!companyId||!user?.id||!schema.data?.supported)return;let closed=false;let purging=false;const isCurrent=()=>!closed&&activeIdentity.current===identityKey;
  const verify=()=>cache.fetchQuery<{supported:boolean;revision:number}>({queryKey:['commercial-revision-schema',companyId,user.id,advanced],staleTime:0});
  const purge=()=>{if(!isCurrent()||purging)return;purging=true;setBlocked(true);dimenticaPurga();const cancellazione=removeIdentityQueryCache(user.id);
   void cache.cancelQueries({predicate:q=>q.queryKey[0]!=='commercial-revision-schema'}).then(async()=>{
    if(!isCurrent())return;cache.removeQueries({predicate:q=>q.queryKey[0]!=='commercial-revision-schema'});setEpoch(e=>e+1);
    const cancellata=await cancellazione;if(!isCurrent())return;
    void verify().then(result=>{purging=false;if(isCurrent()){if(cancellata&&result.supported)ricordaPurga(improntaPurga(user.id,companyId,result.revision));setBlocked(false);}},()=>{purging=false;/* Keep sensitive views closed until a successful retry. */});
   });
  };
  const onRevoke=(event:Event)=>{if((event as CustomEvent<{companyId?:string}>).detail?.companyId===companyId)purge();};
  const onFocus=()=>{if(document.visibilityState==='hidden'||!isCurrent())return;setChecking(true);void verify().then(()=>{if(isCurrent())setChecking(false);},()=>{purge();if(isCurrent())setChecking(false);});};
  // Un canale realtime che cade non e' una revoca: un blip di rete chiudeva tutta l'area
  // /azienda e svuotava la cache. La si conferma riverificando; se la verifica non riesce
  // si chiude la vista, esattamente come per ogni altro errore di verifica.
  const onChannelLost=()=>{if(!isCurrent())return;void verify().then(()=>{},()=>{purge();});};
  window.addEventListener(COMMERCIAL_REVOKED_EVENT,onRevoke);window.addEventListener('focus',onFocus);
  const channel=supabase.channel(`commercial-revocation:${companyId}:${user.id}:${crypto.randomUUID()}`).on('postgres_changes',{event:'*',schema:'public',table:'commercial_access_revisions',filter:`company_id=eq.${companyId}`},purge).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED')onChannelLost();});
  return()=>{closed=true;window.removeEventListener(COMMERCIAL_REVOKED_EVENT,onRevoke);window.removeEventListener('focus',onFocus);void supabase.removeChannel(channel);};
 },[companyId,user?.id,schema.data?.supported,cache,advanced,identityKey]);
 const status=schema.isError?<section role="alert" className="mx-auto mt-10 max-w-sm space-y-3 rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground shadow-sm"><p>{t('Impossibile verificare le autorizzazioni. Riprova.')}</p><Button type="button" onClick={()=>void schema.refetch().then(result=>{if(!result.isError){setBlocked(false);setChecking(false);}})}>{t('Riprova')}</Button></section>:<div role="status" aria-label={t('Caricamento...')} className="space-y-4 p-6"><div className="h-8 w-48 animate-pulse rounded bg-muted"/><div className="h-32 animate-pulse rounded-xl bg-muted"/><div className="h-64 animate-pulse rounded-xl bg-muted"/></div>;
 if(relevant&&(schema.isError||schema.isPending||blocked||acceptedIdentity!==identityKey))return status;
 // A focus check conceals and disables the mounted view. Unchanged permissions
 // preserve drafts; a real revocation or verification error unmounts and purges it.
 return <CommercialAccessVisibility.Provider value={relevant&&checking}>{relevant&&checking&&status}<div key={`${companyId}:${user?.id}:${epoch}`} ref={node=>{if(node)node.inert=relevant&&checking;}} aria-hidden={relevant&&checking?true:undefined} hidden={relevant&&checking} style={{display:relevant&&checking?'none':'contents'}}>{children}</div></CommercialAccessVisibility.Provider>;
}

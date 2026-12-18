import {commercialRevisionNumber,isOtherStaffPermissionRevision,isAcceptedCommercialRevision,type CommercialRevisionRow} from '@/lib/commercial/revision';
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
// Al ritorno sulla finestra il controllo gira in sottofondo, altrimenti il primo clic si perde.
// Oltre questo limite l'accesso non e' verificabile: la pagina si blocca finche' il server risponde.
const ATTESA_VERIFICA_MS=2000;
export function CommercialAccessBoundary({children}:{children:ReactNode}){
 const t=useT();const {effectiveCompany,user}=useAuth();const companyId=effectiveCompany?.id;const flags=useFeatureFlags();const advanced=flags.isFeatureEnabled('crm_advanced_access');const cache=useQueryClient();const location=useLocation();const relevant=COMMERCIAL_PATH.test(location.pathname);
 const identityKey=`${companyId??''}:${user?.id??''}`;const activeIdentity=useRef(identityKey);useLayoutEffect(()=>{activeIdentity.current=identityKey;},[identityKey]);
 const completedVerifications=useRef(0);const recovery=useRef<{identity:string;busy:boolean;after:number}|null>(null);
 const [acceptedIdentity,setAcceptedIdentity]=useState<string|null>(null);const [epoch,setEpoch]=useState(0);const [blocked,setBlocked]=useState(false);const [checking,setChecking]=useState(false);const seenRevision=useRef<{companyId:string;userId:string;revision:number}|null>(null);
 const schema=useQuery({queryKey:['commercial-revision-schema',companyId,user?.id,advanced],enabled:!!companyId&&!!user?.id,retry:false,staleTime:0,refetchInterval:30000,refetchOnWindowFocus:'always',queryFn:async({signal})=>{
  const isCurrent=()=>activeIdentity.current===identityKey&&!signal.aborted;const assertCurrent=()=>{if(!isCurrent())throw new DOMException('Stale commercial identity','AbortError');};
  const accept=()=>{assertCurrent();completedVerifications.current++;setAcceptedIdentity(identityKey);};
  try{
   const {data,error}=await supabase.from('commercial_access_revisions' as never).select('*').eq('company_id',companyId!).abortSignal(signal).maybeSingle();assertCurrent();
   if(error){if(!advanced&&['PGRST205','42P01'].includes(error.code)){const resolved=await commercialRpc<{feature_key:string;is_enabled:boolean}[]>('resolve_company_features',{p_company_id:companyId});assertCurrent();if(!resolved.some(flag=>flag.feature_key==='crm_advanced_access'&&flag.is_enabled)){accept();return {supported:false,revision:0};}}throw error;}
   const previous=seenRevision.current;const sameIdentity=previous?.companyId===companyId&&previous?.userId===user?.id;
   if(!data&&sameIdentity&&previous.revision>0)throw new Error('Membership or revision unavailable');
   // Selecting all columns also supports old servers without optional scope metadata.
   const row=data as CommercialRevisionRow|null;const revision=data?commercialRevisionNumber(row?.revision):0;
   if(revision===null)throw new Error('Invalid commercial revision');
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
   }else if(sameIdentity&&previous.revision!==revision){
    if(isOtherStaffPermissionRevision(row,previous,companyId,user?.id)){
     // Carry forward only a previously confirmed disk marker; failed deletions stay untrusted.
     if(purgaGiaFatta(improntaPurga(user?.id,companyId,previous.revision)))ricordaPurga(impronta);
    }else{dimenticaPurga();window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));}
   }
   assertCurrent();seenRevision.current={companyId:companyId!,userId:user!.id,revision};accept();
   return {supported:true,revision};
  }catch(error){if(isCurrent())window.dispatchEvent(new CustomEvent(COMMERCIAL_REVOKED_EVENT,{detail:{companyId}}));throw error;}
 }});
 useEffect(()=>{
  if(!companyId||!user?.id||!schema.data?.supported)return;let closed=false;let purging=false;let attesa:number|undefined;let revisionEvents=0;const isCurrent=()=>!closed&&activeIdentity.current===identityKey;
  const verify=async()=>{
   // If another event arrives during a read, confirm a snapshot started after it.
   for(;;){const generation=revisionEvents;const result=await cache.fetchQuery<{supported:boolean;revision:number}>({queryKey:['commercial-revision-schema',companyId,user.id,advanced],staleTime:0});if(!isCurrent()||generation===revisionEvents)return result;}
  };
  const purge=()=>{if(!isCurrent()||purging)return;purging=true;recovery.current={identity:identityKey,busy:true,after:completedVerifications.current};setBlocked(true);dimenticaPurga();const cancellazione=removeIdentityQueryCache(user.id);
   // Abort an older revision read too: its snapshot must not reopen an own/global revocation.
   void cache.cancelQueries().then(async()=>{
    if(!isCurrent())return;cache.removeQueries({predicate:q=>q.queryKey[0]!=='commercial-revision-schema'});setEpoch(e=>e+1);
    const cancellata=await cancellazione;if(!isCurrent())return;
    void verify().then(result=>{purging=false;if(isCurrent()){if(cancellata&&result.supported)ricordaPurga(improntaPurga(user.id,companyId,result.revision));recovery.current=null;setBlocked(false);}},()=>{purging=false;if(isCurrent())recovery.current={identity:identityKey,busy:false,after:completedVerifications.current};});
   });
  };
  const onRevoke=(event:Event)=>{if((event as CustomEvent<{companyId?:string}>).detail?.companyId===companyId)purge();};
  const onFocus=()=>{if(document.visibilityState==='hidden'||!isCurrent())return;
   // Un nuovo focus non rinvia il limite gia' in corso.
   attesa??=window.setTimeout(()=>{if(isCurrent())setChecking(true);},ATTESA_VERIFICA_MS);
   const fine=()=>{window.clearTimeout(attesa);attesa=undefined;if(isCurrent())setChecking(false);};
   void verify().then(fine,()=>{purge();fine();});
  };
  // Un canale realtime che cade non e' una revoca: un blip di rete chiudeva tutta l'area
  // /azienda e svuotava la cache. La si conferma riverificando; se la verifica non riesce
  // si chiude la vista, esattamente come per ogni altro errore di verifica.
  const onRevision=(payload:{new:unknown})=>{
   if(!isCurrent())return;revisionEvents++;const row=payload.new as CommercialRevisionRow|null;const previous=seenRevision.current;
   if(isOtherStaffPermissionRevision(row,previous,companyId,user.id)||isAcceptedCommercialRevision(row,previous,companyId,user.id)){
    setChecking(true);void verify().then(()=>{if(isCurrent())setChecking(false);},()=>{purge();if(isCurrent())setChecking(false);});
   }else purge();
  };
  const onChannelLost=()=>{if(!isCurrent())return;void verify().then(()=>{},()=>{purge();});};
  window.addEventListener(COMMERCIAL_REVOKED_EVENT,onRevoke);window.addEventListener('focus',onFocus);
  const channel=supabase.channel(`commercial-revocation:${companyId}:${user.id}:${crypto.randomUUID()}`).on('postgres_changes',{event:'*',schema:'public',table:'commercial_access_revisions',filter:`company_id=eq.${companyId}`},onRevision).subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED')onChannelLost();});
  return()=>{closed=true;window.clearTimeout(attesa);window.removeEventListener(COMMERCIAL_REVOKED_EVENT,onRevoke);window.removeEventListener('focus',onFocus);void supabase.removeChannel(channel);};
 },[companyId,user?.id,schema.data?.supported,cache,advanced,identityKey]);
 useEffect(()=>{
  // A later poll/focus read may recover a failed purge verification. Never reopen
  // from cached success, or while a newer revocation is still being processed.
  const pending=recovery.current;
  if(blocked&&acceptedIdentity===identityKey&&schema.isSuccess&&!schema.isFetching&&pending?.identity===identityKey&&!pending.busy&&completedVerifications.current>pending.after){
   recovery.current=null;setBlocked(false);setChecking(false);
  }
 },[blocked,acceptedIdentity,identityKey,schema.isSuccess,schema.isFetching,schema.dataUpdatedAt]);
 const status=schema.isError?<section role="alert" className="mx-auto mt-10 max-w-sm space-y-3 rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground shadow-sm"><p>{t('Impossibile verificare le autorizzazioni. Riprova.')}</p><Button type="button" onClick={()=>void schema.refetch().then(result=>{if(!result.isError){setBlocked(false);setChecking(false);}})}>{t('Riprova')}</Button></section>:<div role="status" aria-label={t('Caricamento...')} className="space-y-4 p-6"><div className="h-8 w-48 animate-pulse rounded bg-muted"/><div className="h-32 animate-pulse rounded-xl bg-muted"/><div className="h-64 animate-pulse rounded-xl bg-muted"/></div>;
 if(relevant&&(schema.isError||schema.isPending||blocked||acceptedIdentity!==identityKey))return status;
 // Al ritorno nella scheda la pagina già autorizzata resta utilizzabile; diventa
 // inerte solo se la verifica tarda o cambia una revisione. Non si azzerano contenuti, bozze o scroll. I portali
 // restano protetti; una revoca confermata o un errore chiude e ripulisce tutto.
 return <CommercialAccessVisibility.Provider value={relevant&&checking}><div key={`${companyId}:${user?.id}:${epoch}`} ref={node=>{if(node)node.inert=relevant&&checking;}} aria-busy={relevant&&checking?true:undefined} style={{display:'contents'}}>{children}</div></CommercialAccessVisibility.Provider>;
}

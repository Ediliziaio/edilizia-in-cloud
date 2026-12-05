import { salvaBozzaEmail,salvaFileBozza } from '@/lib/conversazioni/bozzaEmail';
import { segnalaBozza } from '@/lib/conversazioni/bozze';
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { companyWhatsappInboxAccess } from "@/lib/companyWhatsappInboxAccess";
import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { adapterAziendale } from '@/lib/conversazioni/adapterAziendale';
import { ConversazioniWorkspace } from './ConversazioniWorkspace';
import type { DocumentoConversazione, Interlocutore, MessaggioAziendale } from '@/lib/conversazioni/aziendali';
import type { ComposeContext } from '@/pages/azienda/email/components/EmailComposeDialog';
import { PartnerComposer } from './PartnerComposer';
import ConversazioneComposer from '@/pages/azienda/conversazioni/ConversazioneComposer';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { ArrowLeft,CheckCircle2,RotateCcw,UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
const EmailComposeDialog=lazy(()=>import('@/pages/azienda/email/components/EmailComposeDialog').then(m=>({default:m.EmailComposeDialog})));
export function ConversazioniAziendali({companyId,iniziale,documento,onScriviDocumento,soloFilo=false,onIndietro,onAggiornato}:{soloFilo?:boolean;onIndietro?:()=>void;onAggiornato?:()=>void;companyId:string;iniziale?:Interlocutore;documento?:DocumentoConversazione;onScriviDocumento?:()=>void}) {
 const t=useT();const {user}=useAuth();const navigate=useNavigate();const permissions=usePermissions();
 const wa=useCompanyWhatsappLocale(companyId,permissions.canViewCompanyWhatsappInbox&&!permissions.isLoading);
 const localAccess=companyWhatsappInboxAccess(companyId,wa.data,permissions);
 const adapter=useMemo(()=>adapterAziendale(companyId,localAccess.canRead),[companyId,localAccess.canRead]);
 const [compose,setCompose]=useState<ComposeContext|null>(null);const [advanced,setAdvanced]=useState<ComposeContext|null>(null);const [stato,setStato]=useState(iniziale?.stato??'aperta');const [assegnato,setAssegnato]=useState(iniziale?.assegnatoA??null);const [salvando,setSalvando]=useState(false);const [refresh,setRefresh]=useState(0);const [preparando,setPreparando]=useState(false);
 async function scrivi(p:Interlocutore,m?:MessaggioAziendale){
  if(p.whatsappLocale){navigate(`/azienda/chat?tab=conversazioni&provider=openwa&session=${encodeURIComponent(p.whatsappLocale.sessionId)}&chat=${encodeURIComponent(p.whatsappLocale.chatId)}`);return;}
  if(!m&&documento&&onScriviDocumento){onScriviDocumento();return;}
  if(!m){setCompose({mode:'new',initialTo:p.email?[p.email]:[],...(p.tipo==='fornitore'||p.tipo==='subappaltatore'?{interlocutore:{tipo:p.tipo,id:p.id}}:{}),storicoScheda:p.tipo==='cliente'||p.tipo==='contatto'});return;}
  setPreparando(true);
  try {
   const {data,error}=await supabase.from('email_inbox').select('id,thread_id,from_email,from_name,to_email,subject,received_at,raw_text,raw_html').eq('company_id',companyId).eq('id',m.id).single();
   if(error)throw error;
   setCompose({mode:'reply',source:data,...(p.tipo==='fornitore'||p.tipo==='subappaltatore'?{interlocutore:{tipo:p.tipo,id:p.id}}:{}),storicoScheda:p.tipo==='cliente'||p.tipo==='contatto'});
  }catch{toast.error(t('Non riesco ad aprire il messaggio originale. Riprova.'));}finally{setPreparando(false);}
 }
 async function apri(m:MessaggioAziendale){
  if(m.documento?.tipo==='oda'){navigate(`/azienda/ordini-acquisto/${m.documento.id}`);return;}
  if(m.documento?.tipo==='rdo'){navigate(`/azienda/richieste-offerta/${m.documento.id}`);return;}
  if(m.fonte==='email_inbox'){
   try {
    const {data,error}=await supabase.from('email_inbox').select('thread_id,from_email').eq('company_id',companyId).eq('id',m.id).single();
    if(error)throw error;
    navigate(data.thread_id?`/azienda/email?thread_id=${encodeURIComponent(data.thread_id)}`:`/azienda/email?customer_email=${encodeURIComponent(data.from_email??'')}`);
   }catch{toast.error(t('Il messaggio originale non è disponibile. Riprova.'));}
  }
 }

 async function aggiorna(patch:{stato?:'aperta'|'chiusa';assegnato_a?:string|null}){if(!iniziale)return;setSalvando(true);try{await adapter.aggiorna?.(iniziale,patch);if(patch.stato)setStato(patch.stato);if('assegnato_a'in patch)setAssegnato(patch.assegnato_a??null);onAggiornato?.();}catch{toast.error(t('Modifica non salvata. Riprova.'));}finally{setSalvando(false);}}
 const inviato=()=>{setCompose(null);setRefresh(n=>n+1);onAggiornato?.();};
 return <><div className="flex min-h-0 flex-1 flex-col"><ConversazioniWorkspace companyId={companyId} headerActions={soloFilo?<><Button size="sm" variant="ghost" onClick={onIndietro} className="md:hidden"><ArrowLeft className="mr-1 size-4"/>{t('Indietro')}</Button><Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={salvando||!user?.id} onClick={()=>void aggiorna({assegnato_a:assegnato===user?.id?null:user?.id})}><UserCheck className="mr-1 size-4"/>{assegnato===user?.id?t('Assegnata a te'):t('Assegna a me')}</Button><Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={salvando} onClick={()=>void aggiorna({stato:stato==='chiusa'?'aperta':'chiusa'})}>{stato==='chiusa'?<RotateCcw className="mr-1 size-4"/>:<CheckCircle2 className="mr-1 size-4"/>}{stato==='chiusa'?t('Riapri'):t('Chiudi')}</Button></>:undefined} key={`${companyId}:${localAccess.canRead}`} adapter={adapter} iniziale={iniziale} documento={documento} bloccaInterlocutore={!!documento||soloFilo} onScrivi={(p,m)=>void scrivi(p,m)} onApri={m=>void apri(m)} refreshKey={refresh} renderComposer={soloFilo?(p)=><Suspense fallback={<p role="status">{t('Apertura editor…')}</p>}>{p.tipo==='cliente'||p.tipo==='contatto'?<ConversazioneComposer key={`${p.tipo}:${p.id}`} entitaTipo={p.tipo} entitaId={p.id} email={p.email} telefono={p.telefono??null} onSent={inviato}/>:p.email?<PartnerComposer key={`${p.tipo}:${p.id}:${compose?.source?.id??'new'}:${refresh}`} companyId={companyId} persona={p} risposta={compose??undefined} onSent={inviato} onAvanzato={setAdvanced} onAnnullaRisposta={()=>setCompose(null)}/>:<p className="border-t bg-white p-3 text-sm text-slate-500">{t('Aggiungi un recapito nell’anagrafica per scrivere a questo interlocutore.')}</p>}</Suspense>:undefined}/></div>{preparando&&<p role="status" className="text-xs text-slate-500">{t('Apertura risposta…')}</p>}{(advanced||(compose&&!soloFilo))&&<Suspense fallback={<p role="status">{t('Apertura editor…')}</p>}><EmailComposeDialog open context={(advanced??compose)!} companyIdOverride={companyId} onDraftChange={advanced?.conversationDraftKey?snapshot=>{void salvaBozzaEmail(advanced.conversationDraftKey!,snapshot).catch(()=>toast.error(t('Non riesco a conservare la bozza sul dispositivo.')));}:undefined} onOpenChange={open=>{if(!open){if(advanced){setAdvanced(null);setRefresh(n=>n+1);}else setCompose(null);}}} onSent={()=>{if(iniziale){try{const key=advanced?.conversationDraftKey??`conv-draft:${user?.id}:${companyId}:${iniziale.tipo}:${iniziale.id}:${compose?.source?.id??'new'}`;sessionStorage.removeItem(key);void salvaFileBozza(key,[]).catch(()=>{});segnalaBozza();}catch{/* Optional storage. */}}setCompose(null);setAdvanced(null);setRefresh(n=>n+1);onAggiornato?.();}}/></Suspense>}</>;
}

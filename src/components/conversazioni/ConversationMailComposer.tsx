import { lazy,Suspense,useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PartnerComposer } from './PartnerComposer';
import type { Interlocutore } from '@/lib/conversazioni/aziendali';
import type { ComposeContext } from '@/pages/azienda/email/components/EmailComposeDialog';
import { salvaBozzaEmail,salvaFileBozza } from '@/lib/conversazioni/bozzaEmail';
import { segnalaBozza } from '@/lib/conversazioni/bozze';
import { toast } from 'sonner';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
const Editor=lazy(()=>import('@/pages/azienda/email/components/EmailComposeDialog').then(m=>({default:m.EmailComposeDialog})));
export function ConversationMailComposer({companyId,persona,onSent}:{companyId:string;persona:Interlocutore;onSent:()=>void}){
 const t=useT();const {user}=useAuth();const [advanced,setAdvanced]=useState<ComposeContext|null>(null),[revision,setRevision]=useState(0);
 const key=`conv-draft:${user?.id}:${companyId}:${persona.tipo}:${persona.id}:new`;
 const sent=()=>{try{sessionStorage.removeItem(key);segnalaBozza();}catch{/* Optional storage. */}void salvaFileBozza(key,[]).catch(()=>{});setAdvanced(null);setRevision(n=>n+1);onSent();};
 return <><PartnerComposer key={`${key}:${revision}`} companyId={companyId} persona={persona} onSent={sent} onAvanzato={setAdvanced} onAnnullaRisposta={()=>{}} hideChannelLabel/>{advanced&&<Suspense fallback={<p role="status">{t('Apertura editor…')}</p>}><Editor open companyIdOverride={companyId} context={advanced} onDraftChange={snapshot=>{void salvaBozzaEmail(key,snapshot).catch(()=>toast.error(t('Non riesco a conservare la bozza sul dispositivo.')));}} onOpenChange={open=>{if(!open){setAdvanced(null);setRevision(n=>n+1);}}} onSent={sent}/></Suspense>}</>;
}

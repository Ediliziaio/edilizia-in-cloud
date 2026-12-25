import { CommercialEmailReview,CommercialSmsReview } from "./CommercialEmailReview";
import { CommercialReplyReview } from "./CommercialReplyReview";
import { CommercialUserAccessMatrix } from "./CommercialUserAccessMatrix";
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {usePermissions} from '@/hooks/usePermissions';
import {useFeatureFlags} from '@/hooks/useFeatureFlags';
import {useCompanyStaffUsers} from '@/hooks/useCompanyStaffUsers';
import {commercialRpc,useCommercialDecision} from '@/hooks/useCommercialAccess';
import {COMMERCIAL_ACTIONS,COMMERCIAL_ACTION_LABELS,type CommercialAction,type CommercialResourceType} from '@/lib/commercial/access';
import {CommercialResourcePolicyEditor} from './CommercialResourcePolicyEditor';
import {Button} from '@/components/ui/button';
import {SezioneImpostazione} from '@/components/impostazioni/SezioneImpostazione';
import {ScelteNonLette} from '@/components/impostazioni/ScelteNonLette';
import {cn} from '@/lib/utils';
import {confermaNavigazioneImpostazioni} from '@/hooks/useSettingsDraftGuard';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
type Resource={resource_type:CommercialResourceType;resource_id:string;name:string};
const TYPES:Record<CommercialResourceType,string>={pipeline:'Pipeline',calendar:'Calendari',campaign:'Campagne',report:'Report',automation:'Automazioni'};
const REASONS:Record<string,string>={allowed:'Accesso consentito',admin:'Amministratore autorizzato',tenant_denied:'Azienda non autorizzata',module_denied:'Permesso operativo assente',resource_missing:'Risorsa non disponibile',legacy_pipeline_denied:'Limite pipeline dell’utente',explicit_deny:'Esclusione esplicita',not_included:'Utente o team non incluso',feature_disabled:'Funzionalità non attiva'};
export function CommercialAccessWorkspace({subjectId,showOperationalReviews=true}: {subjectId?:string;showOperationalReviews?:boolean}){
 const {effectiveCompany}=useAuth();const permissions=usePermissions();const flags=useFeatureFlags();
 if(!effectiveCompany?.id||!permissions.isAdmin)return null;
 if(!flags.isFeatureEnabled('crm_advanced_access'))return showOperationalReviews?<><CommercialEmailReview companyId={effectiveCompany.id}/><CommercialSmsReview companyId={effectiveCompany.id}/></>:<p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">Il controllo dettagliato sulle risorse commerciali non è attivo per questa azienda. Valgono i permessi impostati nelle attività.</p>;
 return <Workspace companyId={effectiveCompany.id} initialSubjectId={subjectId} showOperationalReviews={showOperationalReviews}/>;
}
function Workspace({companyId,initialSubjectId,showOperationalReviews}:{companyId:string;initialSubjectId?:string;showOperationalReviews:boolean}){
 const t=useT();const [type,setType]=useState<CommercialResourceType>('pipeline');const [selected,setSelected]=useState<Resource|null>(null);const [subject,setSubject]=useState(initialSubjectId??'');const [action,setAction]=useState<CommercialAction>('view');
 const staff=useCompanyStaffUsers(companyId);const inventory=useQuery({queryKey:['commercial-inventory',companyId],retry:false,queryFn:()=>commercialRpc<Resource[]>('commercial_resource_inventory',{p_company_id:companyId})});
 const preview=useCommercialDecision(companyId,selected?.resource_type??type,selected?.resource_id,subject,action);
 const elenco=(inventory.data??[]).filter(r=>r.resource_type===type);
 return <div className="mt-4 space-y-4">
  <SezioneImpostazione id="accessi-commerciali" titolo={t('Chi può vedere e fare cosa')} descrizione={t('Scegli una voce e decidi chi la vede e cosa può fare.')}>
   <div className="flex flex-wrap gap-1 px-4 py-2">{Object.entries(TYPES).map(([id,label])=><Button type="button" size="sm" key={id} variant={id===type?'secondary':'ghost'} aria-pressed={id===type} className="max-md:h-11" onClick={()=>{if(!confermaNavigazioneImpostazioni())return;setType(id as CommercialResourceType);setSelected(null);}}>{t(label)}</Button>)}</div>
   {inventory.isError?<ScelteNonLette onRiprova={()=>void inventory.refetch()}/>:<div className="grid gap-3 px-4 py-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)]">
    <div className="space-y-0.5">{elenco.map(resource=><button type="button" key={resource.resource_id} aria-pressed={selected?.resource_id===resource.resource_id} className={cn('block min-h-9 w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted max-md:min-h-11',selected?.resource_id===resource.resource_id&&'bg-muted font-medium')} onClick={()=>{if(resource.resource_id!==selected?.resource_id&&confermaNavigazioneImpostazioni())setSelected(resource);}}>{resource.name}</button>)}{!inventory.isPending&&!elenco.length&&<p className="text-sm text-muted-foreground">{t('Nessuna risorsa disponibile')}</p>}</div>
    {selected&&<div className="min-w-0"><CommercialResourcePolicyEditor key={`${selected.resource_type}:${selected.resource_id}`} companyId={companyId} resourceType={selected.resource_type} resourceId={selected.resource_id}/></div>}
   </div>}
   <details open={!!initialSubjectId||undefined}>
    <summary className="cursor-pointer px-4 py-3 text-sm font-medium max-md:min-h-11">{t('Controlla cosa può fare una persona')}</summary>
    <div className="space-y-3 px-4 pb-4 text-sm">
     <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1"><span>{t('Utente')}</span><select aria-label={t('Utente da verificare')} className="h-9 w-full rounded-md border bg-background px-2 max-md:h-11" value={subject} onChange={e=>setSubject(e.target.value)}><option value="">{t('Seleziona utente')}</option>{(staff.data??[]).map(u=><option key={u.id} value={u.id}>{[u.first_name,u.last_name].filter(Boolean).join(' ')||u.email||t('Senza nome')}</option>)}</select></label><label className="space-y-1"><span>{t('Operazione')}</span><select aria-label={t('Operazione da verificare')} className="h-9 w-full rounded-md border bg-background px-2 max-md:h-11" value={action} onChange={e=>setAction(e.target.value as CommercialAction)}>{COMMERCIAL_ACTIONS.map(a=><option key={a} value={a}>{t(COMMERCIAL_ACTION_LABELS[a])}</option>)}</select></label></div>
     <CommercialUserAccessMatrix companyId={companyId} subjectId={subject} type={type} resources={elenco} onInspect={(id,action)=>{if(id!==selected?.resource_id&&!confermaNavigazioneImpostazioni())return;setSelected(elenco.find(r=>r.resource_id===id)??null);setAction(action);}}/>
     {!subject?null:!selected?<p className="text-muted-foreground">{t('Seleziona una risorsa da verificare')}</p>:preview.isError?<p role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}</p>:preview.data?<p role="status" className={preview.data.allowed?'text-emerald-700 dark:text-emerald-400':'text-destructive'}><strong>{selected.name}: {t(preview.data.allowed?'Accesso consentito':'Accesso negato')}</strong> · {t(REASONS[preview.data.reason]??'Permesso operativo assente')}</p>:null}
    </div>
   </details>
  </SezioneImpostazione>
  {showOperationalReviews&&<><CommercialReplyReview companyId={companyId}/>
  <CommercialEmailReview companyId={companyId}/><CommercialSmsReview companyId={companyId}/></>}
 </div>;
}

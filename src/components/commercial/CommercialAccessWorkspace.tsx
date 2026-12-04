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
import {Card,CardContent,CardHeader,CardTitle} from '@/components/ui/card';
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
 return <Card className="my-5"><CardHeader><CardTitle>{t('Accesso alle risorse commerciali')}</CardTitle></CardHeader><CardContent className="space-y-5">
  <div className="flex flex-wrap gap-2">{Object.entries(TYPES).map(([id,label])=><Button type="button" key={id} variant={id===type?'default':'outline'} onClick={()=>{setType(id as CommercialResourceType);setSelected(null);}}>{t(label)}</Button>)}</div>
  {inventory.isError?<div role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}<Button type="button" variant="link" onClick={()=>void inventory.refetch()}>{t('Riprova')}</Button></div>:<div className="grid gap-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)]"><div className="space-y-2">{(inventory.data??[]).filter(r=>r.resource_type===type).map(resource=><Button type="button" key={resource.resource_id} variant={selected?.resource_id===resource.resource_id?'secondary':'outline'} className="h-auto min-h-11 w-full justify-start whitespace-normal text-left" onClick={()=>setSelected(resource)}>{resource.name}</Button>)}{!inventory.isPending&&!(inventory.data??[]).some(r=>r.resource_type===type)&&<p className="text-sm text-muted-foreground">{t('Nessuna risorsa disponibile')}</p>}</div><div className="min-w-0 space-y-4">{selected&&<><h3 className="font-medium">{selected.name}</h3><CommercialResourcePolicyEditor key={`${selected.resource_type}:${selected.resource_id}`} companyId={companyId} resourceType={selected.resource_type} resourceId={selected.resource_id}/></>}</div></div>}
  <section className="space-y-3 rounded border p-4"><h3 className="font-medium">{t('Verifica visibilità utente')}</h3><p className="text-sm text-muted-foreground">{t('Anteprima di sola lettura: non cambia la sessione o i permessi della persona.')}</p><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1"><span>{t('Utente')}</span><select aria-label={t('Utente da verificare')} className="h-11 w-full rounded border bg-background px-2" value={subject} onChange={e=>setSubject(e.target.value)}><option value="">{t('Seleziona utente')}</option>{(staff.data??[]).map(u=><option key={u.id} value={u.id}>{[u.first_name,u.last_name].filter(Boolean).join(' ')||u.email||u.id}{u.roles?.length?` · ${u.roles.join(', ')}`:''}</option>)}</select></label><label className="space-y-1"><span>{t('Operazione')}</span><select aria-label={t('Operazione da verificare')} className="h-11 w-full rounded border bg-background px-2" value={action} onChange={e=>setAction(e.target.value as CommercialAction)}>{COMMERCIAL_ACTIONS.map(a=><option key={a} value={a}>{t(COMMERCIAL_ACTION_LABELS[a])}</option>)}</select></label></div>
  <CommercialUserAccessMatrix companyId={companyId} subjectId={subject} type={type} resources={(inventory.data??[]).filter(r=>r.resource_type===type)} onInspect={(id,action)=>{setSelected((inventory.data??[]).find(r=>r.resource_id===id&&r.resource_type===type)??null);setAction(action);}}/>
  {!selected?<p>{t('Seleziona una risorsa da verificare')}</p>:preview.isError?<p role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}</p>:preview.data?<div role="status" className={`rounded border p-3 ${preview.data.allowed?'border-emerald-500':'border-destructive'}`}><strong>{t(preview.data.allowed?'Accesso consentito':'Accesso negato')}</strong><p>{t(REASONS[preview.data.reason]??'Permesso operativo assente')}</p></div>:null}
  </section>
  {showOperationalReviews&&<><CommercialReplyReview companyId={companyId}/>
  <CommercialEmailReview companyId={companyId}/><CommercialSmsReview companyId={companyId}/></>}
 </CardContent></Card>;
}

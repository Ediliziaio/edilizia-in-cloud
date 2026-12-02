import {useQuery} from '@tanstack/react-query';
import {commercialRpc} from '@/lib/commercial/api';
import {COMMERCIAL_ACTIONS,COMMERCIAL_ACTION_LABELS,normalizeCommercialCapabilities,type CommercialResourceType,type CommercialAction} from '@/lib/commercial/access';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {Button} from '@/components/ui/button';
export function CommercialUserAccessMatrix({companyId,subjectId,type,resources,onInspect}:{companyId:string;subjectId:string;type:CommercialResourceType;resources:{resource_id:string;name:string}[];onInspect:(id:string,action:CommercialAction)=>void}){
 const t=useT();const ids=resources.map(r=>r.resource_id).sort();const query=useQuery({queryKey:['commercial-subject-capabilities',companyId,subjectId,type,ids],enabled:!!subjectId&&!!ids.length,retry:false,queryFn:()=>commercialRpc<{revision:number;resources:{id:string;actions:unknown}[]}>('commercial_subject_capabilities',{p_company_id:companyId,p_subject_id:subjectId,p_resource_type:type,p_resource_ids:ids})});
 if(!subjectId)return null;
 if(query.isError)return <p role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}<Button variant="link" onClick={()=>void query.refetch()}>{t('Riprova')}</Button></p>;
 if(query.isPending)return <p role="status">{t('Verifica autorizzazioni…')}</p>;
 const byId=new Map((query.data?.resources??[]).map(r=>[r.id,normalizeCommercialCapabilities(r)]));
 return <div className="overflow-x-auto rounded border"><table className="w-full text-xs"><caption className="p-3 text-left font-medium">{t('Matrice permessi effettivi dell’utente')}</caption><thead><tr><th scope="col" className="sticky left-0 bg-background p-3 text-left">{t('Risorsa')}</th>{COMMERCIAL_ACTIONS.map(a=><th key={a} scope="col" className="min-w-24 p-2 text-center font-normal">{t(COMMERCIAL_ACTION_LABELS[a])}</th>)}</tr></thead><tbody>{resources.map(r=><tr key={r.resource_id} className="border-t"><th scope="row" className="sticky left-0 bg-background p-3 text-left">{r.name}</th>{COMMERCIAL_ACTIONS.map(a=><td key={a} className="p-1 text-center"><button className="min-h-11 min-w-11 rounded border px-2" aria-label={`${r.name}: ${t(COMMERCIAL_ACTION_LABELS[a])}: ${t(byId.get(r.resource_id)?.[a]?'Accesso consentito':'Accesso negato')}`} onClick={()=>onInspect(r.resource_id,a)}>{byId.get(r.resource_id)?.[a]?'✓':'—'}</button></td>)}</tr>)}</tbody></table></div>;
}

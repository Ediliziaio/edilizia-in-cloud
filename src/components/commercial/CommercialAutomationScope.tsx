import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useCommercialCapabilities} from '@/hooks/useCommercialAccess';
import {useFeatureFlags} from '@/hooks/useFeatureFlags';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {Checkbox} from '@/components/ui/checkbox';
export type CommercialAutomationScope={pipeline_ids:string[];calendar_ids:string[];include_public:boolean};
export function CommercialAutomationScopeEditor({companyId,value,onChange}:{companyId:string;value:CommercialAutomationScope;onChange:(scope:CommercialAutomationScope)=>void}){
 const t=useT();const enabled=useFeatureFlags().isFeatureEnabled('crm_advanced_access');
 const resources=useQuery({queryKey:['commercial-automation-resources',companyId],enabled:!!companyId,queryFn:async()=>{
  const [pipelines,calendars]=await Promise.all([supabase.from('marketing_pipelines').select('id,name').eq('company_id',companyId),supabase.from('marketing_calendars').select('id,name').eq('company_id',companyId)]);if(pipelines.error)throw pipelines.error;if(calendars.error)throw calendars.error;return {pipelines:pipelines.data??[],calendars:calendars.data??[]};
 }});
 const pipelines=resources.data?.pipelines??[];const calendars=resources.data?.calendars??[];
 const pipelineAccess=useCommercialCapabilities(companyId,'pipeline',pipelines.map(p=>p.id));const calendarAccess=useCommercialCapabilities(companyId,'calendar',calendars.map(c=>c.id));
 if(!enabled)return null;
 const toggle=(key:'pipeline_ids'|'calendar_ids',id:string,checked:boolean)=>onChange({...value,[key]:checked?[...new Set([...value[key],id])]:value[key].filter(x=>x!==id)});
 return <fieldset className="space-y-4 rounded-lg border p-4"><legend>{t('Ambito commerciale del flusso')}</legend><p className="text-sm text-muted-foreground">{t('Seleziona le pipeline e i calendari che possono avviare questo flusso. Le risorse riservate richiedono un’autorizzazione esplicita.')}</p>
 {resources.isError||pipelineAccess.isError||calendarAccess.isError?<p role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}</p>:<div className="grid gap-4 sm:grid-cols-2">{([{key:'pipeline_ids',title:'Pipeline',items:pipelines,access:pipelineAccess},{key:'calendar_ids',title:'Calendari',items:calendars,access:calendarAccess}] as const).map(group=><section key={group.key} className="space-y-2"><h4 className="font-medium">{t(group.title)}</h4>{group.items.filter(item=>group.access.can(item.id,'manage_automations')).map(item=><label key={item.id} className="flex min-h-11 items-center gap-2"><Checkbox checked={value[group.key].includes(item.id)} onCheckedChange={v=>toggle(group.key,item.id,v===true)}/>{item.name}</label>)}</section>)}</div>}
 <label className="flex min-h-11 items-center gap-2"><Checkbox checked={value.include_public} onCheckedChange={v=>onChange({...value,include_public:v===true})}/>{t('Includi eventi pubblici senza risorsa commerciale')}</label>
 </fieldset>;
}

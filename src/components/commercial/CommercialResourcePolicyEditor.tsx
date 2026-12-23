import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useCompanyStaffUsers} from '@/hooks/useCompanyStaffUsers';
import {useCommercialResourceConfig,useSaveCommercialResource} from '@/hooks/useCommercialAccess';
import {COMMERCIAL_ACTIONS,COMMERCIAL_ACTION_LABELS,COMMERCIAL_MODE_LABELS,type CommercialPolicy,type CommercialMode,type CommercialGrant,type CommercialResourceType} from '@/lib/commercial/access';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Alert,AlertDescription} from '@/components/ui/alert';
import {toast} from 'sonner';
import {useSettingsDraftGuard} from '@/hooks/useSettingsDraftGuard';
const DEFAULT_POLICY:CommercialPolicy={mode:'company',grants:[],protect_values:false};
export function CommercialPolicyForm({value,onChange,disabled=false,users,teams}: {value:CommercialPolicy;onChange:(value:CommercialPolicy)=>void;disabled?:boolean;users:{id:string;name:string}[];teams:{id:string;name:string}[]}){
 const t=useT();const [principal,setPrincipal]=useState('');const [effect,setEffect]=useState<'allow'|'deny'>('allow');
 const update=(index:number,patch:Partial<CommercialGrant>)=>onChange({...value,grants:value.grants.map((g,i)=>i===index?{...g,...patch}:g)});
 const names=new Map([...users.map(u=>[`user:${u.id}`,u.name] as const),...teams.map(u=>[`team:${u.id}`,u.name] as const)]);
 return <fieldset disabled={disabled} className="space-y-3 border-0 p-0 text-sm">
  <legend className="sr-only">{t('Visibilità e autorizzazioni')}</legend>
  <label className="block space-y-1"><span className="font-medium">{t('Chi la vede')}</span><select aria-label={t('Visibilità')} className="h-9 w-full rounded-md border bg-background px-2 max-md:h-11" value={value.mode} onChange={e=>onChange({...value,mode:e.target.value as CommercialMode})}>{Object.entries(COMMERCIAL_MODE_LABELS).map(([id,label])=><option key={id} value={id}>{t(label)}</option>)}</select></label>
  <p className="text-xs text-muted-foreground">{t('Chi escludi qui resta escluso anche se il suo ruolo lo permetterebbe. Gli amministratori vedono sempre tutto.')}</p>
  <label className="flex items-center gap-2 max-md:min-h-11"><Checkbox checked={value.protect_values} onCheckedChange={v=>onChange({...value,protect_values:v===true})}/>{t('Proteggi i valori economici')}</label>
  {value.mode!=='admin'&&<>
   <div className="flex flex-wrap gap-2"><select aria-label={t('Utente o team')} className="h-9 min-w-0 flex-1 basis-56 rounded-md border bg-background px-2 max-md:h-11" value={principal} onChange={e=>setPrincipal(e.target.value)}><option value="">{t('Scegli utente o team')}</option><optgroup label={t('Utenti')}>{users.map(u=><option key={u.id} value={`user:${u.id}`}>{u.name}</option>)}</optgroup><optgroup label={t('Team')}>{teams.map(u=><option key={u.id} value={`team:${u.id}`}>{u.name}</option>)}</optgroup></select><select aria-label={t('Regola di accesso')} className="h-9 rounded-md border bg-background px-2 max-md:h-11" value={effect} onChange={e=>setEffect(e.target.value as 'allow'|'deny')}><option value="allow">{t('Consenti')}</option><option value="deny">{t('Escludi')}</option></select><Button type="button" size="sm" variant="outline" className="h-9 max-md:h-11" disabled={!principal} onClick={()=>{const [subject_type,subject_id]=principal.split(':') as ['user'|'team',string];onChange({...value,grants:value.grants.some(g=>g.subject_type===subject_type&&g.subject_id===subject_id&&g.effect===effect)?value.grants:[...value.grants,{subject_type,subject_id,effect,actions:[...COMMERCIAL_ACTIONS]}]});setPrincipal('');}}>{t('Aggiungi regola')}</Button></div>
   {value.grants.map((grant,index)=><section key={`${grant.subject_type}:${grant.subject_id}:${index}`} className="space-y-3 rounded border p-3"><div className="flex items-center justify-between gap-2"><strong className="break-all text-sm">{names.get(`${grant.subject_type}:${grant.subject_id}`)??t('Risorsa non disponibile')}</strong><Button type="button" size="sm" variant="ghost" className="max-md:h-11" onClick={()=>onChange({...value,grants:value.grants.filter((_,i)=>i!==index)})}>{t('Rimuovi')}</Button></div><select aria-label={t('Regola di accesso')} className="h-9 rounded-md border bg-background px-2 max-md:h-11" value={grant.effect} onChange={e=>update(index,{effect:e.target.value as 'allow'|'deny'})}><option value="allow">{t('Consenti')}</option><option value="deny">{t('Escludi')}</option></select><div className="grid gap-3 sm:grid-cols-2">{COMMERCIAL_ACTIONS.map(action=><label key={action} className="flex items-center gap-2 text-sm max-md:min-h-11"><Checkbox checked={grant.actions.includes(action)} onCheckedChange={v=>update(index,{actions:v===true?[...grant.actions,action]:grant.actions.filter(a=>a!==action)})}/>{t(COMMERCIAL_ACTION_LABELS[action])}</label>)}</div></section>)}
  </>}
 </fieldset>;
}
export function CommercialResourcePolicyEditor({companyId,resourceType,resourceId}: {companyId:string;resourceType:CommercialResourceType;resourceId:string}){
 const t=useT();const config=useCommercialResourceConfig(companyId,resourceType,resourceId);const save=useSaveCommercialResource(companyId,resourceType,resourceId);const staff=useCompanyStaffUsers(companyId);const teams=useQuery({queryKey:['commercial-teams',companyId],queryFn:async()=>{const {data,error}=await supabase.from('teams').select('id,name').eq('company_id',companyId).order('name');if(error)throw error;return data??[];}});
 const [draft,setDraft]=useState<CommercialPolicy|null>(null);const policy=draft??config.data??DEFAULT_POLICY;
 useSettingsDraftGuard(!!draft);
 if(config.isPending)return <p role="status">{t('Verifica autorizzazioni…')}</p>;
 if((config.isError||staff.isError||teams.isError)&&!draft)return <Alert variant="destructive"><AlertDescription>{t('Impossibile verificare le autorizzazioni. Riprova.')}<Button type="button" variant="link" onClick={()=>{void config.refetch();void staff.refetch();void teams.refetch();}}>{t('Riprova')}</Button></AlertDescription></Alert>;
 return <div className="space-y-3"><CommercialPolicyForm value={policy} onChange={setDraft} disabled={save.isPending} users={(staff.data??[]).map(u=>({id:u.id,name:[u.first_name,u.last_name].filter(Boolean).join(' ')||u.email||u.id}))} teams={teams.data??[]}/><Button type="button" size="sm" className="max-md:h-11" disabled={!draft||save.isPending||policy.grants.some(g=>!g.actions.length)} onClick={()=>save.mutate(policy,{onSuccess:()=>{setDraft(null);toast.success(t('Autorizzazioni salvate'));},onError:()=>toast.error(t('Impossibile salvare le autorizzazioni'))})}>{t('Salva autorizzazioni')}</Button></div>;
}

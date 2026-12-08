import type {Permissions} from '@/hooks/usePermissions';
export const PROFILO_ACTIONS={read:'can_view_settings_profile.1',anagrafica:'can_view_settings_profile.2',branding:'can_view_settings_profile.3',fiscali:'can_view_settings_profile.4',portale:'can_view_settings_profile.5'}as const;
type Key=keyof typeof PROFILO_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni del Profilo azienda (20290904250000). Conta solo il «nega»; la consultazione negata toglie tutto. */
export function profiloAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[PROFILO_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(PROFILO_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(PROFILO_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

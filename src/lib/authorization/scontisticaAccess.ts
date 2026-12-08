import type {Permissions} from '@/hooks/usePermissions';
export const SCONTISTICA_ACTIONS={read:'can_view_settings_scontistica.1',fasce:'can_view_settings_scontistica.2',limiti:'can_view_settings_scontistica.3'}as const;
type Key=keyof typeof SCONTISTICA_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le tre azioni della Scontistica (20290904180000). Conta solo il «nega»; la prima azione negata toglie tutto. */
export function scontisticaAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[SCONTISTICA_ACTIONS[key]]?.decision;
 const first=Object.keys(SCONTISTICA_ACTIONS)[0] as Key;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule(first)??'inherit')!=='inherit'))return false;
  return rule(first)!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(SCONTISTICA_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(SCONTISTICA_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

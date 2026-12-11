import type {Permissions} from '@/hooks/usePermissions';
export const PERSONE_ACTIONS={read:'can_view_settings_people.1',team:'can_view_settings_people.2',notifiche:'can_view_settings_people.3'}as const;
type Key=keyof typeof PERSONE_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le tre azioni di Impostazioni → Persone (20290914230000). Conta solo il «nega»; la consultazione negata toglie tutto. */
export function personeAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[PERSONE_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(PERSONE_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(PERSONE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

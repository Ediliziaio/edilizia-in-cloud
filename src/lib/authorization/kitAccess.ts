import type {Permissions} from '@/hooks/usePermissions';
export const KIT_ACTIONS={read:'can_view_settings_bundle.1',crea:'can_view_settings_bundle.2',modifica:'can_view_settings_bundle.3',archivia:'can_view_settings_bundle.4'}as const;
type Key=keyof typeof KIT_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni dei Kit (20290904200000). Conta solo il «nega»; la consultazione negata toglie tutto. */
export function kitAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[KIT_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(KIT_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(KIT_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

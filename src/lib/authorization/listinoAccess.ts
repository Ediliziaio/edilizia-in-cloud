import type {Permissions} from '@/hooks/usePermissions';
export const LISTINO_ACTIONS={read:'can_view_settings_pricing.1',crea:'can_view_settings_pricing.2',modifica:'can_view_settings_pricing.3',importa:'can_view_settings_pricing.4',archivia:'can_view_settings_pricing.5',modelli:'can_view_settings_pricing.6'}as const;
type Key=keyof typeof LISTINO_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Listino e prezzi: voci, regole e modelli. Conta solo il «nega»; la consultazione negata toglie tutto. */
export function listinoAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[LISTINO_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(LISTINO_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(LISTINO_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

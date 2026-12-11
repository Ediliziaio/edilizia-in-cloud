import type {Permissions} from '@/hooks/usePermissions';
export const FINANZIAMENTI_ACTIONS={read:'can_view_settings_finanziamenti.1',finanziarie:'can_view_settings_finanziamenti.2',tassi:'can_view_settings_finanziamenti.3'}as const;
type Key=keyof typeof FINANZIAMENTI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le tre azioni dei Finanziamenti (20290914190000). Conta solo il «nega»; la consultazione negata toglie tutto. */
export function finanziamentiAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[FINANZIAMENTI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(FINANZIAMENTI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(FINANZIAMENTI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

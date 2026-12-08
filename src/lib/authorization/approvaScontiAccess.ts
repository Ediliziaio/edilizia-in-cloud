import type {Permissions} from '@/hooks/usePermissions';
export const APPROVA_SCONTI_ACTIONS={approva:'can_approve_discounts.1',imposta:'can_approve_discounts.2'}as const;
type Key=keyof typeof APPROVA_SCONTI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le due azioni dell'Approvazione sconti (20290816180000): la prima sul server, la seconda solo qui.
 * Conta solo il «nega», e ognuna vale da sé: nessuna delle due è una consultazione. */
export function approvaScontiAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[APPROVA_SCONTI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&(rule(key)??'inherit')!=='inherit')return false;
  return rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(APPROVA_SCONTI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(APPROVA_SCONTI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

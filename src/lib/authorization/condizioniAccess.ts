import type {Permissions} from '@/hooks/usePermissions';
export const CONDIZIONI_ACTIONS={read:'can_view_condizioni.1',crea:'can_view_condizioni.2',modifica:'can_view_condizioni.3',archivia:'can_view_condizioni.4',riscrivi:'can_riscrivere_condizioni.1'}as const;
type Key=keyof typeof CONDIZIONI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le azioni delle condizioni contrattuali (20290914210000), più «riscrivere sul documento». Conta solo il «nega»; la consultazione negata toglie tutto. */
export function condizioniAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[CONDIZIONI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(key!=='riscrivi'&&(rule('read')??'inherit')!=='inherit')))return false;
  // Riscrivere sul documento non dipende dal consultare l'archivio dei modelli.
  if(key==='riscrivi')return rule(key)!=='deny';
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(CONDIZIONI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(CONDIZIONI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

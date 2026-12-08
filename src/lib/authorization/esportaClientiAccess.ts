import type {Permissions} from '@/hooks/usePermissions';
export const ESPORTA_CLIENTI_ACTIONS={clienti:'can_export_clients.1',contatti:'can_export_clients.2',opportunita:'can_export_clients.3',preventivi:'can_export_clients.4'}as const;
type Key=keyof typeof ESPORTA_CLIENTI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni di «Esporta clienti» (20290904220000), una per ciò che esce: il server le
 * applica quando registra l'esportazione. Conta solo il «nega», e ognuna vale da sé. */
export function esportaClientiAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[ESPORTA_CLIENTI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&(rule(key)??'inherit')!=='inherit')return false;
  return rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(ESPORTA_CLIENTI_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(ESPORTA_CLIENTI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

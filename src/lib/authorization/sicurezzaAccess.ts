import type {Permissions} from '@/hooks/usePermissions';
export const SICUREZZA_ACTIONS={read:'can_view_settings_security.1',consensi:'can_view_settings_security.2',esportazione:'can_view_settings_security.3',archivio:'can_view_settings_security.4'}as const;
type Key=keyof typeof SICUREZZA_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni di Sicurezza e privacy (20290904260000): le prime tre le applica gdpr-compliance, l'archivio il registro delle esportazioni. Conta solo il «nega»; la consultazione negata toglie le prime tre. */
export function sicurezzaAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[SICUREZZA_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(key!=='archivio'&&(rule('read')??'inherit')!=='inherit')))return false;
  // L'archivio dell'azienda non passa dalla propria privacy.
  if(key==='archivio')return rule(key)!=='deny';
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(SICUREZZA_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(SICUREZZA_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

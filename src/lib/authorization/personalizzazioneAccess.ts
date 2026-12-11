import type {Permissions} from '@/hooks/usePermissions';
export const PERSONALIZZAZIONE_ACTIONS={tag:'can_view_settings_customization.1',campi:'can_view_settings_customization.2',form:'can_view_settings_customization.3',sequenze:'can_view_settings_customization.4',calendari:'can_view_settings_customization.5',ai:'can_view_settings_customization.6'}as const;
type Key=keyof typeof PERSONALIZZAZIONE_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le sei azioni di Personalizzazione (20290914240000): tag, campi, form e sequenze le applica
 * anche il server; calendari e AI solo qui. Conta solo il «nega», e ognuna vale da sé. */
export function personalizzazioneAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[PERSONALIZZAZIONE_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&(rule(key)??'inherit')!=='inherit')return false;
  return rule(key)!=='deny';
 };
 const r=Object.fromEntries((Object.keys(PERSONALIZZAZIONE_ACTIONS)as Key[]).map(k=>[k,ok(k)]))as Record<Key,boolean>;
 return{...r,hasOverride:Object.values(PERSONALIZZAZIONE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

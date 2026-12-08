import type {Permissions} from '@/hooks/usePermissions';
export const CONFIGURAZIONE_FORNITORI_ACTIONS={read:'can_view_settings_suppliers.1',modifica:'can_view_settings_suppliers.2'}as const;
type Key=keyof typeof CONFIGURAZIONE_FORNITORI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le due azioni di Impostazioni → Fornitori. Come sul server
 * (20290816160000): le fonti native restano quelle di oggi, conta solo il
 * «nega»; consultazione negata = niente. */
export function configurazioneFornitoriAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[CONFIGURAZIONE_FORNITORI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 return{read:ok('read'),modifica:ok('modifica'),
  hasOverride:Object.values(CONFIGURAZIONE_FORNITORI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

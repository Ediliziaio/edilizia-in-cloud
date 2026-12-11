import type {Permissions} from '@/hooks/usePermissions';
export const FORNITORI_ACTIONS={read:'can_manage_suppliers.1',crea:'can_manage_suppliers.2',modifica:'can_manage_suppliers.3',archivia:'can_manage_suppliers.4'}as const;
type Key=keyof typeof FORNITORI_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni della Gestione Fornitori. Come sul server
 * (20290914130000): le fonti native restano quelle di oggi (Fornitori o
 * Commesse), conta solo il «nega»; consultazione negata = niente. */
export function fornitoriAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[FORNITORI_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 return{read:ok('read'),crea:ok('crea'),modifica:ok('modifica'),archivia:ok('archivia'),
  hasOverride:Object.values(FORNITORI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

import type {Permissions} from '@/hooks/usePermissions';
export const ARTICOLI_MAGAZZINO_ACTIONS={read:'can_manage_warehouse_items.1',crea:'can_manage_warehouse_items.2',elimina:'can_manage_warehouse_items.3'}as const;
type Key=keyof typeof ARTICOLI_MAGAZZINO_ACTIONS;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le tre azioni degli Articoli di magazzino. Come sul server
 * (20290914140000): il tetto resta quello del Magazzino (catalogo), conta solo
 * il «nega»; consultazione negata = niente. */
export function articoliMagazzinoAuthorization(p:Source,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[ARTICOLI_MAGAZZINO_ACTIONS[key]]?.decision;
 const ok=(key:Key)=>{
  if(p.isAdmin)return true;
  if(p.isLoading||p.actionPolicyInvalid)return false;
  if(pending&&((rule(key)??'inherit')!=='inherit'||(rule('read')??'inherit')!=='inherit'))return false;
  return rule('read')!=='deny'&&rule(key)!=='deny';
 };
 return{read:ok('read'),crea:ok('crea'),elimina:ok('elimina'),
  hasOverride:Object.values(ARTICOLI_MAGAZZINO_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

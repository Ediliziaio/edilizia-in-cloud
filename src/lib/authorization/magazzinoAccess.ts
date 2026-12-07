import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const MAGAZZINO_ACTIONS={read:'can_view_warehouse.1',carico:'can_view_warehouse.2',scarico:'can_view_warehouse.3',trasferimento:'can_view_warehouse.4',rettifica:'can_view_warehouse.5',catalogo:'can_view_warehouse.6'}as const;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewWarehouse'|'canEditWarehouse'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le sei azioni del Magazzino. Come sul server (20290816041000/42000) una
 * regola può solo restringere: il permesso nativo resta il tetto, «consenti»
 * non apre niente in più; consultazione negata = nessuna scrittura. */
export function magazzinoAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:keyof typeof MAGAZZINO_ACTIONS)=>p.actionPolicy?.actions[MAGAZZINO_ACTIONS[key]]?.decision;
 const ok=(key:keyof typeof MAGAZZINO_ACTIONS,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(MAGAZZINO_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewWarehouse);
 const write=(key:Exclude<keyof typeof MAGAZZINO_ACTIONS,'read'>)=>(p.isAdmin||rule('read')!=='deny')&&ok(key,p.canEditWarehouse&&(p.isAdmin||!p.solaLettura));
 return{read,carico:write('carico'),scarico:write('scarico'),trasferimento:write('trasferimento'),rettifica:write('rettifica'),catalogo:write('catalogo'),
  hasOverride:Object.values(MAGAZZINO_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

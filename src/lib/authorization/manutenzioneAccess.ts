import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const MANUTENZIONE_ACTIONS={read:'can_view_manutenzione.1',crea:'can_view_manutenzione.2',modifica:'can_view_manutenzione.3',programma:'can_view_manutenzione.4',archivia:'can_view_manutenzione.5'}as const;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewManutenzione'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni della Manutenzione programmata. Come sul server
 * (20290914081000): can_view_manutenzione è la fonte per leggere e per scrivere,
 * una regola può solo restringere; consultazione negata = nessuna scrittura. */
export function manutenzioneAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:keyof typeof MANUTENZIONE_ACTIONS)=>p.actionPolicy?.actions[MANUTENZIONE_ACTIONS[key]]?.decision;
 const ok=(key:keyof typeof MANUTENZIONE_ACTIONS,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(MANUTENZIONE_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewManutenzione);
 const write=(key:Exclude<keyof typeof MANUTENZIONE_ACTIONS,'read'>)=>(p.isAdmin||rule('read')!=='deny')&&ok(key,p.canViewManutenzione&&(p.isAdmin||!p.solaLettura));
 return{read,crea:write('crea'),modifica:write('modifica'),programma:write('programma'),archivia:write('archivia'),
  hasOverride:Object.values(MANUTENZIONE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

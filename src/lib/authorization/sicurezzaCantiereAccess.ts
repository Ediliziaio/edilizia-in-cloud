import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const SICUREZZA_CANTIERE_ACTIONS={read:'can_view_sicurezza_cantiere.1',carica:'can_view_sicurezza_cantiere.2',scadenze:'can_view_sicurezza_cantiere.3',psc:'can_view_sicurezza_cantiere.4'}as const;
type Key=keyof typeof SICUREZZA_CANTIERE_ACTIONS;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewSicurezzaCantiere'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le quattro azioni di Sicurezza Cantiere. Come sul server (20290914091000):
 * can_view_sicurezza_cantiere è la fonte per leggere e per scrivere, una regola
 * può solo restringere; consultazione negata = nessuna scrittura. */
export function sicurezzaCantiereAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[SICUREZZA_CANTIERE_ACTIONS[key]]?.decision;
 const ok=(key:Key,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(SICUREZZA_CANTIERE_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewSicurezzaCantiere||p.isAdmin);
 const write=(key:Exclude<Key,'read'>)=>(p.isAdmin||rule('read')!=='deny')&&ok(key,(p.canViewSicurezzaCantiere||p.isAdmin)&&(p.isAdmin||!p.solaLettura));
 return{read,carica:write('carica'),scadenze:write('scadenze'),psc:write('psc'),
  hasOverride:Object.values(SICUREZZA_CANTIERE_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const SUB_MENSILI_ACTIONS={read:'can_view_subappaltatori_amministrazione.1',carica:'can_view_subappaltatori_amministrazione.2',verifica:'can_view_subappaltatori_amministrazione.3',sostituisci:'can_view_subappaltatori_amministrazione.4',stato:'can_view_subappaltatori_amministrazione.5'}as const;
type Key=keyof typeof SUB_MENSILI_ACTIONS;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewSubappaltatoriAmministrazione'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni dei documenti mensili dei subappaltatori. Come sul server
 * (20290816101000): can_view_subappaltatori_amministrazione è la fonte per
 * leggere e per scrivere, una regola può solo restringere; consultazione
 * negata = niente scritture né stato. */
export function subappaltatoriMensiliAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:Key)=>p.actionPolicy?.actions[SUB_MENSILI_ACTIONS[key]]?.decision;
 const ok=(key:Key,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(SUB_MENSILI_ACTIONS[key],native).allowed;
 };
 const nativo=p.canViewSubappaltatoriAmministrazione;
 const read=ok('read',nativo);
 const consulta=(key:'stato')=>(p.isAdmin||rule('read')!=='deny')&&ok(key,nativo);
 const write=(key:'carica'|'verifica'|'sostituisci')=>(p.isAdmin||rule('read')!=='deny')&&ok(key,nativo&&(p.isAdmin||!p.solaLettura));
 return{read,carica:write('carica'),verifica:write('verifica'),sostituisci:write('sostituisci'),stato:consulta('stato'),
  hasOverride:Object.values(SUB_MENSILI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

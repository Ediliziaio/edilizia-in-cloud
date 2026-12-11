import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const TICKETS_ACTIONS={read:'can_view_tickets.1',apri:'can_view_tickets.2',modifica:'can_view_tickets.3',assegna:'can_view_tickets.4',chiudi:'can_view_tickets.5'}as const;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewTickets'|'canEditTickets'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni dei Ticket assistenza. Come sul server (20290914061000) una
 * regola può solo restringere: il permesso nativo resta il tetto, «consenti»
 * non apre niente in più; consultazione negata = nessuna scrittura. */
export function ticketsAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:keyof typeof TICKETS_ACTIONS)=>p.actionPolicy?.actions[TICKETS_ACTIONS[key]]?.decision;
 const ok=(key:keyof typeof TICKETS_ACTIONS,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(TICKETS_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewTickets);
 const write=(key:Exclude<keyof typeof TICKETS_ACTIONS,'read'>)=>(p.isAdmin||rule('read')!=='deny')&&ok(key,p.canEditTickets&&(p.isAdmin||!p.solaLettura));
 return{read,apri:write('apri'),modifica:write('modifica'),assegna:write('assegna'),chiudi:write('chiudi'),
  hasOverride:Object.values(TICKETS_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

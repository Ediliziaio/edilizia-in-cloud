import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const INTERVENTI_ACTIONS={read:'can_view_interventi.1',programma:'can_view_interventi.2',assegna:'can_view_interventi.3',esegui:'can_view_interventi.4',chiudi:'can_view_interventi.5'}as const;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewInterventi'|'canEditTickets'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le cinque azioni degli Interventi (ticket di tipo intervento o emergenza).
 * Come sul server (20290816071000): consultare = can_view_interventi; scrivere
 * vuole anche can_edit_tickets, ma solo dove c'è una regola esplicita. Una regola
 * può solo restringere, e si somma a quelle dei ticket, che restano il tetto
 * (chi chiama le combina). */
export function interventiAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:keyof typeof INTERVENTI_ACTIONS)=>p.actionPolicy?.actions[INTERVENTI_ACTIONS[key]]?.decision;
 const ok=(key:keyof typeof INTERVENTI_ACTIONS,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(INTERVENTI_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewInterventi);
 // Come private.authorization_interventi_assert: senza una regola esplicita sull'azione
 // (e consultazione non negata) l'intervento segue le azioni del ticket, che il
 // chiamante combina; solo una regola esplicita chiede anche can_view_interventi.
 const write=(key:Exclude<keyof typeof INTERVENTI_ACTIONS,'read'>)=>{
  if(p.isLoading)return false;
  if(p.isAdmin)return true;
  if(rule('read')==='deny')return false;
  const d=rule(key);
  if((d===undefined||d==='inherit')&&!p.actionPolicyInvalid)return true;
  return ok(key,p.canViewInterventi&&p.canEditTickets&&!p.solaLettura);
 };
 return{read,programma:write('programma'),assegna:write('assegna'),esegui:write('esegui'),chiudi:write('chiudi'),
  hasOverride:Object.values(INTERVENTI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

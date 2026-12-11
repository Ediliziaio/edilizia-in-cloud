import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResult} from '../../../shared/authorization/types';
export const MEZZI_ACTIONS={read:'can_view_mezzi.1',crea:'can_view_mezzi.2',modifica:'can_view_mezzi.3',assegna:'can_view_mezzi.4',manutenzione:'can_view_mezzi.5',archivia:'can_view_mezzi.6'}as const;
type Decision=(id:string,legacy:boolean)=>AuthorizationResult;
type Source=Pick<Permissions,'isLoading'|'isAdmin'|'solaLettura'|'canViewMezzi'|'canEditMezzi'|'actionPolicy'|'actionPolicyInvalid'>;
/** Le sei azioni di Mezzi e attrezzature. Come sul server (20290914051000) una
 * regola può solo restringere: il permesso nativo resta il tetto, «consenti»
 * non apre niente in più; consultazione negata = nessuna scrittura. */
export function mezziAuthorization(p:Source,decide:Decision,pending=false){
 const rule=(key:keyof typeof MEZZI_ACTIONS)=>p.actionPolicy?.actions[MEZZI_ACTIONS[key]]?.decision;
 const ok=(key:keyof typeof MEZZI_ACTIONS,native:boolean)=>{
  if(p.isLoading||!native)return false;
  if(p.isAdmin)return true;
  if(p.actionPolicyInvalid||(pending&&rule(key)!==undefined&&rule(key)!=='inherit'))return false;
  return decide(MEZZI_ACTIONS[key],native).allowed;
 };
 const read=ok('read',p.canViewMezzi);
 const write=(key:Exclude<keyof typeof MEZZI_ACTIONS,'read'>)=>(p.isAdmin||rule('read')!=='deny')&&ok(key,p.canEditMezzi&&(p.isAdmin||!p.solaLettura));
 return{read,crea:write('crea'),modifica:write('modifica'),assegna:write('assegna'),manutenzione:write('manutenzione'),archivia:write('archivia'),
  hasOverride:Object.values(MEZZI_ACTIONS).some(id=>{const d=p.actionPolicy?.actions[id]?.decision;return d!==undefined&&d!=='inherit';})};
}

import type {Permissions} from '@/hooks/usePermissions';
import type {AuthorizationResource,AuthorizationResult} from '../../../shared/authorization/types';
export const BOM_ACTIONS={read:'can_validate_bom.1',correct:'can_validate_bom.2',validate:'can_validate_bom.3',reject:'can_validate_bom.4',approveDecomposition:'can_validate_bom.5'}as const;
type Decision=(id:string,legacy:boolean,resource?:Partial<Omit<AuthorizationResource,'companyId'>>)=>AuthorizationResult;
export function bomAuthorization(p:Pick<Permissions,'isAdmin'|'isLoading'|'solaLettura'|'canViewOrders'|'canEditOrders'|'canValidateBom'|'actionPolicy'|'actionPolicyInvalid'>,actor:string|null|undefined,decide:Decision,pending=false){
 const explicit=(key:keyof typeof BOM_ACTIONS)=>!p.isAdmin&&p.actionPolicy?.actions[BOM_ACTIONS[key]]?.decision==='allow';
 const allowed=(key:keyof typeof BOM_ACTIONS,legacy:boolean,write=false)=>{
  const id=BOM_ACTIONS[key],rule=p.actionPolicy?.actions[id];
  return !p.isLoading&&!p.actionPolicyInvalid&&!(pending&&rule?.decision==='allow')
   &&(!write||rule?.decision!=='allow'||!p.solaLettura)
   &&decide(id,legacy,{domainAllowed:rule?.decision==='allow'?!!actor:true,legacyScopeAllowed:true}).allowed;
 };
 return{
  // The mounted order-material workspace inherits its native row source;
  // the old canValidateBom flag was never required just to see that list.
  read:allowed('read',true),
  correct:(state:string|null)=>state!=='validata'&&allowed('correct',state==='da_validare'?p.canValidateBom:p.canEditOrders,true),
  prepare:allowed('correct',p.canEditOrders||p.canValidateBom,true),
  validate:allowed('validate',p.canValidateBom,true),reject:allowed('reject',p.canValidateBom,true),
  approveDecomposition:allowed('approveDecomposition',p.canValidateBom,true),
  editMeasurements:(p.canEditOrders||p.canValidateBom)&&allowed('correct',!p.solaLettura,true),
  confirmMeasurements:p.canValidateBom&&allowed('validate',!p.solaLettura,true),
  explicit,
  hasOverride:Object.values(BOM_ACTIONS).some(id=>p.actionPolicy?.actions[id]&&p.actionPolicy.actions[id]?.decision!=='inherit'),
 };
}

/** The native library source is independent of the order workspace. Only a
 * newly conferred approval5 adds an entry; inherited navigation stays native.
 * Office/primary-company eligibility is verified by the grant and server. */
export function canEnterBomDecompositions(p:Parameters<typeof bomAuthorization>[0],actor:Parameters<typeof bomAuthorization>[1],_decide:Parameters<typeof bomAuthorization>[2],pending=false){
 // A temporary mutation-snapshot failure pauses approval, never its frame.
 return !p.isLoading && !p.actionPolicyInvalid && (p.canViewOrders || (!!actor && !pending && !p.solaLettura
  && p.actionPolicy?.actions[BOM_ACTIONS.approveDecomposition]?.decision==='allow'));
}

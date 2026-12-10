import type {CommercialScope} from './commercialAutomation.ts';
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export class CommercialEmailDenied extends Error{constructor(){super('Fonte email revocata, non autorizzata o da classificare');}}
export async function assertCommercialEmailContext(db:any,input:{companyId:string;outboxId:string;actorId?:string}){
 const {data,error}=await db.rpc('commercial_email_send_context',{p_company_id:input.companyId,p_outbox_id:input.outboxId,p_actor_id:input.actorId??null});if(error||data?.allowed!==true)throw new CommercialEmailDenied();
 const value=data.scope;let scope:CommercialScope|null=null;if(value!=null){if(typeof value!=='object'||Array.isArray(value))throw new CommercialEmailDenied();for(const k of ['pipeline_id','calendar_id','opportunity_id'])if(value[k]!=null&&(typeof value[k]!=='string'||!uuid.test(value[k])))throw new CommercialEmailDenied();scope={pipeline_id:value.pipeline_id??null,calendar_id:value.calendar_id??null,opportunity_id:value.opportunity_id??null};if(!scope.pipeline_id&&!scope.calendar_id)throw new CommercialEmailDenied();}
 const actorId=data.actor_id??null;if(actorId!==null&&(typeof actorId!=='string'||!uuid.test(actorId)))throw new CommercialEmailDenied();if(scope&&!actorId)throw new CommercialEmailDenied();
 return {scope,actorId,advanced:data.advanced===true||scope!==null};
}
export function commercialEmailCopyColumns(outbox:any){return {commercial_source_outbox_id:outbox.id,commercial_source_queue_id:outbox.commercial_source_queue_id??null,commercial_pipeline_id:outbox.commercial_pipeline_id??null,commercial_calendar_id:outbox.commercial_calendar_id??null,commercial_opportunity_id:outbox.commercial_opportunity_id??null};}
export function sameCommercialEmailChannel(a:any,b:any){return ['commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id'].every(k=>(a[k]??null)===(b[k]??null))&&!!a.commercial_unresolved===!!b.commercial_unresolved;}

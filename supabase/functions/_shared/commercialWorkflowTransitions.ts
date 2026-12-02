/** Transitions require dedicated atomic primitives; no node-supplied actor or scope. */
export async function commercialWorkflowTransition(db:any,input:{companyId:string;queueId:string;action:'start'|'stop'|'move';targetFlowId?:string|null;startNodeId?:string|null;opportunityId?:string;targetStageId?:string}){
 const args={p_company_id:input.companyId,p_queue_id:input.queueId};
 const result=input.action==='start'?await db.rpc('commercial_automation_start_flow',{...args,p_target_flow_id:input.targetFlowId,p_start_node_id:input.startNodeId??null}):input.action==='stop'?await db.rpc('commercial_automation_stop_flow',{...args,p_target_flow_id:input.targetFlowId??null}):await db.rpc('commercial_automation_move_opportunity',{...args,p_opportunity_id:input.opportunityId,p_target_stage_id:input.targetStageId});
 if(result.error||!result.data)throw new Error('Transizione automazione negata o sorgente revocata');return result.data;
}

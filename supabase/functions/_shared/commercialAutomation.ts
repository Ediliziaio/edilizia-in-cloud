/** Commercial scope is resolved from persisted records, never accepted as a client grant. */
export class CommercialScopeDenied extends Error {}
export interface CommercialScope {
  pipeline_id: string | null;
  calendar_id: string | null;
  opportunity_id: string | null;
}
type Database = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function scopeFrom(value: unknown): CommercialScope | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Commercial scope unavailable");
  const row = value as Record<string, unknown>;
  for (const key of ["pipeline_id", "calendar_id", "opportunity_id"]) {
    if (row[key] !== null && (typeof row[key] !== "string" || !uuid.test(row[key] as string))) throw new Error("Commercial scope invalid");
  }
  if (!row.pipeline_id && !row.calendar_id && !row.opportunity_id) throw new Error("Commercial scope empty");
  return row as unknown as CommercialScope;
}
export async function resolveCommercialEventScope(db: Database, input: {
  companyId: string; entityType: string; entityId: string; payload: Record<string, unknown>; sourceEventId?: string;
}): Promise<CommercialScope | null> {
  const { data, error } = await db.rpc("commercial_event_scope", {
    p_company_id: input.companyId, p_entity_type: input.entityType, p_entity_id: input.entityId,
    p_payload: input.payload, p_source_event_id: input.sourceEventId ?? null,
  });
  if (error || !data || typeof data !== "object") throw new Error("Commercial event authorization unavailable");
  if ((data as {valid?:unknown}).valid !== true) throw new CommercialScopeDenied("Evento riservato da classificare o sorgente non più disponibile");
  return scopeFrom((data as { scope: unknown }).scope);
}
export async function commercialCandidateFlows(db: Database, companyId: string, flowIds: string[], scope: CommercialScope | null): Promise<Set<string>> {
  if (!flowIds.length) return new Set();
  const { data, error } = await db.rpc("commercial_automation_candidates", { p_company_id: companyId, p_flow_ids: flowIds, p_scope: scope });
  if (error || !Array.isArray(data) || data.some(id => typeof id !== "string" || !uuid.test(id) || !flowIds.includes(id))) throw new Error("Commercial flow authorization unavailable");
  return new Set(data);
}
export async function commercialQueueGuard(db: Database, companyId: string, queueId: string): Promise<{ allowed: boolean; scope: CommercialScope | null }> {
  const { data, error } = await db.rpc("commercial_automation_queue_guard", { p_company_id: companyId, p_queue_id: queueId });
  if (error || !data || typeof data !== "object" || typeof (data as { allowed?: unknown }).allowed !== "boolean") throw new Error("Commercial execution authorization unavailable");
  const result = data as { allowed: boolean; scope: unknown };
  return { allowed: result.allowed, scope: result.allowed ? scopeFrom(result.scope) : null };
}
export async function commercialActionAllowed(db: Database, companyId: string, queueId: string, config: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await db.rpc("commercial_automation_action_allowed", { p_company_id: companyId, p_queue_id: queueId, p_config: config });
  if (error || typeof data !== "boolean") throw new Error("Commercial action authorization unavailable");
  return data;
}
export async function commercialRecipientAllowed(db: Database, companyId: string, queueId: string, userId: string): Promise<boolean> {
  const { data, error } = await db.rpc("commercial_automation_recipient_allowed", { p_company_id: companyId, p_queue_id: queueId, p_user_id: userId });
  if (error || typeof data !== "boolean") throw new Error("Commercial recipient authorization unavailable");
  return data;
}
/** A wait may resume only in the same commercial channel, even for one shared contact. */
export function sameCommercialScope(left: CommercialScope | null, right: CommercialScope | null): boolean {
  if (!left || !right) return left === right;
  return left.pipeline_id === right.pipeline_id && left.calendar_id === right.calendar_id && left.opportunity_id === right.opportunity_id;
}

export async function filterCommercialEvidence<T extends {id?: string}>(db:Database,companyId:string,queueId:string,table:string,rows:T[]|T|null):Promise<T[]|T|null>{
  const list=Array.isArray(rows)?rows:rows?[rows]:[];
  if(!list.length)return rows;
  const ids=list.map(r=>r.id);
  if(ids.some(id=>typeof id!=="string"||!uuid.test(id)))throw new Error("Commercial evidence has no stable ID");
  const {data,error}=await db.rpc("commercial_automation_evidence",{p_company_id:companyId,p_queue_id:queueId,p_table:table,p_ids:ids});
  if(error||!Array.isArray(data)||data.some(id=>typeof id!=="string"||!ids.includes(id)))throw new Error("Commercial evidence unavailable");
  const allowed=new Set(data);
  return Array.isArray(rows)?rows.filter(r=>allowed.has(r.id)):rows&&allowed.has(rows.id)?rows:null;
}
export async function commercialFlowPayload(db:Database,companyId:string,flowId:string,scope:CommercialScope|null,payload:Record<string,unknown>):Promise<Record<string,unknown>>{
 const {data,error}=await db.rpc("commercial_automation_payload",{p_company_id:companyId,p_flow_id:flowId,p_scope:scope,p_payload:payload});
 if(error||!data||typeof data!=="object"||Array.isArray(data))throw new Error("Commercial payload authorization unavailable");return data as Record<string,unknown>;
}

export type CommercialRenderFence={queue_id:string;actor_id:string;revision:number;scope:CommercialScope|null;definition_hash:string;permissions_hash:string};
function renderFence(value:unknown,queueId:string):CommercialRenderFence{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Autorizzazione del contenuto non disponibile');
 const r=value as Record<string,unknown>;
 if(r.queue_id!==queueId||typeof r.actor_id!=='string'||!uuid.test(r.actor_id)||typeof r.revision!=='number'||!Number.isSafeInteger(r.revision)||r.revision<0||typeof r.definition_hash!=='string'||!r.definition_hash||typeof r.permissions_hash!=='string'||!r.permissions_hash)throw new Error('Autorizzazione del contenuto non valida');
 return {queue_id:queueId,actor_id:r.actor_id,revision:r.revision,scope:scopeFrom(r.scope),definition_hash:r.definition_hash,permissions_hash:r.permissions_hash};
}
function fenceKey(f:CommercialRenderFence){return JSON.stringify([f.queue_id,f.actor_id,f.revision,f.scope?[f.scope.pipeline_id,f.scope.calendar_id,f.scope.opportunity_id]:null,f.definition_hash,f.permissions_hash]);}
export async function commercialRenderFence(db:Database,companyId:string,queueId:string):Promise<CommercialRenderFence>{
 const {data,error}=await db.rpc('commercial_automation_render_fence',{p_company_id:companyId,p_queue_id:queueId});if(error)throw new Error('Autorizzazione del contenuto non disponibile');return renderFence(data,queueId);
}
export async function assertCommercialRenderFence(db:Database,companyId:string,queueId:string,expected:unknown):Promise<void>{
 const captured=renderFence(expected,queueId),fresh=await commercialRenderFence(db,companyId,queueId);
 if(fenceKey(captured)!==fenceKey(fresh))throw new Error('Il contenuto è stato preparato con permessi o configurazione non più attuali');
}

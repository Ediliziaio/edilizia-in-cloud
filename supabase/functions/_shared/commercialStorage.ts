/** Read methods run as the verified JWT user; privileged writes stay explicit. */
const READ_METHODS = new Set(['download','createSignedUrl','createSignedUrls','list','info']);
type StorageApi = {from(bucket:string):object};
export function proxyCommercialStorageReads<T extends StorageApi>(privileged:T,authenticated:StorageApi):T {
 return new Proxy(privileged,{get(target,key,receiver){
  if(key==='from')return (bucket:string)=>{
   const admin=target.from(bucket),user=authenticated.from(bucket);
   return new Proxy(admin,{get(storage,method,storageReceiver){
    const source=typeof method==='string'&&READ_METHODS.has(method)?user:storage;
    const value=Reflect.get(source,method,source===user?user:storageReceiver);
    return typeof value==='function'?value.bind(source):value;
   }});
  };
  const value=Reflect.get(target,key,receiver);return typeof value==='function'?value.bind(target):value;
 }});
}
type Database = {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
export class CommercialStorageDenied extends Error {constructor(){super('Documento non disponibile per questo utente');this.name='CommercialStorageDenied';}}
/** For internal service generation explicitly requested on behalf of a user. */
export async function assertCommercialStorageActor(db:Database,input:{actorId:string;bucket:string;path:string;action?:'view'|'create'|'edit'|'delete'}):Promise<void>{
 const {data,error}=await db.rpc('commercial_storage_service_decision',{p_actor_id:input.actorId,p_bucket:input.bucket,p_path:input.path,p_action:input.action??'view'});
 if(error||!data||typeof data!=='object'||(data as {allowed?:unknown}).allowed!==true)throw new CommercialStorageDenied();
}
/** An authenticated client stages a new object against a real persisted parent.
 * Existing objects cannot be rebound; object metadata is not accepted as a grant. */
export async function stageCommercialStorageUpload(db:Database,input:{companyId:string;bucket:string;path:string;sourceType:string;sourceId:string}):Promise<string>{
 const {data,error}=await db.rpc('commercial_storage_stage',{p_company_id:input.companyId,p_bucket:input.bucket,p_path:input.path,p_source_type:input.sourceType,p_source_id:input.sourceId});
 if(error||typeof data!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data))throw new CommercialStorageDenied();return data;
}
export async function assertCommercialDocumentActor(db:Database,input:{actorId:string;companyId:string;sourceType:string;sourceId:string;action?:'view'|'create'|'edit'|'delete'}):Promise<void>{
 const {data,error}=await db.rpc('commercial_document_service_decision',{p_actor_id:input.actorId,p_company_id:input.companyId,p_type:input.sourceType,p_id:input.sourceId,p_action:input.action??'view'});
 if(error||!data||typeof data!=='object'||(data as {allowed?:unknown}).allowed!==true)throw new CommercialStorageDenied();
}
/** Complete personal staging after a real metadata row bound the original file.
 * Service callers supply only their already verified actor, never node metadata. */
export async function finalizeCommercialStorageSource(db:Database,input:{companyId:string;sourceType:string;sourceId:string;actorId?:string}):Promise<number>{
 const args:Record<string,unknown>={p_company_id:input.companyId,p_source_type:input.sourceType,p_source_id:input.sourceId};
 const name=input.actorId?'commercial_storage_service_finalize_source':'commercial_storage_finalize_source';if(input.actorId)args.p_actor_id=input.actorId;
 const {data,error}=await db.rpc(name,args);if(error||typeof data!=='number'||data<0)throw new CommercialStorageDenied();return data;
}

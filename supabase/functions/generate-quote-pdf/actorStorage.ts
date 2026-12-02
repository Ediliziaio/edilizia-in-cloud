import {assertCommercialDocumentActor,assertCommercialStorageActor,CommercialStorageDenied} from '../_shared/commercialStorage.ts';
const UUID='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** The legacy signed-original policy intentionally permits server reads only.
 * This exception requires the exact saved signature artifact for this quote. */
async function signedOriginalSource(db:any,quote:{id:string;company_id:string},bucket:string,path:string){
 if(bucket!=='quote-pdfs')return false;
 const match=new RegExp(`^(${UUID})/firmati/(gruppo-)?(${UUID})\\.pdf$`,'i').exec(path);
 if(!match)return false;
 if(match[1]!==quote.company_id)throw new CommercialStorageDenied();
 const group=!!match[2];
 const {data,error}=await db.from('signature_requests').select('id,company_id,quote_id,gruppo_firma_id,signed_pdf_path,status')
  .eq('company_id',quote.company_id).eq(group?'gruppo_firma_id':'id',match[3]);
 if(error||!Array.isArray(data)||!data.length||data.some((row:any)=>row.company_id!==quote.company_id||row.status!=='signed'||row.signed_pdf_path!==path)||!data.some((row:any)=>row.quote_id===quote.id))throw new CommercialStorageDenied();
 return true;
}
/** Internal generation has no JWT. Recheck both the live quote and each actual
 * storage source before privileged bytes or a signed URL can leave Storage.
 * JWT generation only uses the raw client for a verified canonical signed original. */
export function quoteStorageForActor(db:any,actorId:string,source:()=>{id?:string;company_id:string}|undefined,signatureFallback?:any){
 const storage=new Proxy(db.storage,{get(target,key,receiver){
  if(key!=='from'){const value=Reflect.get(target,key,receiver);return typeof value==='function'?value.bind(target):value;}
  return (bucket:string)=>{const api=target.from(bucket);return new Proxy(api,{get(object,method,objectReceiver){
   const value=Reflect.get(object,method,objectReceiver);
   if(method==='download'||method==='createSignedUrl')return async(path:string,...args:unknown[])=>{
    const quote=source();
    if(signatureFallback){
     // No general fallback on network, 403, missing object, or an arbitrary path.
     if(!quote?.id)return value.call(object,path,...args);
     if(!await signedOriginalSource(signatureFallback,{id:quote.id,company_id:quote.company_id},bucket,path))return value.call(object,path,...args);
    }else if(!quote?.id)throw new CommercialStorageDenied();
    const guard=signatureFallback??db;
    await assertCommercialDocumentActor(guard,{actorId,companyId:quote!.company_id,sourceType:'quote',sourceId:quote!.id!});
    await assertCommercialStorageActor(guard,{actorId,bucket,path});
    const selected=signatureFallback?signatureFallback.storage.from(bucket):object;
    return selected[method](path,...args);
   };
   return typeof value==='function'?value.bind(object):value;
  }});};
 }});
 return new Proxy(db,{get(target,key,receiver){if(key==='storage')return storage;const value=Reflect.get(target,key,receiver);return typeof value==='function'?value.bind(target):value;}});
}

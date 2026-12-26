import type { ResolvedIdentity } from "./identity.ts";
interface CapabilityClient {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>}
/** Derive only this tool grant after phone identity verification. Other role
 * grants, native administrators and workers keep their existing producer. */
export async function billingCapability(identity:Pick<ResolvedIdentity,"matched"|"kind"|"user_id"|"company_id"|"role_grants">,client:CapabilityClient){
 if(!identity.matched||identity.kind!=="ufficio"||!identity.user_id)return{grants:identity.role_grants,unavailable:false};
 const without=identity.role_grants.filter(grant=>grant!=="fatture.read");
 try{
  const {data,error}=await client.rpc("authorization_billing_whatsapp_allowed",{_company:identity.company_id,_actor:identity.user_id});
  if(error||typeof data!=="boolean")return{grants:without,unavailable:true};
  return{grants:data?[...without,"fatture.read"]:without,unavailable:false};
 }catch{return{grants:without,unavailable:true};}
}

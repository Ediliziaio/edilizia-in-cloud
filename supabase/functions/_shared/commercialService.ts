/** Legacy service-role tools require a verified actor, never the SQL owner's authority. */
export async function assertCommercialServiceSurface(db: {rpc: (name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>},companyId:string,actorId:string):Promise<void>{
  const {data,error}=await db.rpc("commercial_service_surface_allowed",{p_company_id:companyId,p_actor_id:actorId});
  if(error||data!==true)throw new Error("Questo strumento richiede una lettura con i permessi delle risorse commerciali dell’utente");
}

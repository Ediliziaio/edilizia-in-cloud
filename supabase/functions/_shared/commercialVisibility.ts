/** Restricts service-role DTOs using their persisted source and the actual authenticated actor. */
export async function commercialVisibleRows<T extends {id:string}>(db:any,actorId:string,companyId:string,table:string,rows:T[]):Promise<T[]>{
 if(!rows.length)return rows;
 const ids=rows.map(r=>r.id);
 const {data,error}=await db.rpc("commercial_service_visible_ids",{p_actor_id:actorId,p_company_id:companyId,p_table:table,p_ids:ids});
 if(error||!Array.isArray(data)||data.some(id=>!ids.includes(id)))throw new Error("Visibilità delle risorse commerciali non verificabile");
 const allowed=new Set(data);return rows.filter(r=>allowed.has(r.id));
}

import {supabase} from '@/integrations/supabase/client';
import {isCommercialFunctionMissing,normalizeCommercialCapabilities,type CommercialCapabilities} from './access';
export type CommercialRpcError={message?:string;code?:string};
export async function commercialRpc<T>(name:string,args:Record<string,unknown>):Promise<T>{const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:CommercialRpcError|null}>;const {data,error}=await rpc(name,args);if(error)throw error;return data as T;}
/** Only an absent atomic ACL migration and an inactive flag preserve legacy rows. */
async function legacySchema(companyId:string,error:unknown):Promise<boolean>{
 if(!isCommercialFunctionMissing(error))return false;
 const flags=await commercialRpc<{feature_key:string;is_enabled:boolean}[]>('resolve_company_features',{p_company_id:companyId});
 return !flags.some(flag=>flag.feature_key==='crm_advanced_access'&&flag.is_enabled);
}
export async function enrichCommercialOpportunities<T extends {id:string;pipeline_id?:string|null;value?:unknown;value_visible?:boolean}>(rows:T[],companyId:string):Promise<(T & {value_visible?:boolean;commercial_access?:CommercialCapabilities})[]>{
 if(!rows.length)return rows;
 if(rows.length>500){const batches:(T & {value_visible?:boolean;commercial_access?:CommercialCapabilities})[][]=[];for(let offset=0;offset<rows.length;offset+=500)batches.push(await enrichCommercialOpportunities(rows.slice(offset,offset+500),companyId));return batches.flat();}
 let resources:{id:string;actions:unknown;protect_values:boolean}[];
 try {const response=await commercialRpc<{resources:typeof resources}>('commercial_capabilities',{p_company_id:companyId,p_resource_type:'pipeline',p_resource_ids:[...new Set(rows.map(r=>r.pipeline_id).filter(Boolean))]});resources=response.resources;}
 catch(error){if(await legacySchema(companyId,error))return rows;throw error;}
 const values=await commercialRpc<{id:string;value:number|null;allowed:boolean}[]>('commercial_opportunity_values',{p_company_id:companyId,p_opportunity_ids:rows.map(r=>r.id)});
 const byPipeline=new Map(resources.map(resource=>[resource.id,normalizeCommercialCapabilities(resource.actions)]));const byId=new Map(values.map(value=>[value.id,value]));
 return rows.flatMap(row=>{const access=byPipeline.get(row.pipeline_id??'');if(!access?.view||!access.view_opportunities)return [];const value=byId.get(row.id);const visible=access.view_values&&value?.allowed===true;return [{...row,value:visible?value?.value??null:null,value_visible:visible,commercial_access:access}];});
}

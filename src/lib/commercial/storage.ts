import {supabase} from '@/integrations/supabase/client';
import {commercialRpc} from './api';
import {isCommercialFunctionMissing} from './access';
export type CommercialStorageSourceType='quote'|'order'|'survey'|'opportunity'|'contact'|'order_item'|'purchase_order'|'sal'|'signature_request'|'signature_group'|'fv_progetti'|'sr_progetti'|'sr_preventivi'|'fv_template_pdf'|'sr_template_pdf'|'company_catalog'|'personal_upload'|'rst_progetti'|'bgn_progetti'|'tet_progetti'|'clm_progetti'|'ele_progetti'|'idr_progetti'|'pav_progetti'|'pis_progetti'|'computo_preventivo_drafts';
export type CommercialStorageTarget={companyId:string;bucket:string;path:string;sourceType:CommercialStorageSourceType;sourceId?:string};
/** Register the actual source before the existing upload. No bucket or engine changes. */
export async function stageCommercialUpload(target:CommercialStorageTarget):Promise<string|null>{
 if(!target.companyId||!target.bucket||!target.path)throw new Error('Modifica non consentita');
 let sourceId=target.sourceId;
 if(target.sourceType==='personal_upload'){
  const {data,error}=await supabase.auth.getUser();if(error)throw error;
  if(!data.user?.id)throw new Error('Non autenticato');sourceId=data.user.id;
 }
 if(!sourceId)throw new Error('Modifica non consentita');
 try{const id=await commercialRpc<unknown>('commercial_storage_stage',{p_company_id:target.companyId,p_bucket:target.bucket,p_path:target.path,p_source_type:target.sourceType,p_source_id:sourceId});if(typeof id!=='string'||!id)throw new Error('Modifica non consentita');return id;}
 catch(error){
  if(!isCommercialFunctionMissing(error))throw error;
  const resolved=await commercialRpc<{feature_key:string;is_enabled:boolean}[]>('resolve_company_features',{p_company_id:target.companyId});
  if(!Array.isArray(resolved)||!resolved.some(flag=>flag.feature_key==='crm_advanced_access'&&flag.is_enabled===false))throw error;
  return null;
 }
}

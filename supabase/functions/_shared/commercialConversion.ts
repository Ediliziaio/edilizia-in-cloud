/** CAPI gets the booking's consent and attribution, never an older shared contact's. */
export async function commercialConversionContext(db:any,event:{company_id:string;entity_type:string;entity_id:string}){
 const {data,error}=await db.rpc('commercial_conversion_context',{p_company_id:event.company_id,p_entity_type:event.entity_type,p_entity_id:event.entity_id});
 if(error||!data||typeof data.allowed!=='boolean'||typeof data.scoped!=='boolean')throw new Error('Conversion authorization unavailable');
 return data;
}
export function applyCommercialConversion(context:any,fence:any){
 if(!fence.scoped)return context;
 const a=fence.attribution??{};
 const attribution={source:a.utm_source??(a.fbc||a.fbp||a.meta_campaign_id?'meta':'self_booking'),source_campaign_id:a.meta_campaign_id??null,attr_source:a.utm_source??null,attr_medium:a.utm_medium??null,attr_campaign:a.utm_campaign??null,attr_content:a.utm_content??null,meta_campaign_id:a.meta_campaign_id??null,meta_adset_id:a.meta_adset_id??null,meta_ad_id:a.meta_ad_id??null,fbc:a.fbc??null,fbp:a.fbp??null,meta_lead_id:null as null};
 return {...context,contact:context.contact?{...context.contact,...attribution}:null,entity:context.entity?{...context.entity,...attribution,value:fence.money_allowed?fence.value??context.entity.value:null}:null,opportunity:context.opportunity?{...context.opportunity,...attribution,value:fence.money_allowed?fence.value??context.opportunity.value:null}:null};
}

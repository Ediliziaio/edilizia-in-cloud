export type CommercialProviderProof={effectId?:string;effectLease?:string;action?:string};
export async function assertCommercialProviderWrite(db:any,input:{companyId:string;appointmentId:string;actorId?:string;effectId?:string;effectLease?:string;action?:string}):Promise<void>{
  if(input.effectId){
    const checked=await db.rpc("commercial_booking_effect_validate",{p_id:input.effectId,p_token:input.effectLease});
    if(checked.error||checked.data?.appointment?.id!==input.appointmentId||checked.data.appointment.company_id!==input.companyId)throw new Error("Effetto prenotazione scaduto o revocato");
    if(checked.data.effect?.kind!=="calendar_sync" || (input.action && (checked.data.effect.payload?.action??"push-event")!==input.action))throw new Error("Azione calendario diversa dall’effetto prenotazione");
  }
  const {data,error}=await db.rpc("commercial_provider_write_allowed",{p_company_id:input.companyId,p_appointment_id:input.appointmentId,p_actor_id:input.actorId??null});
  if(error||data!==true)throw new Error("Sincronizzazione non autorizzata per questa risorsa commerciale");
}

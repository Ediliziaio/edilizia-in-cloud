import {usePaymentsAuthorization} from "@/hooks/usePaymentsAuthorization";
import {paymentCommandRpc,type PaymentRpc} from "@/lib/authorization/paymentCommands";
import {supabase} from "@/integrations/supabase/client";
const native:PaymentRpc=(name,args)=>supabase.rpc(name as never,args as never) as never;
export function usePaymentCommandRpc(companyId?:string|null):PaymentRpc {
 const p=usePaymentsAuthorization();
 return(name,args)=>{
  const activity=(name==="registra_pagamenti_costi"?(args.p_storno?"reverseSpend":"spend"):name==="registra_pagamento_costo"&&args.p_banca?"link":["registra_incasso_singolo_idempotente","registra_incasso_quote_commesse","registra_bonifico_parlante","registra_bonifico_parlante_quote","registra_incasso_importato_idempotente","recupera_incasso_pendente","recupera_incasso_importato_pendente"].includes(name)?"receive"
   :["storna_incasso_atomico","annulla_pagamento_importata","annulla_incasso_scadenza","fattura_importata_torna_da_incassare"].includes(name)?"reverseReceipt"
   :["registra_pagamento_costo","registra_pagamento_costo_con_conto","registra_saldo_fattura_ricevuta"].includes(name)?"spend"
   :["storna_pagamenti_costo","annulla_saldo_fattura_ricevuta","pagamento_costo_annulla"].includes(name)?"reverseSpend"
   :["riconcilia_bonifico_fattura","riconcilia_bonifico_parlante","riconcilia_banca_quote_commesse","riconcilia_bonifico_parlante_quote","bank_conferma_ripartizione","tes_conferma_verificata","collega_pagamento_sal_fattura"].includes(name)?"link":null);
  if(p.scoped&&activity&&!p[activity])return Promise.resolve({data:null,error:{code:"42501",message:"Non hai il permesso di consultare questa sezione."}});
  return paymentCommandRpc(native,{...p,companyId},name,args);
 };
}

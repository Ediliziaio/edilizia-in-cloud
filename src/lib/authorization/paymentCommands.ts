export interface PaymentCommandScope {scoped:boolean;companyId?:string|null}
export interface PaymentRpcResult {data:unknown;error:{code?:string;message?:string}|null}
export type PaymentRpc=(name:string,args:Record<string,unknown>)=>PromiseLike<PaymentRpcResult>;
/** Keeps the old transport byte-for-byte for inherited users. The scoped
 * transport selects a finite native command and preserves its request key. */
export function paymentCommandRpc(native:PaymentRpc,scope:PaymentCommandScope,name:string,args:Record<string,unknown>):PromiseLike<PaymentRpcResult>{
 if(!scope.scoped)return native(name,args);
 const c=scope.companyId??args.p_company??args.p_company_id;
 const receiving=["registra_incasso_singolo_idempotente","registra_incasso_quote_commesse","registra_bonifico_parlante","registra_incasso_importato_idempotente"];
 const recovery=["recupera_incasso_pendente","recupera_incasso_importato_pendente"].includes(name);
 const sourceCommands=["registra_pagamenti_costi","pagamento_costo_annulla","collega_pagamento_sal_fattura"].includes(name);
 const mapped=sourceCommands||recovery||receiving.includes(name)||["storna_incasso_atomico","annulla_pagamento_importata","registra_pagamento_costo","registra_pagamento_costo_con_conto","storna_pagamenti_costo"].includes(name);
 if(!mapped)return native(name,args);
 if(typeof c!=="string"||!c)return Promise.resolve({data:null,error:{code:"42501",message:"Non hai il permesso di consultare questa sezione."}});
 if(name==="registra_pagamenti_costi")return native("authorization_payments_batch",{c,ids:args.p_ids,...(args.p_data?{payment_date:args.p_data}:{}),reversal:args.p_storno??false});
 if(name==="pagamento_costo_annulla")return native("authorization_payments_remove_cost",{c,m:args.p_movimento,version:args.p_versione});
 if(name==="collega_pagamento_sal_fattura")return native("authorization_payments_link_sal",{c,cost:args.p_costo,payment:args.p_pagamento});
 if(recovery)return native("authorization_payments_recover",{c,kind:name==="recupera_incasso_importato_pendente"?"invoice":"fiscal",source:args.p_invoice??args.p_doc,request:args.p_key});
 if(receiving.includes(name)){
  const imported=name==="registra_incasso_importato_idempotente",withholding=name==="registra_bonifico_parlante";
  return native("authorization_payments_receive",{c,kind:imported?"invoice":withholding?"withholding":name==="registra_incasso_quote_commesse"?"fiscal_allocations":"fiscal",
   source:args.p_invoice??args.p_doc??args.p_documento,request:args.p_key??args.p_richiesta,amount:args.p_importo??args.p_amount??args.p_lordo,
   method:args.p_metodo??null,payment_date:args.p_data,reference:args.p_ref??args.p_riferimento??null,note:args.p_note??null,
   options:withholding?{ritenuta:args.p_ritenuta,commissioni:args.p_commissioni,netto:args.p_netto,banca:args.p_banca,confermato:args.p_confermato}:{quote:args.p_quote??null}});
 }
 if(name==="storna_incasso_atomico"||name==="annulla_pagamento_importata")return native("authorization_payments_reverse_receipt",{c,kind:name==="annulla_pagamento_importata"?"invoice":"fiscal",source:args.p_payment_id??args.p_movimento_id});
 if(name==="storna_pagamenti_costo")return native("authorization_payments_reverse_spend",{c,cost:args.p_costo,...(args.p_data?{payment_date:args.p_data}:{})});
 return native("authorization_payments_spend",{c,cost:args.p_costo,request:args.p_richiesta,amount:args.p_importo??null,payment_date:args.p_data,method:args.p_metodo,reference:args.p_riferimento??null,bank:args.p_banca??null,existing:args.p_esistente??null,bank_account:args.p_conto_banca??null,liquidity_account:args.p_conto_liquidita??null});
}

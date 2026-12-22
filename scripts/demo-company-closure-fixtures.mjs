// Test-only data. Never persist as an archive or pass to an apply command.
import {C,uid} from './demo-company-closure.mjs';
const date='2025-01-15', marker='[DEMO 5.5M 2025 v1]';
const base=()=>({
 company:C,orders:[],quotes:[],order_items:[],quote_items:[],sal_records:[],sal_voci:[],
 order_installments:[],invoice_lines:[],invoices:[],documenti_fiscali:[],company_costs:[],
 fatture_ricevute:[],purchase_orders:[],bank_transactions:[],bank_reconciliations:[],
 prima_nota_entries:[],scadenze:[],invoice_payments:[],movimenti_cassa_native:[],
 fattura_ordine:[],anagrafiche_native:[],v_cg_costi_classificati:[],v_ordine_marginalita:[],
 bank_accounts:[{id:uid('test-account'),company_id:C,is_manual:true,external_account_id:'DEMO-2025'}]
});
export function syntheticClosure(name){
 const s=base();
 if(name==='cash-after'){s.scadenze=syntheticClosure('company-before').scadenze;return s;}
 if(name==='company-before'){
  s.documenti_fiscali.push({id:uid('other'),tipo:'fattura',data_emissione:date,imponibile_totale:30550,numero:'OTHER',stato:'emessa'});
  for(let i=1;i<=48;i++){
   const code=String(i).padStart(3,'0'),order_id=uid('test-order'+code),quote_id=uid('test-quote'+code);
   s.orders.push({id:order_id,quote_id,order_code:'DEMO-2025-'+code,total_amount:90000+i*600,vat_rate:10});
   s.quotes.push({id:quote_id,created_at:date});
   for(let j=0;j<6;j++){
    const line={unit_price:15000+i*100,quantity:1};
    s.order_items.push({...line,id:uid('item'+code+j),order_id,position:j});
    s.quote_items.push({...line,id:uid('quoteItem'+code+j),quote_id,sort_order:j});
   }
   for(let j=1;j<=3;j++){
    const numero='DEMO55-'+code+'-'+j+'/2025',id=uid(numero);
    s.documenti_fiscali.push({id,numero,righe:[{}],riepilogo_iva:[{}],scadenze_pagamento:[{}],ordine_id:order_id,trasmissione:'manuale',note_documento:'NON VALIDO AI FINI FISCALI',note_interne:marker,stato:'emessa',data_emissione:date,importo_pagato:0});
    s.invoices.push({id});
    s.invoice_lines.push({id:uid('line'+id),invoice_id:id});
    s.scadenze.push({id:uid('due'+id),invoice_id:id});
    s.order_installments.push({id:uid('rate'+id),order_id,invoice_id:id,documento_fiscale_id:id,position:j});
    if(j<3||i<=12){
     const sal_id=uid('sal'+id);
     s.sal_records.push({id:sal_id,order_id});
     s.sal_voci.push({id:uid('voce'+id),sal_id,percentuale_avanzamento:[30,70,100][j-1]});
    }
   }
  }
 }else if(name==='finance-before'){
  for(let i=0;i<18;i++){
   const month='2025-'+String(i%9+1).padStart(2,'0'),entry_date=month+'-10';
   const parts=i<13?[70,30]:[100];
   s.company_costs.push({id:uid('wage'+i),name:'DEMO · '+(i<9?'stipendi':'INPS')+' '+month,notes:marker,paid_date:entry_date,is_paid:true,amount:100,vat_rate:0});
   parts.forEach((amount,j)=>s.prima_nota_entries.push({id:uid('wagePN'+i+'-'+j),entry_date,notes:marker,description:i>=9?'Contributi datore simulati':j?'Trattenute simulate':'Stipendi netti',category:'stipendi',direction:'uscita',amount}));
  }
  for(let i=0;i<34;i++)s.prima_nota_entries.push({id:uid('pn'+i),entry_date:date,direction:'entrata',amount:100,invoice_id:i<26?uid('inv'+i):null,category:'altro'});
  for(let i=0;i<2;i++)s.bank_accounts.push({id:uid('account'+i),display_name:'Test '+i});
  for(let i=0;i<19;i++)s.bank_transactions.push({id:uid('bank'+i),source:'manual',external_transaction_id:'DEMO2-'+i,account_id:uid('account'+i%2),booking_date:date,category:i<18?'giroconto':'altro',description:'Giroconto '+Math.floor(i/2),amount:i%2?100:-100});
 }else if(name==='paid-costs-before'){
  for(let i=0;i<38;i++){
   const purchase_order_id=i<3?uid('po'+i):null;
   const cost={id:uid('cost'+i),company_id:C,purchase_order_id,supplier_id:uid('supplier'+i),amount:100,vat_rate:22,is_paid:true,paid_date:i<19?date:null,due_date:date,category:i>=19?'f24':'materiali',name:'Test '+i};
   s.company_costs.push(cost);
   if(i>=19)continue;
   if(purchase_order_id)s.company_costs.push({...cost,id:uid('balance'+i),notes:'[DEMO CFO 2026-09 v1]',paid_date:null,is_paid:false});
   s.fatture_ricevute.push({id:uid('receipt'+i),company_id:C,company_cost_id:cost.id,purchase_order_id,data_fattura:date,numero_fattura:'ACQ-DEMO-'+i,imponibile_totale:i<3?200:100,totale_documento:i<3?244:122});
  }
 }else throw Error('Unknown fixture '+name);
 return s;
}

import {readFileSync} from "node:fs";
export function ledgerBankHistoryFunction(file:string,name:string){
 const history=readFileSync(`supabase/migrations/${file}.sql`,"utf8");const start=history.toLowerCase().indexOf(`create or replace function ${name}(`);
 if(start<0)throw Error(`Missing native history ${name}`);
 const rest=history.slice(start);const delimiter=/\bas\s+(\$\w*\$)/i.exec(rest);
 if(!delimiter)throw Error(`Missing native history delimiter ${name}`);
 return rest.slice(0,rest.indexOf(delimiter[1],delimiter.index+delimiter[0].length)+delimiter[1].length)+";";
}
export function ledgerBankCanonicalFunctions(){
 const proof=ledgerBankHistoryFunction("20290316140000_bank_movimenti_workspace_ripartizioni","public.bank_scollega_pagamento");
 const split=ledgerBankHistoryFunction("20290419120000_tesoreria_fornitori_e_prove","public.scollega_riga_ripartita");
 const addition=readFileSync("supabase/migrations/20290504093000_acconti_fornitori_da_banca.sql","utf8");
 const start=addition.indexOf("$s$  IF rc.payment_source->>'tipo'='quota_fornitore' THEN")+3;
 const branch=addition.slice(start,addition.indexOf("$s$||ancora)",start));
 if(!branch.startsWith("  IF")||!branch.endsWith("\n\n"))throw Error("Native bank quota amendment changed");
 return {
  access:ledgerBankHistoryFunction("20290316140000_bank_movimenti_workspace_ripartizioni","private.bank_operativa_access"),
  difference:ledgerBankHistoryFunction("20290317090000_bank_riconciliazione_lotti","private.bank_reverse_difference"),
  proof:proof.replace("RETURN jsonb_build_object('tipo','pagamento_esistente','pagamento_conservato',true);","IF private.bank_reverse_difference(r.prima_nota_id) THEN RETURN jsonb_build_object('tipo','differenza','pagamento_conservato',false);END IF;\n RETURN jsonb_build_object('tipo','pagamento_esistente','pagamento_conservato',true);"),
  split:split.replace("  IF rc.payment_source->>'tipo' IN ('prova', 'rata_fornitore', 'ricevuta') THEN",branch+"  IF rc.payment_source->>'tipo' IN ('prova', 'rata_fornitore', 'ricevuta') THEN"),
 };
}

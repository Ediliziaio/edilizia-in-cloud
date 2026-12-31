import { expect, it } from "vitest";
import { riscontriDistyra } from "../../../supabase/functions/_shared/distyra";
it("recupera il lato corretto e non interpreta la causale come identità",()=>{
  const t = {counterparty_name:"  ", creditor:{name:"Alfa",iban:"A"}, debtor_name:"Beta",
    descriptor:"Bonifico SEPA",end_to_end_id:"REF-1234",remittance_information:["Fattura","12/A"]};
  expect(riscontriDistyra(t,true)).toEqual({nome:"Alfa",iban:"A",riferimento:"REF-1234",descrizione:"Fattura 12/A"});
  expect(riscontriDistyra(t,false)).toMatchObject({nome:"Beta",iban:null});
  expect(riscontriDistyra({descriptor:"Bonifico SEPA"},false).nome).toBeNull();
});

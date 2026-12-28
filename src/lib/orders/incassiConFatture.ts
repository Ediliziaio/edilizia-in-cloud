import { incassiDellaCommessa } from './incassiCommessa';
import { calculateInstallmentCollections, grossToNetAmount } from '@/lib/commissions';
import { documentoConIncassi, riepilogoFattureCommessa, type FatturaCommessa } from './fattureCommessa';
import { documentoDellaRata } from './documentoRata';
/** Una sola fonte per ogni incasso: fatture collegate + rate storiche prive di fattura. */
export function incassiConFatture(input:Parameters<typeof incassiDellaCommessa>[0],documents:FatturaCommessa[]) {
 const fatture=riepilogoFattureCommessa(documents);
 if (fatture.incassato == null || fatture.residuo == null) return null;
 const base=incassiDellaCommessa(input);
 const collections=calculateInstallmentCollections({...input,totaleLordo:input.totalePattuitoLordo,financingCost:input.paymentType==='financing'?input.financingCost:0,includeFinancing:true});
 const giaSulPiano=input.installments.reduce((sum,r,i)=>sum+(documentoDellaRata(r,documents)?collections[i]:0),0);
 const actual=Math.round((base.incassatoLordo-giaSulPiano+fatture.incassato)*100)/100;
 // Split payment e ritenute: quella parte il cliente la versa allo Stato, non è da incassare.
 const nonEsigibile=documents.reduce((s,f)=>s+(documentoConIncassi(f)&&f.totale_documento!=null&&f.totale_da_pagare!=null&&(f.importo_associato==null||f.importo_associato>=f.totale_da_pagare-0.01)?Math.max(0,f.totale_documento-f.totale_da_pagare):0),0);
 // Le fatture extra senza rata possono avere un residuo anche a piano saldato.
 // Non sommare due volte il medesimo credito già compreso nel contratto.
 return {...base,incassatoLordo:actual,incassatoNetto:grossToNetAmount(actual,input.vatRate),daIncassareLordo:Math.max(fatture.residuo,0,Math.round((base.totaleLordo-actual-nonEsigibile)*100)/100)};
}

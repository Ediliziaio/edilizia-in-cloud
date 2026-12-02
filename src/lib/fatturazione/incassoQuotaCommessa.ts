/** An invoice split across jobs shows only the share assigned to this job. */
export function incassoQuotaCommessa(f:{totale_da_pagare:number;totale_documento?:number|null;importo_pagato?:number;importo_associato?:number|null;stornato?:number;credito_quota?:number;incassato_quota?:number}) {
 // Per le fatture native emesse il server distribuisce gli eventuali centesimi
 // su tutte le commesse: riusiamo esattamente quella proiezione canonica.
 if (f.credito_quota != null && f.incassato_quota != null) {
   const credito = Number(f.credito_quota), pagato = Number(f.incassato_quota);
   return {incassato:pagato,residuo:Math.round((credito-pagato+Number.EPSILON)*100)/100};
 }
 const totale=Math.max(0,Number(f.totale_da_pagare)||0);
 // Le quote sono sul lordo del documento, mentre il credito può essere ridotto
 // da ritenuta o split payment: usare il credito come denominatore sovrastima.
 const lordo=Math.abs(Number(f.totale_documento ?? f.totale_da_pagare)||0);
 const quota=f.importo_associato==null?1:lordo>0?Math.min(1,Math.max(0,Number(f.importo_associato)/lordo)):0;
 const credito=Math.max(0,totale-Math.max(0,Number(f.stornato)||0));const pagato=Math.min(credito,Math.max(0,Number(f.importo_pagato)||0));
 const round=(v:number)=>Math.round((v+Number.EPSILON)*100)/100;
 return {incassato:round(pagato*quota),residuo:round((credito-pagato)*quota)};
}

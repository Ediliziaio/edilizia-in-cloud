import type {Riga} from "./verificaEstere";

export const gruppi = ["Coppie importabili","PDF da controllare","Acconti e cambi","Possibili duplicati","Da separare","Altre verifiche"] as const;
export type Gruppo = typeof gruppi[number];
export function dataDocumento(raw:string){
 const m=raw.toLowerCase().trim().match(/^(\d{1,2}) ([a-z]{3})\.? (\d{4})$/);
 const mese=m?"gen feb mar apr mag giu lug ago set ott nov dic".split(" ").indexOf(m[2])+1:0;
 const iso=m&&mese?[m[3],String(mese).padStart(2,"0"),m[1].padStart(2,"0")].join("-"):raw;
 return /^\d{4}-\d\d-\d\d$/.test(iso)&&Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso?iso:"";
}
export function gruppoRiesame(r:Riga,importabili:Set<Riga>,registro:Record<string,number>):Gruppo{
 if(importabili.has(r))return gruppi[0];
 if(["Copia identica","Numero ripetuto","Confrontare originali"].includes(r.stato)||registro[r.numero.toUpperCase()]>0)return gruppi[3];
 if(["Pagamento fallito","Possibile proforma","PDF multiplo"].includes(r.stato))return gruppi[4];
 if(r.stato==="Verificare cambio"||r.stato==="Verificare acconti e valuta"||r.riscontro)return gruppi[2];
 if(r.tipo==="pdf"&&r.stato==="Verificare servizio"&&r.numero&&r.valuta==="EUR"&&dataDocumento(r.data)&&/^\d+([.]\d{1,2})?$/.test(r.importo)&&Number(r.importo)>0)return gruppi[1];
 return gruppi[5];
}

export function esportaRiesame(rows:Riga[],gruppo:(r:Riga)=>Gruppo){
 const campo=(v:string)=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';
 const dati=rows.map(r=>[r.nome,r.hash,gruppo(r),r.stato,r.numero,dataDocumento(r.data)||r.data,r.importo.replace(".",","),r.valuta,r.pagato??"",r.riscontro??"",r.revisione??"Da esaminare",r.collegati.join(" "),r.simulazione?(r.simulazione.netto?"Saldo netto":"Lordo"):"",r.simulazione?.valuta??"",r.simulazione?.totale??"",r.simulazione?.anticipi??"",r.simulazione?.addebiti??"",r.simulazione?.crediti??"",r.simulazione?.data??"",r.simulazione?.tasso??"",r.simulazione?.esito??""]);
 return "\uFEFF"+[["File","SHA256","Gruppo","Esito","Numero","Data","Totale","Valuta","Pagato","Riscontro","Revisione","Collegamenti nel lotto","Base","Valuta simulata","Importo di partenza","Anticipi","Addebiti","Crediti","Data cambio","Cambio manuale o CSV","Saldo simulato"],...dati].map(row=>row.map(campo).join(";")).join("\r\n");
}

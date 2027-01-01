import {leggiUbl,riferimentiPdf} from "./letturaUbl";
import {scadenzaEstera} from "./scadenzaEstera";
import {leggiCedente,type CedenteEstero} from "./anagraficaEstere";
export type Riga = {
  riferimenti?:ReturnType<typeof riferimentiPdf>;
  scadenza?:string;
  cedente?:CedenteEstero;
  ordineEstero?:string; finale?:boolean; confrontoProforma?:string; serie?:string; transazioneMeta?:string; saldoIndicato?:string; possibileAcconto?:boolean;
  simulazione?:{netto:boolean;valuta:string;totale:string;anticipi:string;crediti:string;addebiti:string;data:string;tasso:string;storico:string;esito:string};
  revisione?:string; riscontro?:string; pagato?:string; ocr?:string; file?:Blob; parti?:{numero:string;indici:number[]}[]; netto?:string; iva?:string; nome:string; hash:string; tipo:string; gruppo:string; numero:string; data:string;
  importo:string; valuta:string; stato:string; collegati:number[];
}
export function leggi(nome:string, hash:string, testo:string):Riga {
  const tipo=nome.split(".").pop()?.toLowerCase()??"";
  const r:Riga={nome,hash,tipo,gruppo:"Altro",numero:"",data:"",importo:"",valuta:"",stato:"Revisione manuale",collegati:[]};
  const s=testo.replace(/\s+/g," ").trim();
  if(tipo==="pdf"){r.cedente=leggiCedente(s);r.riferimenti=riferimentiPdf(s);r.scadenza=scadenzaEstera(s)||undefined;}
  const campo=(re:RegExp)=>s.match(re)?.[1]?.trim()??"";
  const euro=(v:string)=>v.replace(/\s/g,"").replace(/\.(?=.*,)/g,"").replace(",",".");
  if(tipo==="pdf"&&/FATTURA (?:PROFORMA|FINAL[AE])/i.test(s)){
    const ordini=new Set(s.toUpperCase().match(/\b(?:HS)?IT\d{3,}\b/g));
    const id=campo(/C\.I\.F\.:\s*([A-Z]{2}\s*\d{6,12})\b/i);
    if(id&&ordini.size===1){
      r.ordineEstero=id.replace(/\s/g,"").toUpperCase()+"|"+[...ordini][0];
      r.finale=/FATTURA FINAL[AE]/i.test(s)&&!/pro.?forma/i.test(s);
    }
  }
  const doppio=s.match(/Totale da pagare\s+([\d.]+)\s+LEI\s*\/\s*([\d.]+)\s+EURO/i)
    ??s.match(/Totale da pagare LEI \/ ([\d.]+) ([\d.]+) EURO/i);
  const romeno=s.match(/Totale da\s+([\d.,]+)\s+EUR\b/i)
    ??s.match(/([\d.,]+) EUR \([\d.,]+ Lei\) Totale da pagare/i);
  if(doppio)r.riscontro="Totale da pagare "+doppio[1]+" RON / "+doppio[2]+" EUR. Verifica la valuta e gli anticipi già scalati. Non sommare i due valori.";
  else if(romeno)r.riscontro="Totale da verificare "+romeno[1]+" EUR. Controlla se comprende anticipi.";
  if(doppio||romeno){
    const importo=doppio?.[2]??romeno?.[1];
    if(importo&&/^\d+([.,]\d{1,2})?$/.test(importo))r.saldoIndicato=importo.replace(".",",");
  }
  if(tipo==="pdf"&&doppio){
    const totali=[...s.matchAll(/Totale da pagare/gi)];
    const acconto=/\bAvans\b/i.test(s)&&/\bAcconto\b/i.test(s);
    if(acconto){
      r.possibileAcconto=true;
      const intestazioni=[...s.matchAll(/COTA TVA:\s*%\s*0\s+(\d{1,12})\s+([A-Z][A-Z0-9]{1,9})\s+(\d{2})\.(\d{2})\.(\d{4})\b/gi)];
      if(intestazioni.length===1&&/FATTURA FISCALE/i.test(s)&&!/pro.?forma/i.test(s)){
        const [,numero,serie,g,m,a]=intestazioni[0];
        const iso=a+"-"+m+"-"+g;
        if(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso){
          r.numero=numero;r.serie=serie;r.data=iso;
        }
      }
    }
    if(totali.length!==1||!doppio.slice(1).every(v=>/^\d+(?:\.\d{1,2})?$/.test(v)&&Number(v)>0)){
      r.saldoIndicato=undefined;
      r.riscontro="Totali in doppia valuta da separare o verificare sull’originale.";
    }else if(acconto){
      r.riscontro="Possibile fattura di acconto · "+doppio[2]+" EUR / "+doppio[1]+" RON. Un solo importo espresso in due valute. Verifica contratto, fattura finale e pagamento prima di compensare.";
    }
  }
  if(tipo==="xml"){
    if(/<!DOCTYPE/i.test(testo)) throw Error();
    const xml=new DOMParser().parseFromString(testo,"application/xml");
    const tipi=Array.from(xml.getElementsByTagNameNS("*","TipoDocumento"),el=>el.textContent?.trim());
    if(tipi.some(t=>/^TD1[6-9]$/.test(t??""))){
      r.stato="Integrazione di ritorno · non registrare come costo";
      return r;
    }
    const h=xml.querySelector("invoice > head");
    if(xml.querySelector("parsererror")) throw Error();
    if(leggiUbl(xml,r))return r;
    const get=(k:string)=>h?.querySelector(k)?.textContent?.trim()??"";
    if(get("ISSUED_COMPANY")==="DRU"){
      r.gruppo="Drutex";
      r.numero=get("INVOICE_NO");
      r.data=(get("ISSUED_DATE")||get("INVOICE_DATE")).slice(0,10);
      r.valuta=get("CURRENCY");
      r.importo=get("GROSS_AMOUNT");
      r.netto=get("NET_AMOUNT");r.iva=get("VAT_AMOUNT");
      r.stato="XML senza PDF";
    } else r.stato="Formato XML da verificare";
  } else if(tipo!=="pdf"||!s) r.stato="Foto o scansione · verifica originale";
  else if(/pro.?forma/i.test(s)) {
    r.stato="Possibile proforma";
    r.riscontro="Cerca la fattura definitiva e confronta i riferimenti. Questo file resta escluso dalla bozza.";
  }
  else if(/\b(credit note|nota di credito|gutschrift)\b/i.test(s))r.stato="Rettifica · collega la fattura originale";
  else if(/Meta Platforms/i.test(s)){
    r.gruppo="Meta";
    const ids=new Set(s.match(/\b\d{10,}-\d{6,}\b/g));
    if(ids.size===1&&/ID della transazione/i.test(s))r.transazioneMeta=[...ids][0];
    r.numero=campo(/Num\.\s*fattura\s*(FBADS-[\w-]+)/i);
    r.data=campo(/Data pagamento\/fattura\s*(\d+ \w+ \d{4})/i);
    r.importo=euro(campo(/([\d.,]+)\s*€\s*\(EUR\)/));
    r.valuta=r.importo?"EUR":"";
    r.stato=/Operazione non riuscita/i.test(s)?"Pagamento fallito":!r.numero?"Numero assente":"Verificare servizio";
  } else if(/Google (Ireland|LLC|Cloud)|Amazon (EU|Web Services|Digital)/i.test(s)){
    const google=/Google (Ireland|LLC|Cloud)/i.test(s);
    r.gruppo=google?"Google":"Amazon";
    const candidati=[...new Set(Array.from(s.matchAll(/(?:invoice (?:number|no\.)|numero (?:di )?fattura)\s*[:#]?\s*([\w/-]*\d[\w/-]*)/gi),m=>m[1]))];
    r.numero=candidati.join(" | ");
    const valute=[...new Set(s.match(/\b(?:USD|EUR|GBP|CHF|PLN|RON)\b/g))];
    r.valuta=valute.length===1?valute[0]:"";
    r.stato=candidati.length>1?"PDF multiplo":!r.numero?"Numero assente":"Verificare fornitore e acquisto";
  } else if(/DRUTEX/i.test(s)){
    r.gruppo="Drutex";
    r.numero=campo(/\b(F[WP]\d{8,})\b/);
    r.data=campo(/(?:Data Creaz Fatt(?: Nr)?|Invoice Date)\s*(\d{4}-\d\d-\d\d)/);
    r.importo=euro(campo(/Totale dovuto:\s*([\d ,]+) EUR/)||campo(/\bTotal\s+([\d ,]+?)\s+0,00/));
    r.valuta=/\bEUR\b/.test(s)?"EUR":"";
  } else if(s.includes("FUE/")){
    r.gruppo="Eko-Okna";
    r.numero=[...new Set(s.match(/FUE\/[A-Z0-9/]+/g))].join(" | ");
    if(r.numero.includes("|")) r.stato="PDF multiplo";
  } else if(/FACTURA FISCALA/i.test(s)) r.stato="Verificare acconti e valuta";
  else if(/\bCHF\b/.test(s)){r.valuta="CHF";r.stato="Verificare cambio";
    r.data=campo(/\bData:\s*(\d{2}\/\d{2}\/\d{4})/).split("/").reverse().join("-");
    r.importo=euro(campo(/\bTotale\s+([\d.,’']+)\s*CHF/).replace(/[’']/g,""));
    r.pagato=euro(campo(/\bPagato\s+([\d.,’']+)\s*CHF/).replace(/[’']/g,""));
  }
  else if(/\b(?:RF19|RF21)\b/.test(s)) r.stato="Verificare Paese";
  return r;
}

export function confronta(input:Riga[]){
  const righe=input.map(r=>({...r,collegati:[] as number[]}));
  const hash=new Map<string,number>(), numeri=new Map<string,number[]>();
  righe.forEach((r,i)=>{
    const copia=hash.get(r.hash);
    if(r.hash && copia!==undefined){
      r.stato="Copia identica";r.collegati=[copia+1];return;
    }
    hash.set(r.hash,i);
    if(!r.numero||r.stato==="Pagamento fallito")return;
    for(const n of r.numero.split(" | ")){
      const key=r.gruppo==="UBL"?[r.gruppo,r.cedente?.paese,r.cedente?.partitaIva,r.stato,n].join("|"):r.gruppo+"|"+n;
      numeri.set(key,[...(numeri.get(key)??[]),i]);
    }
  });
  for(const ids of numeri.values()){
    if(ids.length<2)continue;
    const a=righe[ids[0]];
    const coppia=ids.length===2 && a.gruppo==="Drutex" && a.tipo!==righe[ids[1]].tipo;
    const coerenti=ids.every(i=>{
      const b=righe[i];
      return b.data && b.data===a.data && b.valuta && b.valuta===a.valuta &&
        /^\d+(?:\.\d+)?$/.test(b.importo) && Number(b.importo)>0 && Number(b.importo)===Number(a.importo);
    });
    for(const i of ids){
      const r=righe[i];
      if(coerenti&&ids.length===2&&a.gruppo==="Meta"&&a.transazioneMeta&&r.stato!=="Pagamento fallito"){
        const altra=righe[ids[1]];
        if(altra.transazioneMeta)r.riscontro=a.transazioneMeta===altra.transazioneMeta
          ?"Stessa transazione, numero, data e importo. Verifica gli originali e registra una sola fattura."
          :"Transazioni diverse con lo stesso numero. Verifica entrambi gli originali.";
      }
      r.collegati.push(...ids.filter(j=>j!==i).map(j=>j+1));
      if(r.stato!=="PDF multiplo")r.stato=coppia?(coerenti?"Coppia PDF/XML":"Coppia da verificare"):
        (coerenti?"Numero ripetuto":"Confrontare originali");
    }
  }
  const finali=righe.filter(x=>x.finale&&x.ordineEstero);
  for(const r of righe){
    if(r.stato!=="Possibile proforma")continue;
    const candidate=finali.filter(x=>x.ordineEstero===r.ordineEstero);
    r.confrontoProforma=candidate.length
      ?"Possibile definitiva per lo stesso fornitore e ordine. Verifica gli importi in "+candidate.map(x=>"#"+(righe.indexOf(x)+1)).join(", ")+"."
      :"Nessuna definitiva abbinata automaticamente nel lotto. Controlla i riferimenti.";
  }
  return righe;
}

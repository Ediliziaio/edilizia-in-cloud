import {avvisi,nuovoId,spostaGiorno,type Giornata,type Intervento} from "./giornata";

type Previsione={code:number;precip:number};
export function allertaMeteo(m?:Previsione){
 if(!m)return "";
 if(m.code>=95)return "Temporali";
 if([71,73,75,77,85,86].includes(m.code))return "Neve";
 if([56,57,66,67].includes(m.code))return "Precipitazioni gelate";
 return m.precip>=5||[65,82].includes(m.code)?"Pioggia":"";
}

export function creaTurno(g:Giornata,domani:Giornata,i:Intervento,da:string,a:string,nuovo:boolean){
 const ora=/^([01]\d|2[0-3]):[0-5]\d$/;
 if(!ora.test(da)||!ora.test(a)||da<=a||a==="00:00"||domani.giorno!==spostaGiorno(g.giorno,1))
   throw Error("Indica un turno che termina dopo la mezzanotte del giorno seguente.");
 if(!nuovo&&!g.interventi.some(x=>x.id===i.id))throw Error("La scheda è cambiata.");
 const sera:Intervento={...i,inizio:da,fine:"24:00",momento:null};
 const alba:Intervento={...i,id:nuovoId(),inizio:"00:00",fine:a,momento:null};
 const giorni=[
  {...g,interventi:nuovo?[...g.interventi,sera]:g.interventi.map(x=>x.id===i.id?sera:x)},
  {...domani,interventi:[...domani.interventi,alba]}
 ];
 for(const [k,d] of giorni.entries()){
   const turno=k?alba:sera;
   // Un altro lavoro senza ora di fine non è un impegno certo: avvisa sulla scheda, qui non ferma il turno.
   const conflitto=avvisi(d,new Set()).find(x=>"interventi" in x&&!x.presunto&&x.interventi.includes(turno.id));
   if(conflitto)throw Error((conflitto.tipo==="doppio_mezzo"?"Mezzo già impegnato":"Persona già impegnata")+" il "+d.giorno.split("-").reverse().join("/"));
   if(d.interventi.some(x=>x.id!==turno.id&&x.orderId===turno.orderId&&x.titolo===turno.titolo&&x.inizio===turno.inizio&&x.fine===turno.fine))throw Error("Questa fascia è già in programma. Verifica la scheda esistente.");
 }
 return giorni;
}

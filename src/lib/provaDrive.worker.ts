import {indicizzaCommesseDrive,interpretaDrive,risultatiDriveAI} from "./ricercaDriveAI";

import {buildMediaLibraryItem, creaRicercaDrive} from "./mediaLibrary";

const start = performance.now();
const indice=indicizzaCommesseDrive(Array.from({length:250},(_,i)=>({
  id:String(i),order_code:"C"+String(i).padStart(4,"0"),
  description:["Ristrutturazione copertura","Impianto solare","Posa infissi","Isolamento facciata","Rinnovo bagno"][i%5],
})));
const items = Array.from({length:50000}, (_,i)=>buildMediaLibraryItem({
  id:"demo-"+i, source:"attachment",status:"attached",
  fileName:["Verbale di cantiere","Rilievo","Preventivo","Computo metrico","DDT"][i%5]+" "+String(i+1).padStart(5,"0")+[".pdf",".jpg",".pdf",".xlsx",".pdf"][i%5],
  linkedEntityTable:"orders", linkedEntityId:String(Math.floor(i/5)%250),
  linkedEntityLabel:"Commessa C"+String(Math.floor(i/5)%250).padStart(4,"0"),
  createdAt:new Date(Date.UTC(2026,11,15)-i*600000).toISOString(),
  fileSize:1024+((i*73511)%15100000),
}));
let ordine="recenti";
let cerca=creaRicercaDrive(items,"",ordine);
const inizio=Math.round(performance.now()-start);
self.onmessage=({data})=>{
  const t=performance.now();
  if (data.ordine!==ordine) {
    ordine=data.ordine;
    cerca=creaRicercaDrive(items,"",ordine);
  }
  const piano=data.ai && data.query.trim()?interpretaDrive(data.query):null;
  const elenco=piano?risultatiDriveAI(cerca,piano,indice.cerca(piano.residuo)):cerca(data.query);
  const offset=data.pagina*50;
  self.postMessage({id:data.id, items:elenco.slice(offset,offset+50), totale:elenco.length,inizio,ms:Math.round(performance.now()-t)});
};

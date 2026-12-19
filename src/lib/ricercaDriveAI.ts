import {dataDrive,formatoDrive, type MediaLibraryItem} from "./mediaLibrary";

const mesi = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(" ");
const definizioni = [
  ["DDT",/\b(?:document[oi] di trasporto|boll[ae](?: di consegna)?|ddt)\b/g,/\b(ddt|bolla|bolle|document[oi] di trasporto)\b/],
  ["Fatture",/\b(?:fattur[ae]|invoice)\b/g,/\b(fattur[ae]|invoice|fatturazione)\b/],
  ["Preventivi",/\b(?:preventiv[oi]|offert[ae])\b/g,/\b(preventiv[oi]|offert[ae]|quote|off)\b/],
  ["Verbali",/\bverbal[ei]\b/g,/\bverbal[ei]\b/],
  ["Computi",/\bcomput[oi](?: metric[oi])?\b/g,/\bcomput[oi]\b/],
  ["SAL",/\b(?:sal|stat[oi] (?:di )?avanzamento(?: lavori)?)\b/g,/\bsal\b|avanzamento lavori/],
  ["Contratti",/\bcontratt[oi]\b/g,/\bcontratt[oi]\b/],
  ["Rilievi",/\briliev[oi]\b/g,/\briliev[oi]\b/],
] as const;
const normalizza=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/[^\p{L}\d]+/gu," ").trim();
export function interpretaDrive(input:string, oggi=new Date()){
  let testo=normalizza(input).slice(0,500);
  const etichette:string[]=[];
  const tipi:RegExp[]=[];
  for(const [etichetta,re,match] of definizioni){
    testo=testo.replace(re,()=>{if(!tipi.includes(match)){tipi.push(match);etichette.push(etichetta);}return " ";});
  }
  const formati=new Set<string>();
  for (const [nome,re] of [["Immagini",/\b(?:foto(?:grafie)?|immagin[ei]|scatti)\b/g],["PDF",/\bpdf\b/g],["Video",/\bvideo\b/g],["Office",/\b(?:excel|word|office)\b/g]] as const) {
    testo=testo.replace(re,()=>{formati.add(nome);return " ";});
  }
  etichette.push(...formati);
  const adesso=dataDrive(oggi.toISOString());
  let periodo="";
  const relativo=testo.match(/\b(oggi|ieri|questo mese|mese scorso|scorso mese|quest anno|anno scorso)\b/)?.[0];
  const mese=mesi.findIndex(m=>testo.split(/\s+/).includes(m));
  const anno=testo.match(/\b(?:19|20)\d{2}\b/)?.[0];
  if(relativo){
    const data=new Date(adesso+"T12:00:00Z");
    if(relativo==="ieri") data.setUTCDate(data.getUTCDate()-1);
    if(relativo.includes("mese")&&relativo.includes("scorso"))data.setUTCMonth(data.getUTCMonth()-1,1);
    if(relativo==="anno scorso")data.setUTCFullYear(data.getUTCFullYear()-1);
    periodo=data.toISOString().slice(0,relativo.includes("anno")?4:relativo.includes("mese")?7:10);
    testo=testo.replace(relativo," ");
    etichette.push(relativo);
  } else if(mese>=0||anno){
    periodo=(anno??adesso.slice(0,4))+(mese>=0?"-"+String(mese+1).padStart(2,"0"):"");
    if(mese>=0)testo=testo.replace(mesi[mese]," ");
    if(anno)testo=testo.replace(anno," ");
    etichette.push(periodo);
  }
  const senza=/\bsenza (?:commessa|collegamento)\b/.test(testo);
  if(senza){etichette.push("Senza collegamento");testo=testo.replace(/\bsenza (?:commessa|collegamento)\b/," ");}
  const termini=testo.split(/\s+/).filter(p=>p&&!/^(cercami|cerca|mostrami|mostra|trovami|trova|fammi|vedere|voglio|vorrei|tutte|tutti|tutto|documenti|documento|file|cantiere|commessa|del|delle|della|dell|dei|degli|da|dalla|di|a|la|il|i|le|lo|gli|l|in|con|per|un|una|su|nel|nella|al|alla|e|o|relativ[ei]|caricat[ei]|ricevut[ei])$/.test(p));
  const residuo=termini.join(" ");
  if(residuo) etichette.push(residuo);
  const accetta=(item:MediaLibraryItem)=>{
    if(senza && (item.linkedEntityId||item.linkedEntityLabel))return false;
    if(formati.size && !formati.has(formatoDrive(item)))return false;
    if(periodo&&!dataDrive(item.lastActivityAt).startsWith(periodo))return false;
    if(!tipi.length)return true;
    const tipo=normalizza([item.fileName,item.docType,item.docSubtype,item.integrationLabel].join(" "));
    return tipi.some(re=>re.test(tipo));
  };
  return {residuo,etichette,accetta};
}
export type RiferimentoDrive={entity_type:string;entity_id:string};
export function risultatiDriveAI(cerca:(q:string)=>MediaLibraryItem[],piano:ReturnType<typeof interpretaDrive>,riferimenti:RiferimentoDrive[]=[]){
  if(!piano.etichette.length)return [];
  const diretti=cerca(piano.residuo).filter(piano.accetta);
  if(!piano.residuo||!riferimenti.length)return diretti;
  const tabelle:Record<string,string>={order:"orders",opportunity:"marketing_opportunities",invoice:"invoices",supplier:"suppliers",subcontractor:"subcontractors"};
  const chiavi=new Set(riferimenti.filter(r=>Object.hasOwn(tabelle,r.entity_type)&&r.entity_id).map(r=>tabelle[r.entity_type]+":"+r.entity_id));
  const inclusi=new Set(diretti.map(i=>i.id));
  const pertinenti=cerca("").filter(i=>!inclusi.has(i.id)&&i.linkedEntityId&&chiavi.has(i.linkedEntityTable+":"+i.linkedEntityId)&&piano.accetta(i));
  return [...diretti,...pertinenti];
}

// Espansione locale dei termini di settore. Non vengono inviati nomi o testi
// di commesse al fornitore degli embedding.
const famiglie=[
  ["tetti","tetto","copertura","coperture","tegole"],
  ["fotovoltaico","fotovoltaici","solare","pannelli","fv"],
  ["finestre","finestra","serramenti","infissi"],
  ["isolamento","coibentazione","cappotto"],
  ["bagno","bagni","sanitari"],
  ["rifacimento","ristrutturazione","rinnovo","ripristino"],
];
type CommessaDrive={id:string|null;order_code?:string|null;work_description?:string|null;description?:string|null};
const concetti=new Map(famiglie.flatMap(f=>f.map(p=>[p,f[0]] as const)));
const terminiIndice=(testo:string)=>new Set(normalizza(testo).split(" ").filter(Boolean).map(p=>concetti.get(p)??p));

// Indice invertito in memoria, ricreato quando cambiano azienda, utente o dati.
export function indicizzaCommesseDrive(commesse:CommessaDrive[]){
  const indice=new Map<string,Set<string>>();
  const ordini=new Set<string>();
  for(const o of commesse){
    if(!o.id)continue;
    ordini.add(o.id);
    for(const termine of terminiIndice([o.order_code,o.work_description,o.description].join(" "))){
      const ids=indice.get(termine)??new Set<string>();
      ids.add(o.id);
      indice.set(termine,ids);
    }
  }
  return {totale:ordini.size,cerca(concetto:string):RiferimentoDrive[]{
    const gruppi=[...terminiIndice(concetto)].map(p=>indice.get(p)??new Set<string>()).sort((a,b)=>a.size-b.size);
    if(!gruppi.length)return [];
    return [...gruppi[0]].filter(id=>gruppi.every(g=>g.has(id))).map(entity_id=>({entity_type:"order",entity_id}));
  }};
}
export function trovaCommesseDrive(concetto:string,commesse:CommessaDrive[]){
  return indicizzaCommesseDrive(commesse).cerca(concetto);
}

import { codiciLocale, lavoriLocale } from "../../../shared/planimetrie/pacchettiLocali";
import type { Livello, Locale, Proposta } from "../../../shared/planimetrie/modello";
import type { MappaQuantita } from "../../../shared/planimetrie/quantita";
import { sanitariNelLocale } from "./spostamentoBagno";
import { mqConSfrido } from "./fornituraPavimento";
import type { RigaStudio } from "./studioImmobiliare";

export function lavoriDelLocale(piano:Livello,p:Proposta,l:Locale,nome:string,gruppo:string,
  mappa:MappaQuantita,scalaIncerta:boolean,copertura:number,esistenti:RigaStudio[]) {
  const pianoLavori=p.pacchettiLocali?.[l.id];
  if(!pianoLavori?.voci?.length) return [];
  const prima=piano.fatto.locali.find(x=>x.id===l.id);
  const spostato=[...p.spostamentiBagno??[],...p.spostamentiCucina??[]]
    .some(s=>s.origineId===l.id || s.destinazioneId===l.id);
  const locali=esistenti.filter(r=>r.livelloId===piano.id && r.riferimento?.tipo==="locale" && r.riferimento.id===l.id);
  const posa=locali.find(r=>r.pavimento?.tipo==="posa");
  const esistente=prima?sanitariNelLocale(piano.fatto.elementi,prima):[];
  const nuovi=sanitariNelLocale(p.elementi,l).filter(e=>e.stato==="nuovo");
  const righe:RigaStudio[]=[];
  for(const codice of codiciLocale) {
    if(!pianoLavori.voci.includes(codice)) continue;
    if(codice==="posa" && posa || codice==="fornitura" && posa && p.forniturePavimenti?.[l.id] ||
      codice==="rivestimento" && locali.some(r=>r.id===l.id+"-rivestimento") ||
      codice==="installazione" && nuovi.length) continue;
    // Le schede di spostamento generano già demolizioni, reti, apparecchi e finiture.
    if(spostato && !["pareti","soffitto","massetto"].includes(codice)) continue;
    let fase="Finiture", unita:RigaStudio["unita"]="m²";
    let quantita:number|null=null, criterio="", stimata=false;
    const misura=(campo:string,attuale=false)=>{
      const q=mappa[(attuale?"fatto":"progetto:"+p.id)+":locale:"+l.id+"."+campo+"_mq"];
      if(!q || (attuale&&!prima))return null;
      stimata ||= q.origine==="stimata";
      return q.valore;
    };
    switch(codice){
      case "rimozione": case "scrostatura":
        fase="Demolizioni";
        quantita=misura(codice==="rimozione"?"pavimento":"rivestimento",true);
        criterio=codice==="rimozione"?"Pavimento dello stato di fatto":"Rivestimento esistente, altezza e aperture del rilievo";
        if(!quantita) criterio="Verifica la superficie esistente prima di computare la demolizione";
        break;
      case "smontaggio": case "installazione":
        fase=codice==="smontaggio"?"Demolizioni":"Sanitari"; unita="cad";
        quantita=esistente.length||null;
        stimata=codice==="installazione" || esistente.some(e=>e.origine==="stimata");
        criterio=!esistente.length?"Conta i sanitari presenti nel rilievo":codice==="smontaggio"?
          "Sanitari rilevati nel locale":"Sostituzione uno a uno dei sanitari esistenti, da confermare";
        break;
      case "idrico": case "elettrico": case "smaltimento":
        unita="a corpo"; fase=codice==="smaltimento"?"Demolizioni":"Impianti";
        criterio=codice==="smaltimento"?"Verifica materiali, trasporto e conferimento":"Verifica tecnica necessaria. Escludi punti e reti già computati";
        break;
      case "rivestimento":
        quantita=misura("rivestimento");
        criterio=quantita?"Rivestimento di progetto al netto dei vani":"Definisci altezza e pareti del rivestimento";
        break;
      case "pareti":{
        fase="Tinteggiature";
        const pareti=misura("pareti_nette"), riv=misura("rivestimento")??0;
        const verifica=p.muri.some(m=>m.stato==="nuovo") || p.superficiFiniture?.some(s=>s.tipo==="parete");
        quantita=verifica || pareti===null?null:Math.max(0,pareti-riv);
        criterio=verifica?"Verifica le facce già computate nelle nuove pareti o nelle finiture":"Pareti nette meno rivestimenti di progetto";
        break;
      }
      case "soffitto":
        fase="Tinteggiature"; quantita=misura("soffitto"); criterio="Superficie del soffitto in pianta"; break;
      case "massetto": case "impermeabilizzazione":
        quantita=misura("pavimento"); criterio="Superficie netta del locale in progetto, risvolti esclusi"; break;
      case "fornitura": case "posa":{
        const mq=misura("pavimento");
        const netta=posa?posa.quantita:mq===null?null:Math.max(0,mq-copertura);
        if(netta===0)continue;
        quantita=netta===null?null:codice==="posa"?netta:mqConSfrido(netta,pianoLavori.sfrido);
        criterio=codice==="posa"?"Superficie di posa al netto delle finiture esplicite":
          "Superficie di posa × (1 + "+pianoLavori.sfrido+"%)";
        break;
      }
    }
    if(unita==="m²" && scalaIncerta) {quantita=null;criterio="Conferma la scala della pianta";}
    const materiale=codice==="fornitura"||codice==="posa"?l.finiture?.pavimento:undefined;
    righe.push({id:"pacchetto-"+l.id+"-"+codice,livelloId:piano.id,piano:piano.nome,gruppo,fase,
      descrizione:[lavoriLocale[codice],materiale,nome].filter(Boolean).join(" · "),
      riferimento:{tipo:"locale",id:l.id},unita,quantita:quantita===null?null:Math.round(quantita*100)/100,
      quantificazioneSospesa:quantita===null,criterio,stimata});
  }
  return righe;
}

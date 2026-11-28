import { describe, expect, it } from "vitest";
import { nuovaPlanimetria, validaPlanimetria, type Locale, type StatoPianta, type Tetto } from "../../../shared/planimetrie/modello";
import { predisponiImpianti, type OpzioniPredisposizione } from "../../../shared/planimetrie/predisponiImpianti";
import { percorsiImpianti } from "../../../shared/planimetrie/impianti";
import { campoSulTetto, faldeDelLivello } from "../../../shared/planimetrie/energiaVilla";
import { aPlanimetria, daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { formeSimbolo } from "@/lib/planimetrie/esporta/simboli";
import { DISPOSITIVI_ENERGIA } from "../../../shared/planimetrie/energiaVilla";
import { meshImpianti } from "@/lib/planimetrie/tred/impianti3d";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred";

function rettangolo(x:number,y:number,w:number,h:number) {
  return [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
}
const stanza = (id: Locale["destinazione"], x:number, y:number, w:number, h:number): Locale =>
  ({id,nome:id,destinazione:id,altezza:280,origine:"stimata",contorno:rettangolo(x,y,w,h)});
const tetto: Tetto = {tipo:"piano", pendenza:0, sporto:0, fotovoltaico:{potenzaPannelloW:430,pannelliMax:8}};
const opzioni: OpzioniPredisposizione = { generatore:"pompa_calore", potenzaGeneratoreKw:8, distribuzioneClima:"canalizzata",
  potenzaClimaKw:4.5, fotovoltaico:true, accumulo:true, ricaricaAuto:true, camino:"camino_legna", quotaSboccoCm:410, tetto };
function villetta() {
  const doc = nuovaPlanimetria("Villetta dimostrativa · geometria di esempio");
  const stato = doc.livelli[0].fatto;
  stato.locali=[stanza("soggiorno",0,0,550,450),stanza("camera",550,0,450,450),stanza("lavanderia",0,450,300,350),
    stanza("garage",300,450,450,350),stanza("bagno",750,450,250,350),stanza("terrazzo",1000,0,240,450)];
  const contorno=rettangolo(0,0,1000,800);
  stato.muri=contorno.map((p,i)=>({id:"perimetro-"+i,p1:p,p2:contorno[(i+1)%4],altezza:280,spessore:25,tipo:"esterno",stato:"esistente",origine:"stimata"}));
  doc.livelli[0].tetto=tetto;
  return doc;
}

describe("Scenari energetici di una villetta",()=>{
  it("collega moduli reali, accumulo DC, uscite AC, bocchette e camino senza duplicare tratti, potenze o macchine",()=>{
    const doc=villetta();
    const esito=predisponiImpianti(doc.livelli[0].fatto,opzioni);
    const proposta=esito.stato, reti=percorsiImpianti(proposta);
    const elemento=(tipo:string)=>proposta.elementi.find(e=>e.tipo===tipo)!;
    const estremi=(rete:string)=>reti.percorsi.filter(t=>t.linea===rete).map(t=>[proposta.elementi.find(e=>e.id===t.daId)?.tipo,proposta.elementi.find(e=>e.id===t.aId)?.tipo]);
    expect(esito.aggiunti.map(e=>e.tipo)).toEqual(expect.arrayContaining(["campo_fotovoltaico","batteria_accumulo","wallbox","terminale_fumi","unita_canalizzata","pompa_calore","unita_esterna"]));
    expect(campoSulTetto(faldeDelLivello(proposta,tetto),tetto)).toHaveLength(8);
    expect(elemento("pompa_calore").potenzaKw).toBe(8);
    expect(proposta.elementi.filter(e=>e.potenzaKw===4.5)).toHaveLength(1);
    expect(estremi("fotovoltaica_dc")).toEqual([["campo_fotovoltaico","inverter"]]);
    expect(estremi("accumulo_dc").flat().sort()).toEqual(["batteria_accumulo","inverter"]);
    expect(estremi("alimentazione_ac")).toEqual(expect.arrayContaining([["inverter","quadro_elettrico"],["quadro_elettrico","wallbox"]]));
    expect(estremi("alimentazione_ac")).toHaveLength(2);
    expect(estremi("elettrica").flat()).not.toContain("wallbox");
    expect(estremi("aria_mandata")).toEqual([["unita_canalizzata","bocchetta_mandata"],["unita_canalizzata","bocchetta_mandata"]]);
    expect(estremi("aria_ripresa")).toEqual([["bocchetta_ripresa","unita_canalizzata"]]);
    expect(estremi("fumi")).toEqual([["camino_legna","terminale_fumi"]]);
    expect(reti.percorsi.find(t=>t.linea==="fumi")?.lunghezzaCm).toBe(410-elemento("camino_legna").altezza!);
    expect(predisponiImpianti(proposta,opzioni).stato).toBe(proposta);
    doc.livelli[0].proposte=[{...proposta,id:"villa",nome:"Canalizzata e FV"}];
    expect(validaPlanimetria(doc)).toMatchObject({ok:true});
    const lavoro=daPlanimetria(doc,doc.livelli[0].id,"villa");
    const salvato=aPlanimetria(lavoro,doc,doc.livelli[0].id,"villa",lavoro);
    expect(salvato.livelli[0].proposte[0].elementi.find(e=>e.tipo==="pompa_calore")?.potenzaKw).toBe(8);
    expect(meshImpianti(pianteDaPlanimetria(salvato).progetto).impianti.map(i=>i.linea)).toEqual(expect.arrayContaining(["fumi","fotovoltaica_dc","aria_mandata","aria_ripresa","alimentazione_ac","accumulo_dc"]));
  });

  it("riconosce i simboli nativi e recupera i vertici AC dei progetti precedenti nel verso del nuovo tracciato",()=>{
    for (const elemento of DISPOSITIVI_ENERGIA) {
      expect(formeSimbolo(elemento.tipo,elemento.larghezza,elemento.profondita).length).toBeGreaterThan(1);
    }
    const {stato}=predisponiImpianti(villetta().livelli[0].fatto,opzioni);
    const id=(tipo:string)=>stato.elementi.find(e=>e.tipo===tipo)!.id;
    const vertici=[{x:35,y:37},{x:45,y:48}];
    stato.tracciatiImpianti=["inverter","wallbox"].map(tipo=>({linea:"elettrica",daId:id("quadro_elettrico"),aId:id(tipo), vertici}));
    const rete=percorsiImpianti(stato);
    expect(rete.tracciatiDaRicollegare).toEqual([]);
    expect(rete.percorsi.find(p=>p.daId===id("inverter") && p.linea==="alimentazione_ac")?.vertici).toEqual([...vertici].reverse());
    expect(rete.percorsi.find(p=>p.aId===id("wallbox"))?.vertici).toEqual(vertici);
  });

  it.each(["camino_legna","camino_gas","camino_pellet","camino_elettrico"] as const)("distingue le esigenze di %s e conserva l'alternativa caldaia con split",camino=>{
    const base=villetta().livelli[0].fatto;
    const op={...opzioni,camino,generatore:"caldaia" as const,distribuzioneClima:"split" as const};
    const esito=predisponiImpianti(base,op);
    const apparecchio=esito.stato.elementi.find(e=>e.tipo===camino)!;
    const linee=percorsiImpianti(esito.stato).percorsi.filter(p=>[p.daId,p.aId].includes(apparecchio.id)).map(p=>p.linea);
    expect(linee.includes("fumi")).toBe(camino!=="camino_elettrico");
    expect(linee.includes("elettrica")).toBe(camino==="camino_elettrico"||camino==="camino_pellet");
    expect(esito.aggiunti.map(e=>e.tipo)).toEqual(expect.arrayContaining(["caldaia","split"]));
    expect(esito.aggiunti.map(e=>e.tipo)).not.toContain("unita_canalizzata");
    expect(predisponiImpianti(esito.stato,op).stato).toBe(esito.stato);
  });

  it("senza tetto, con sbocco troppo basso o con proprietà condivisa esplicita segnala cosa manca",()=>{
    const base=villetta().livelli[0].fatto;
    const vincoli: OpzioniPredisposizione[] = [{tetto:undefined},{quotaSboccoCm:100}];
    for(const configurazione of vincoli){
      const esito=predisponiImpianti(base,{...opzioni,...configurazione});
      expect(esito.aggiunti.map(e=>e.tipo)).not.toContain("terminale_fumi");
      expect(esito.avvisi.join(" ")).toContain("sbocco");
      if ("tetto" in configurazione) expect(esito.aggiunti.map(e=>e.tipo)).not.toContain("campo_fotovoltaico");
    }
    const condivisa: StatoPianta={...base,locali:base.locali.map(l=>({...l,unita:l.destinazione==="camera"?"B":"A"}))};
    const esito=predisponiImpianti(condivisa,opzioni);
    expect(esito.aggiunti.map(e=>e.tipo)).not.toContain("campo_fotovoltaico");
    expect(esito.avvisi.join(" ")).toContain("Campo FV condiviso");
  });
});

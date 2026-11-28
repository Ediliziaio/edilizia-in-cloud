import { describe, expect, it } from "vitest";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanzaDaMisure } from "@/components/planimetrie/editor/comandi";
import { preparaConfrontoArredi } from "@/lib/planimetrie/confrontoArredi";
import type { Elemento } from "../../../shared/planimetrie/modello";

function scenarioBagno() {
  const {pianta} = aggiungiStanzaDaMisure(piantaVuota(),600,500,{nome:"Bagno di servizio",destinazione:"bagno"});
  const doc = aPlanimetria(pianta);
  const livello = doc.livelli[0], stanza = livello.fatto.locali[0];
  const localeId = stanza.id;
  const xs=stanza.contorno.map(p=>p.x), ys=stanza.contorno.map(p=>p.y);
  const centro = {x:(Math.min(...xs)+Math.max(...xs))/2, y:(Math.min(...ys)+Math.max(...ys))/2};
  const elemento = (id: string,tipo: string, dx:number): Elemento => ({id,tipo,posizione:{x:centro.x+dx,y:centro.y},rotazione:0,localeId,
    larghezza:36,profondita:54,origine:"stimata",stato:"nuovo"});
  const wc = {...elemento("wc-rilevato","wc",-190),stato:"esistente" as const,origine:"rilevata" as const};
  livello.fatto.elementi = [wc];
  const proposta = { ...structuredClone(livello.fatto), id:"progetto",nome:"Progetto" };
  proposta.locali[0].finiture={pavimento:"marmo",battiscopa:null,pareti:"salvia"};
  proposta.elementi.push(elemento("doccia-da-variare","doccia",20),{...elemento("lavabo-da-tavola","lavabo",-88),origineMisure:{posizione:"da_documento"}},
    elemento("bidet-allacciato","bidet",80),elemento("presa","presa",120),{...elemento("altra-camera","divano",5000),localeId:null});
  proposta.tracciatiImpianti=[{linea:"scarico",daId:"bidet-allacciato",aId:"presa",vertici:[]}];
  livello.proposte = [proposta];
  return {doc,scelta:{livelloId:livello.id,localeId,propostaId:proposta.id},proposta};
}

describe("confronto arredi della variante", () => {
  it("genera tre soluzioni riproducibili e conserva i rilievi, gli allacci, le finiture e il resto dell'edificio", () => {
    const {doc,scelta,proposta}=scenarioBagno(), prima=structuredClone(doc);
    const scenari=preparaConfrontoArredi(doc,scelta);
    expect(scenari.map(s=>s.stile)).toEqual(["contemporaneo","organico","classico"]);
    expect(preparaConfrontoArredi(doc,scelta)).toEqual(scenari);
    for (const scenario of scenari) {
      const copia=scenario.documento.livelli[0].proposte[0];
      expect({...copia,elementi:[]}).toEqual({...proposta,elementi:[]});
      expect(copia.elementi).toEqual(expect.arrayContaining(proposta.elementi.filter(e=>e.id!=="doccia-da-variare")));
      expect(copia.elementi.some(e=>e.id==="doccia-da-variare")).toBe(false);
      expect(copia.elementi.filter(e=>e.tipo==="wc")).toHaveLength(1);
      expect(copia.elementi.some(e=>e.tipo==="doccia"&&e.localeId===scelta.localeId)).toBe(true);
      expect(copia.elementi).toHaveLength(proposta.elementi.length-1+scenario.aggiunti.length);
      expect(scenario.avvisi.join(" ")).toContain("Finiture del progetto conservate");
    }
    const docce=scenari.map(s=>s.documento.livelli[0].proposte[0].elementi.find(e=>e.tipo==="doccia")!.modello);
    expect(new Set(docce).size).toBe(3);
    scenari[0].documento.livelli[0].proposte[0].locali[0].nome="Solo copia";
    expect(scenari[1].documento.livelli[0].proposte[0].locali[0].nome).toBe("Bagno di servizio");
    expect(doc).toEqual(prima);
  });

  it("mantiene i simboli con appartenenza incerta e respinge locali assenti o esterni", () => {
    const {doc,scelta,proposta}=scenarioBagno();
    proposta.locali.push({...proposta.locali[0],id:"sovrapposto"});
    proposta.elementi.find(e=>e.id==="doccia-da-variare")!.localeId=null;
    const scenari=preparaConfrontoArredi(doc,scelta);
    expect(scenari.every(s=>s.documento.livelli[0].proposte[0].elementi.some(e=>e.id==="doccia-da-variare"))).toBe(true);
    expect(()=>preparaConfrontoArredi(doc,{...scelta,localeId:"assente"})).toThrow("ambiente");
    proposta.locali[0].destinazione="terrazzo";
    expect(()=>preparaConfrontoArredi(doc,scelta)).toThrow("disponibile");
  });
});

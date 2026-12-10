import { describe, expect, it } from "vitest";
import { battiscopaEffettivo, profiloBattiscopa, profiloBattiscopaValido, segmentiBattiscopa } from "../../../shared/planimetrie/battiscopa";
import { finitureSuggeriteAmbiente } from "@/lib/planimetrie/tred/finitureCliente";
import { costruisciScena } from "@/lib/planimetrie/tred/scena";
import type { PiantaPer3D } from "@/lib/planimetrie/tred/tipi";

const stanza = { id: "c", nome: "Camera", destinazione: "camera", altezza: 270, contorno: [{x:0,y:0},{x:400,y:0},{x:400,y:300},{x:0,y:300}] };
const parete = { id: "s", p1: {x:440,y:-5}, p2: {x:-40,y:-5}, spessore: 10 };
const vano = { muroId: "s", offset: 140, larghezza: 90, davanzale: 0 };

describe("battiscopa per ambiente", () => {
  it("divide soltanto sul vano a terra, anche con asse invertito, e non attraversa i lati aperti", () => {
    const tratti = segmentiBattiscopa(stanza,[parete],[vano,{...vano,offset:320,davanzale:100}]);
    expect(tratti.map(s=>[s.a.x,s.b.x])).toEqual([[0,210],[300,400]]);
    expect(tratti.every(s=>s.a.y===0 && s.b.y===0 && s.normale.y===1)).toBe(true);
    expect(segmentiBattiscopa(stanza,[{...parete,stato:"da_demolire"}],[vano])).toEqual([]);
    expect(segmentiBattiscopa(stanza,[parete],[{...vano,stato:"da_demolire"}])).toHaveLength(1);
    const impreciso={...parete,p1:{...parete.p1,y:-6},p2:{...parete.p2,y:-6}};
    expect(segmentiBattiscopa(stanza,[impreciso],[])[0].a.y).toBe(-1);
  });

  it("mantiene le scelte manuali e limita la proposta automatica ai nuovi pavimenti interni non rivestiti", () => {
    const proponi=(dest:string,f?:Parameters<typeof finitureSuggeriteAmbiente>[2])=>finitureSuggeriteAmbiente(dest,270,f,"organico",undefined,true);
    expect(proponi("camera")?.battiscopa).toEqual(profiloBattiscopa("rovere"));
    expect(proponi("lavanderia")?.battiscopa).toEqual(profiloBattiscopa("gres"));
    expect(proponi("bagno")?.battiscopa).toBeUndefined();
    expect(proponi("terrazzo")?.battiscopa).toBeUndefined();
    expect(proponi("camera",{pavimento:"marmo"})?.battiscopa).toBeUndefined();
    expect(proponi("camera",{battiscopa:null})?.battiscopa).toBeNull();
    const manuale={...profiloBattiscopa("pietra"), altezza:14};
    expect(proponi("camera",{battiscopa:manuale})?.battiscopa).toEqual(manuale);
    expect(battiscopaEffettivo({...stanza,finiture:{rivestimento:{altezza:140}}})).toBeNull();
    expect(battiscopaEffettivo({...stanza,finiture:{rivestimento:{altezza:140},battiscopa:manuale}})).toEqual(manuale);
    expect(battiscopaEffettivo({...stanza,destinazione:"terrazzo",finiture:{battiscopa:manuale}})).toBeNull();
    expect(profiloBattiscopaValido({...manuale,spessore:0})).toBe(false);
    expect(profiloBattiscopaValido({...manuale,materiale:"ignoto"})).toBe(false);
  });

  it("genera nel 3D il profilo con le misure configurate e lo rimuove con la parete sezionata", () => {
    const pianta:PiantaPer3D = {locali:[{...stanza,finiture:{battiscopa:{materiale:"rovere",altezza:12,spessore:2}}}],
      muri:[{id:"s",a:parete.p1,b:parete.p2,altezza:270,spessore:10,stato:"esistente"}],aperture:[],elementi:[]};
    const cerca=(opzioni:Parameters<typeof costruisciScena>[1])=>costruisciScena(pianta,opzioni).mesh.find(m=>m.id==="battiscopa:c");
    const mesh=cerca({})!;
    expect(mesh.materiale).toBe("rovere_chiaro");
    expect(Math.max(...mesh.posizioni.filter((_,i)=>i%3===1))).toBeCloseTo(.12,6);
    expect(Math.max(...mesh.posizioni.filter((_,i)=>i%3===2))).toBeCloseTo(.02,6);
    expect(cerca({paretiSezionate:new Set(["s"])})).toBeUndefined();
    pianta.locali[0].finiture = { pareti:"Bianco", battiscopa:{materiale:"rovere",altezza:12,spessore:2,posa:"filomuro"} };
    const aFilo = costruisciScena(pianta,{}).mesh;
    const fascia = aFilo.find(m=>m.id==="battiscopa:c")!;
    expect(Math.max(...fascia.posizioni.filter((_,i)=>i%3===2))).toBeCloseTo(.0026,6);
    expect(aFilo.some(m=>m.id==="battiscopa:fuga:c")).toBe(true);
  });
});

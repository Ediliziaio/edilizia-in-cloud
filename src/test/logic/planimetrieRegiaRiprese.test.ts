import { expect,it,vi } from "vitest";
import {filmatoCasa} from "@/components/planimetrie/tred/filmatoCasa";
import type {ScenaCasa} from "@/lib/planimetrie/regiaCasa";
import type {PiantaPer3D} from "@/lib/planimetrie/tred";

const prova=vi.hoisted(()=>({apri:vi.fn(),disegna:vi.fn(),camera:vi.fn()}));
vi.mock("@/lib/planimetrie/tred",()=>({
  vistaInternaArredata:(_:unknown,locale:string,o:{arredoId?:string})=>{
    prova.camera(locale,o.arredoId);
    return {posizione:[0,1,1],guarda:[1,1,1],fov:60};
  }
}));
vi.mock("@/lib/planimetrie/webmCasa",()=>({fpsCasa:12,estraiVp8:(b:ArrayBuffer)=>b,creaWebm:()=>new Blob()}));
vi.mock("@/components/planimetrie/tred/fotogramma",()=>({
  riprendiStanza:async(r:{localeId:string},ripresa:(canvas:unknown,disegna:unknown)=>Promise<void>)=>{
    prova.apri(r.localeId);
    await ripresa({toBlob:(cb:(b:unknown)=>void)=>cb({arrayBuffer:()=>new ArrayBuffer(16)})},prova.disegna);
  }
}));
it("riusa la scena per il dettaglio, cambia stanza e poi torna in bagno",async()=>{
 const bagno:ScenaCasa={id:"b",piano:"1",locale:"bagno",pianta:{} as PiantaPer3D,nome:"Bagno",movimento:"destra"};
 const scene=[bagno,{...bagno,arredoId:"doccia"},{...bagno,locale:"camera"},bagno];
 const avanza=vi.fn();
 await filmatoCasa(scene,"fatto","9:16",true,new AbortController().signal,avanza);
 expect(prova.apri.mock.calls.flat()).toEqual(["bagno","camera","bagno"]);
 expect(prova.camera).toHaveBeenNthCalledWith(2,"bagno","doccia");
 expect(prova.disegna).toHaveBeenCalledTimes(144);
 expect(avanza).toHaveBeenLastCalledWith(4,100);
});

it("in HD disegna 24 fotogrammi al secondo e accetta l'interruzione",async()=>{
 prova.disegna.mockClear();
 const scena:ScenaCasa={id:"b",piano:"1",locale:"bagno",pianta:{} as PiantaPer3D,nome:"Bagno",movimento:"destra"};
 const stop=new AbortController();
 await filmatoCasa([scena],"fatto","16:9",true,stop.signal,vi.fn(),true);
 expect(prova.disegna).toHaveBeenCalledTimes(120);
 await expect(filmatoCasa([scena],"fatto","16:9",true,stop.signal,(_,p)=>{if(p>5)stop.abort()},true)).rejects.toMatchObject({name:"AbortError"});
});

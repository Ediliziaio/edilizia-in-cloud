import type { leggiDwg, scriviDwg } from "./dwgNativo";

export function operazioneDwg(dati:{livelli:Parameters<typeof scriviDwg>[0]}):Promise<ArrayBuffer>;
export function operazioneDwg(dati:{buffer:ArrayBuffer;scala:number;nome:string;avanzato?:boolean;layer?:string}):Promise<ReturnType<typeof leggiDwg>>;
export function operazioneDwg(dati:unknown){
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL("./dwg.worker.ts",import.meta.url),{type:"module"});
    const termina=()=>{clearTimeout(timer);w.terminate();};
    const timer=setTimeout(()=>{termina();reject(new Error("Tempo di elaborazione DWG superato."));},30000);
    w.onmessage=({data})=>{termina();if(data.errore)reject(new Error(data.errore));else resolve(data.valore);};
    w.onerror=()=>{termina();reject(new Error("Lettore DWG non disponibile."));};
    w.postMessage(dati);
  });
}

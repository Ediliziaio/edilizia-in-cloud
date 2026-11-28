import { describe, expect, it } from "vitest";
import { conVerificheAffacci, individuaAffacciRaster } from "@/lib/planimetrie/affacciRaster";
import { nuovaPlanimetria, validaPlanimetria } from "../../../shared/planimetrie/modello";

const w = 500, h = 440;
function tavola(opzioni: { singolo?: boolean; senzaFacciata?: boolean; pieno?: boolean; esternoOccupato?: boolean } = {}) {
  const pixel = new Uint8Array(w*h).fill(255);
  function tratto(x0: number, y0: number, x1: number, y1: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pixel[y*w+x] = 150;
  }
  if (!opzioni.senzaFacciata) {
    for (const y of [85, 94, 321, 330]) tratto(50, y, 451, y);
    for (const x of [51, 79, 225, 317, 449]) tratto(x, 94, x, 321);
  }
  for (const [x1,x2,libero,facciata] of [[110,360,30,85], [170,410,394,330]]) {
    for (const sp of opzioni.singolo ? [0] : [0, 3]) {
      const y = libero + Math.sign(facciata - libero)*sp;
      tratto(x1+sp,y,x2-sp,y);
      for (const x of [x1+sp,x2-sp]) tratto(x, Math.min(y,facciata),x, Math.max(y,facciata));
    }
    if (opzioni.pieno) {
      for (let y = Math.min(libero,facciata)+7; y < Math.max(libero,facciata)-6; y+=3) tratto(x1+5,y,x2-5,y);
    }
  }
  if (opzioni.esternoOccupato) {
    tratto(55,18,440,18); tratto(65,413,432,413);
  }
  return pixel;
}

function ruota(data: Uint8Array, w: number, h: number) {
  const copia = new Uint8Array(data.length);
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) copia[x*h+h-1-y]=data[y*w+x];
  return copia;
}

describe("Riscontri sui possibili affacci della tavola", () => {
  it("distingue due fasce aperte, le localizza sul foglio e segue la rotazione", () => {
    let img: Uint8Array = tavola(), width=w, height=h;
    let attese = [[110/w,30/h,251/w,56/h],[170/w,330/h,241/w,65/h]];
    for (let giro=0; giro<4; giro++) {
      const riscontri = individuaAffacciRaster(img, width, height);
      expect(riscontri).toHaveLength(2);
      for (const [x,y,l,h] of attese) {
        const zona=riscontri.find(r => Math.abs(r.zoneFoto![0].x-x) < .008 && Math.abs(r.zoneFoto![0].y-y) < .008)?.zoneFoto![0];
        expect(zona).toBeDefined(); expect(zona!.larghezza).toBeCloseTo(l,2); expect(zona!.altezza).toBeCloseTo(h,2);
      }
      expect(riscontri.every(r => r.tipo==="geometria" && !r.conferma && !r.riferimento)).toBe(true);
      img=ruota(img,width,height); [width,height]=[height,width]; attese=attese.map(([x,y,l,h])=>[1-y-h,x,h,l]);
    }
  });

  it.each([{ singolo:true },{ senzaFacciata:true },{ pieno:true },{ esternoOccupato:true }])("ignora riquadri semplici, cornici e fasce all'interno del disegno (%o)", opzioni => {
    expect(individuaAffacciRaster(tavola(opzioni),w,h)).toEqual([]);
  });

  it("salva le sole verifiche una volta e conserva i rilievi e le conferme precedenti", () => {
    const pianta = nuovaPlanimetria(), candidate = individuaAffacciRaster(tavola(),w,h);
    pianta.letturaDocumento = { avvisiIniziali:["Controllare l'ingresso"], superficiScritteMq:{ camera:15.2 },
      verifiche:[{ id:"ingresso", tipo:"nota", descrizione:"Luce del vano ingresso" }] };
    const risultato=conVerificheAffacci(pianta,candidate);
    expect(risultato.livelli).toBe(pianta.livelli);
    expect(risultato.letturaDocumento?.verifiche).toHaveLength(3);
    expect(conVerificheAffacci(risultato,candidate)).toBe(risultato);
    expect(validaPlanimetria(risultato).ok).toBe(true);
  });
});

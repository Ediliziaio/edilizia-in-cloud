import { expect, it, vi } from "vitest";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cacheSerie, riusaVista } from "@/lib/planimetrie/render/cacheSerie";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred/adattatore";
import type { Planimetria } from "../../../shared/planimetrie/modello";

it("riusa richieste simultanee, scarta gli errori e limita la memoria", async()=>{
  const vista = riusaVista<number>(1);
  const crea = vi.fn(async()=>1);
  await Promise.all([vista("a",crea),vista("a",crea)]);
  expect(crea).toHaveBeenCalledTimes(1);
  await expect(vista("b",async()=>{throw Error("x")})).rejects.toThrow("x");
  await vista("b",crea);
  await vista("a",crea);
  expect(crea).toHaveBeenCalledTimes(3);
});

const dir=process.env.EIC_CAMPIONI;
it.skipIf(!dir)("confronta tre stili per ogni locale delle copie tecniche",()=>{
  let prima=0, dopo=0, lavori=0, ricostruzioni=0;
  for(const file of readdirSync(dir!).filter(f=>/^\d+\.json$/.test(f))){
    const d:Planimetria=JSON.parse(readFileSync(dir+"/"+file,"utf8"));
    const piano=cacheSerie(d,"fatto");
    const viste=new Set();
    for(let i=0;i<3;i++) for(const l of d.livelli) for(const locale of l.fatto.locali){
      const inizio=performance.now();
      const originale=pianteDaPlanimetria(d,{livelloId:l.id,materialiAmbito:"fatto"});
      const t=performance.now();
      const corrente=piano(l.id);
      dopo+=performance.now()-t;
      prima+=t-inizio;
      lavori++;
      if(!viste.has(corrente)) expect(corrente).toEqual(originale);
      viste.add(corrente);
      expect(corrente.fatto.locali.some(r=>r.id===locale.id)).toBe(true);
    }
    expect(viste.size).toBe(d.livelli.filter(l=>l.fatto.locali.length).length);
    ricostruzioni+=viste.size;
  }
  expect(lavori).toBeGreaterThan(0);
  if(process.env.EIC_REPORT_PIANI) writeFileSync(process.env.EIC_REPORT_PIANI, JSON.stringify({lavori,ricostruzioni,prima,dopo}));
});

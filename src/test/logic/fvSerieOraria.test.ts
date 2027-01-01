import { expect, it } from "vitest";
import { codificaSerie, curvaOraria, decodificaSerie, seriePvgis, unisciSerie } from "../../../supabase/functions/_shared/fvSerieOraria";
import { flussiAnnoOrarioFv, potenzaBatterieFv } from "../../../supabase/functions/_shared/fvSimulazioneEnergetica";
import { profiloOrarioDaCodice } from "../../../supabase/functions/_shared/fvBollette";
import { resaMappaFv } from "../../../supabase/functions/_shared/fvMappa";
import { creaDisegnoTetto, leggiDisegnoCommerciale } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { orientaFalda } from "../../../supabase/functions/_shared/fvSoleTetto";

const pesi = Array<number>(12).fill(1/12);
const ore = (ora: number) => codificaSerie(Array.from({length:8760},(_,i)=> i%24===ora ? 500 : 0))!;
const bilancio = { profilo:profiloOrarioDaCodice("sera"), capacitaAccumulo:10, pesiProduzioneMensili:pesi };
it("legge 8760 campioni PVGIS, converte UTC in ora italiana e scarta date duplicate o dati incompleti",()=>{
  const hourly = Array.from({length:8760},(_,i)=>{
    const iso = new Date(Date.UTC(2023,0,1,i)).toISOString();
    return {time:iso.slice(0,10).replaceAll("-","")+":"+iso.slice(11,13)+"10",P:i%24===11 ? 1000 : 0};
  });
  const valori = decodificaSerie(seriePvgis({outputs:{hourly}}))!;
  expect(valori[12]).toBeCloseTo(1/31,6);
  expect(valori[181*24+13]).toBeCloseTo(1/31,6);
  expect(seriePvgis({outputs:{hourly:hourly.slice(1)}})).toBeUndefined();
  hourly[2].time=hourly[1].time;
  expect(seriePvgis({outputs:{hourly}})).toBeUndefined();
  expect(decodificaSerie("0".repeat(11679)+"!")).toBeUndefined();
});
it("unisce le due esposizioni e conserva la serie dopo la riapertura dello schema",()=>{
  const serie2023=unisciSerie([{serie2023:ore(9),ore:1200,pesi},{serie2023:ore(16),ore:1200,pesi}])!;
  const piano=orientaFalda(creaDisegnoTetto("singola",9,6),"falda-1",180);
  const disegno={...piano,soleFalde:[{faldaId:"falda-1",azimut:180,inclinazione:20,ore:1200,pesiMensili:pesi,serie2023}]};
  const resa=resaMappaFv(leggiDisegnoCommerciale(JSON.parse(JSON.stringify(disegno))))!;
  const curva=curvaOraria(resa.profiloSolare.faldeOrarie)!;
  expect(curva[9]).toBeGreaterThan(0);
  expect(curva[9]).toBe(curva[16]);
  const f=flussiAnnoOrarioFv(7200,4500,{...bilancio,profiloSolare:resa.profiloSolare});
  expect(f.serieOrariaPvgis).toBe(true);
  for(const m of f.mensili) expect(m.produzione).toBeCloseTo(600,6);
  disegno.soleFalde[0].serie2023="incompleta";
  expect(resaMappaFv(disegno)?.profiloSolare.faldeOrarie).toBeUndefined();
  expect(leggiDisegnoCommerciale(disegno)).not.toBeNull();
});
it("limita la potenza della batteria, calcola cicli equivalenti e conserva i kWh",()=>{
  const kw=potenzaBatterieFv([{categoria:"accumulo",potenza_unitaria_kw:.25,quantita:2}]);
  expect(kw).toBe(.5);
  expect(potenzaBatterieFv([{categoria:"accumulo"}])).toBeUndefined();
  const base={...bilancio,profiloSolare:{ovest:pesi.map(()=>0),faldeOrarie:[{serie2023:ore(11),pesi}]}};
  const f=flussiAnnoOrarioFv(7200,4500,{...base,potenzaAccumuloKw:kw});
  expect(f.daBatteria).toBeLessThanOrEqual(365*.5*.9+.00001);
  expect(f.daBatteria).toBeLessThan(flussiAnnoOrarioFv(7200,4500,base).daBatteria);
  expect(f.cicliEquivalenti).toBeCloseTo(f.daBatteria / Math.sqrt(.9) / 9);
  expect(f.autoconsumo+f.immessa+f.energiaFinaleBatteria+f.perditeAccumulo).toBeCloseTo(7200,6);
  expect(f.autoconsumo+f.acquistata).toBeCloseTo(4500,6);
});

it("usa e dichiara il profilo standard anche da cache se mancano ore o mesi produttivi", () => {
  const standard = flussiAnnoOrarioFv(7200, 4500, bilancio);
  for (const falda of [
    { serie2023: "incompleta", pesi },
    { serie2023: ore(11), pesi: [0, ...pesi.slice(1)] },
  ]) {
    const input = { ...bilancio, profiloSolare: { ovest: pesi.map(() => 0), faldeOrarie: [falda] } };
    for (let i = 0; i < 2; i++) {
      const f = flussiAnnoOrarioFv(7200, 4500, input);
      expect(f.serieOrariaPvgis).toBe(false);
      expect(f.mensili).toEqual(standard.mensili);
    }
  }
});

import {expect,it} from "vitest";
import {spostaGantt} from "@/lib/orders/spostaGantt";
import type {FaseCrono} from "@/lib/orders/cronoprogramma";
const fasi=["a","b","c"].map((id,i)=>({
  id,nome:id,previstoInizio:"2026-12-"+(21+2*i),previstoFine:"2026-12-"+(22+2*i),
  stato:"da_iniziare",avanzamento:0
} as FaseCrono));
const lav=(d:string)=>![0,6].includes(new Date(d).getUTCDay()) && d!=="2026-12-25";
const v={b:{dopo:"a"},c:{dopo:"b"}};
const piano=[fasi[0],fasi[1],{...fasi[2],previstoInizio:"2026-12-28",previstoFine:"2026-12-29"}];
it("propaga il ritardo preservando i giorni lavorativi",()=>{
  expect(spostaGantt(piano,"a",2,lav,v).map(x=>x.al)).toEqual(["2026-12-24","2026-12-29","2026-12-31"]);
  expect(piano[0].previstoInizio).toBe("2026-12-21");
});
it("rispetta le pause e gli anticipi",()=>{
  expect(spostaGantt(piano,"a",-1,lav,v)[0].dal).toBe("2026-12-18");
  expect(spostaGantt(piano,"a",-3,lav,v)).toHaveLength(1);
  expect(spostaGantt(piano,"a",1,()=>true,v)).toHaveLength(2);
});
it("blocca cicli, precedenze e consuntivi",()=>{
  expect(()=>spostaGantt(piano,"a",1,lav,{...v,a:{dopo:"c"}})).toThrow(/circolari/);
  expect(()=>spostaGantt(piano,"b",-1,lav,v)).toThrow(/dopo/);
  expect(()=>spostaGantt([piano[0],{...piano[1],avanzamento:20}],"a",1,lav,v)).toThrow(/iniziati/);
});
it("considera sabato e domenica se attivati",()=>{
  expect(spostaGantt(piano,"a",5,()=>true,{} )[0].al).toBe("2026-12-27");
  expect(spostaGantt(piano,"a",5,lav,{} )[0].al).toBe("2026-12-29");
});
it("pianifica da zero e sposta le dipendenze in conflitto",()=>{
  const righe=[{...piano[0],previstoInizio:null,previstoFine:null},piano[1],piano[2]];
  const cambi=spostaGantt(righe,"a",0,lav,v,{dal:"2026-12-21",al:"2026-12-24"});
  expect(cambi.map(c=>c.al)).toEqual(["2026-12-24","2026-12-29","2026-12-31"]);
  expect(cambi[0].prima).toBeNull();
  expect(()=>spostaGantt(righe,"a",0,lav,v,{dal:"2026-12-21",al:"2026-12-25"})).toThrow(/giorni di lavoro/);
});

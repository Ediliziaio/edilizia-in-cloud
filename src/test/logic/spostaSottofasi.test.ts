import {it,expect} from "vitest";
import {spostaSottofasi} from "@/lib/orders/spostaSottofasi";
import type {Sottofase} from "@/lib/orders/sottofasi";
const c={id:"p",nome:"P",prima:"2026-12-16",fine:"2026-12-28",dal:"2026-12-23",al:"2027-01-08"};
const s={id:"a",name:"A",data_inizio:"2026-12-17",data_fine:"2026-12-18",giorni:2} as Sottofase;
const lav=(d:string)=>![0,6].includes(new Date(d).getUTCDay())&&d!=="2026-12-25";
it("preserva distanza, durata e parallelismo oltre Natale",()=>{
  const righe=spostaSottofasi(c,[s,{...s,id:"b"},{...s,data_inizio:null,data_fine:null}],lav);
  expect(righe.map(r=>[r.dal,r.al])).toEqual(Array(2).fill(["2026-12-24","2026-12-28"]));
});
it("non taglia una sottofase e non sposta consuntivi",()=>{
  expect(()=>spostaSottofasi({...c,al:"2026-12-24"},[s],lav)).toThrow(/supera/);
  expect(()=>spostaSottofasi(c,[{...s,fatta:true}],lav)).toThrow(/iniziata/);
});

import {it,expect} from "vitest";
import {italianHolidays} from "@/lib/personale/calendarioLavorativo";
import {durataDaDate,fineDaDurata} from "@/lib/orders/durataGantt";
const feste=new Set([...italianHolidays(2026),...italianHolidays(2027)].map(x=>x.data));
const lav=(d:string)=>![0,6].includes(new Date(d).getUTCDay())&&!feste.has(d);
it("include il primo giorno e salta Natale e fine settimana",()=>{
  expect(fineDaDurata("2026-12-24",1,lav)).toBe("2026-12-24");
  expect(fineDaDurata("2026-12-24",2,lav)).toBe("2026-12-28");
  expect(durataDaDate("2026-12-24","2026-12-28",lav)).toBe("2");
});
it("considera chiusure, turni festivi esclusi e cambio anno",()=>{
  expect(fineDaDurata("2026-12-24",2,d=>lav(d)&&d!=="2026-12-28")).toBe("2026-12-29");
  expect(fineDaDurata("2026-12-24",2,d=>!feste.has(d))).toBe("2026-12-27");
  expect(fineDaDurata("2026-12-31",2,lav)).toBe("2027-01-04");
});
it("blocca durate non valide",()=>{
  for(const n of [0,-1,1.5,Infinity])expect(fineDaDurata("2026-12-24",n,lav)).toBe("");
});

import { expect, it } from "vitest";
import { stimaOfferta } from "@/lib/listino/stimaOfferta";

it("somma posa e trasporto una volta e garantisce il margine dopo lo sconto", () => {
  expect(stimaOfferta(1000,250,100,30,0)).toEqual({costo:1350,lordo:1928.58,netto:1928.58});
  expect(stimaOfferta(1000,250,100,25,10)).toEqual({costo:1350,lordo:2000,netto:1800});
  expect(stimaOfferta(70,0,0,30,0)?.netto).toBe(100);
  for (const v of [100, -1, NaN, Infinity]) expect(stimaOfferta(1,0,0,v,0)).toBeNull();
});

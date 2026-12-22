import {describe,it,expect} from "vitest";
import {proiettaCredito} from "../../components/orders/generali/piano/credito";
const flussi=[{mese:"2027-01",entrate:0,uscite:1000},{mese:"2027-02",entrate:3000,uscite:0}];
const p={dal:"2027-01",al:"2027-02",importo:"1000",tasso:"6"};
describe("Copertura a tranche",()=>{
  it("riporta il credito e versa solo il debito residuo il mese dopo",()=>{
    const r=proiettaCredito(flussi,0,"10","22",[])!;
    expect(r.righe.map(x=>x.saldo)).toEqual([-122000,208000,200000]);
    expect(r.righe[2].versata).toBe(8000);
  });
  it("rimborso dopo il piano e interessi mensili su due tranche",()=>{
    const r=proiettaCredito(flussi,0,"0","0",[p,{...p,al:"2027-03"}])!;
    expect(r.interessi).toBe(2500);
    expect(r.righe.at(-1)?.saldo).toBe(197500);
  });
  it("blocca date invertite e aliquote impossibili",()=>{
    expect(proiettaCredito(flussi,0,"0","0",[{...p,al:"2026-12"}])).toBeNull();
    expect(proiettaCredito(flussi,0,"101","0",[])).toBeNull();
  });
});

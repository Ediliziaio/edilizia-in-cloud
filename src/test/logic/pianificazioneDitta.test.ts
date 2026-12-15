import {describe,it,expect} from "vitest";
import {totaleVariante, settimanaDitta, controlliDocumento} from "@/lib/subappaltatori/pianificazioneDitta";

describe("Pianificazione della ditta",()=>{
  it("interpreta oneri e importi senza convertire errori in zero",()=>{
    expect(totaleVariante("1.234,56","0,01")).toBe(1234.57);
    for(const n of ["-1","","10,2345","abc"]) expect(totaleVariante("100",n)).toBeNull();
  });
  it("conta l’operaio una volta anche con più incarichi e segnala cantieri distinti",()=>{
    const [lun,mar,mer]=settimanaDitta("2026-12-15",[
      {operaio_id:"a",dal:"2026-12-14",order_id:"A"},
      {operaio_id:"a",dal:"2026-12-14",order_id:"A"},
      {operaio_id:"a",dal:"2026-12-15",al:"2026-12-15",order_id:"B"}
    ]);
    expect(lun.cantieri.size).toBe(1);
    expect([lun.sovrapposti,mar.sovrapposti,mer.sovrapposti]).toEqual([0,1,0]);
  });
  it("distingue scaduti e scadenze entro 30 giorni escludendo versioni superate",()=>{
    const stato=(data_scadenza:string,stato="ricevuto")=>controlliDocumento({data_scadenza,stato},"2026-12-15","2027-01-14");
    expect(stato("2026-12-14")).toContain("Scaduti");
    expect(stato("2026-12-15")).toContain("Entro 30 giorni");
    expect(stato("2027-01-14")).toContain("Entro 30 giorni");
    expect(stato("2027-01-15")).toEqual(["Tutti","Da verificare"]);
    expect(stato("2026-12-14","superato")).toEqual(["Tutti"]);
  });
});

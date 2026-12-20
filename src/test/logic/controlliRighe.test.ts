import {it, expect} from "vitest";
import {possibiliDuplicati, righeInPerdita} from "@/lib/rendiconti/controlliRighe";
import type {RigaRendiconto} from "@/lib/rendiconti/rendicontiGiornalieri";

it("segnala solo le ripetizioni, senza unire interventi diversi", () => {
  const a = {chiave:"a", quantita:2, descrizione:"Posa  piastrelle", prezzo_unitario:10, unita:"mq"} as RigaRendiconto;
  const righe = [a, {...a, chiave:"b", descrizione:" posa piastrelle "}, {...a,chiave:"c",fase_id:"altro"},
    {...a,chiave:"d",da_rapportino_id:"altro"}, {...a,chiave:"e",note:"bagno"}];
  expect([...possibiliDuplicati(righe)]).toEqual(["b"]);
  expect(righe).toHaveLength(5);
});
it("esclude le righe annullate e i margini ignoti", () => {
  expect(righeInPerdita([{stato:"annullata",margine:-1},{stato:"bozza",margine:null}],true)).toEqual([]);
});

import { expect, it } from "vitest";
import { righeDaSalvare } from "@/lib/subappaltatori/listinoDitta";
import { type VarianteCostoDitta, costoDaVoci, variantiPerSquadre } from "@/lib/orders/costoDitta";
import { totaliRendiconto } from "@/lib/appalto/rendiconto";

it("due cantieri della stessa ditta mantengono il prezzo cliente separato dal costo pattuito", () => {
  const {righe} = righeDaSalvare({posa: "14,50"}, new Map());
  const varianti = variantiPerSquadre(
    righe.map<VarianteCostoDitta>(r => ({...r, subappaltatore_id: "A", external_team_id: null})),
    [{id:"A1", subappaltatore_id:"A"}, {id:"A2", subappaltatore_id:"A"}, {id:"B1", subappaltatore_id:"B"}],
  );
  const costo = (id: string, quantita: number) => costoDaVoci(
    [{tariffa_id:"posa", quantita, costo_manodopera:20}], varianti, id,
  ).netto;
  expect(costo("B1", 10)).toBe(200);
  expect(costo("A1", 10)).toBe(145);
  expect(costo("A2", 4)).toBe(58);
  const riga = (id:string, q:number, stato:string) => ({
    stato, importo:q*35, costo_interno:costo(id,q), margine:q*35-costo(id,q), extra_contratto:false,
  });
  const a = riga("A1",10,"confermata");
  expect(totaliRendiconto([a,riga("A2",4,"bozza")])).toMatchObject({confermato:350,inBozza:140,costo:145,margine:205});
  expect(totaliRendiconto([a,riga("A2",4,"confermata")])).toMatchObject({confermato:490,costo:203,margine:287});
});

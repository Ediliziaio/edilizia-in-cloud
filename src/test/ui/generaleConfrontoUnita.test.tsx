import { expect, it } from "vitest";

import { contiUnita } from "@/lib/orders/generali/unitaConti";
import { leggiElencoUnita, ordineTabella } from "@/lib/orders/generali/unita";
import {
  confrontoUnita,
  lordoScenario, totaliScenario,
} from "@/lib/orders/generali/confrontoUnita";


const elenco = leggiElencoUnita({
  permessi: { margini: true, importi: true, costi: true },
  costi_comuni: 744173.16,
  figlie: Array.from({ length: 26 }, (_, i) => ({
    order_id: String(i),
    costo: 0,
    aliquota_iva: 10,
    unita: {
      sigla: "U" + i,
      stato: "libera",
      prezzo_listino: i < 3 ? 365000 : i < 7 ? 300000 : i < 23 ? 12000 : 3000,
    },
  })),
})!;
const conti = contiUnita(elenco);
it("ripartisce tutti i centesimi e separa il margine di oggi dal piano", () => {
  const righe = confrontoUnita(elenco.unita, conti, 1892608.63);
  expect(conti.criterio).toBe("prezzo");
  expect(righe.reduce((s, x) => s + x.stimato!, 0)).toBeCloseTo(1892608.63, 2);
  expect(righe.reduce((s, x) => s + x.margine!, 0)).toBeCloseTo(603391.37, 2);
  expect(righe.every((x) => x.vendita === null)).toBe(true);
  expect(righe[0].c!.margine).toBeCloseTo(256176.6, 1);
  expect(confrontoUnita(elenco.unita, conti, null)[0].margine).toBeNull();
  expect(
    confrontoUnita(elenco.unita.slice(0, 5), conti, 1892608.63)[0].stimato,
  ).toBeNull();
});
it("distingue IVA assente, zero, 4 e 10", () => {
  expect([null, 0, 4, 10].map((i) => lordoScenario(365000, i))).toEqual([
    null,
    365000,
    379600,
    401500,
  ]);
});

it("calcola gli scenari su 26 unità, separando lordo e imposta", () => {
  const righe = elenco.unita.map(u => ({ prezzo: u.listino, aliquota: 10 }));
  expect(totaliScenario(righe)).toEqual({netto:2496000, quattro:2595840, dieci:2745600, lordo:2745600, debito:249600});
  expect(totaliScenario([{prezzo:0.05,aliquota:10},{prezzo:100,aliquota:4}])).toMatchObject({lordo:104.06, debito:4.01});
  expect(totaliScenario([{prezzo:100,aliquota:null}])).toMatchObject({lordo:null,debito:null,quattro:104});
  expect(totaliScenario([{prezzo:null,aliquota:4}]).netto).toBeNull();
});

it("rispetta una posizione manuale anche tra tipi diversi", () => {
  const casa = {...elenco.unita[0], sigla:"Unità 1", posizione:2};
  const auto = {...elenco.unita[1], sigla:"Posto auto 1", tipologia:"Posto auto", posizione:1};
  expect([casa,auto].sort(ordineTabella)).toEqual([auto,casa]);
});

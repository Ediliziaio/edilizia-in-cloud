import { expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { contiUnita } from "@/lib/orders/generali/unitaConti";
import { leggiElencoUnita } from "@/lib/orders/generali/unita";
import {
  confrontoUnita,
  lordoScenario,
} from "@/lib/orders/generali/confrontoUnita";
import { ConfrontoUnita } from "@/components/orders/generali/unita/ConfrontoUnita";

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
it("simula il minimo senza cambiare il prezzo, distingue IVA assente, zero, 4 e 10", () => {
  expect([null, 0, 4, 10].map((i) => lordoScenario(365000, i))).toEqual([
    null,
    365000,
    379600,
    401500,
  ]);
  render(
    <ConfrontoUnita
      unita={elenco.unita}
      conti={conti}
      origine="Bozza"
      budget={1892608.63}
    />,
  );
  fireEvent.change(screen.getByLabelText("Minimo di prova U0"), {
    target: { value: "375000" },
  });
  expect(screen.getByText("Sotto il minimo")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "4" } });
  expect(screen.getAllByText(/379.600,00/)).toHaveLength(3);
  expect(elenco.unita[0].listino).toBe(365000);
});

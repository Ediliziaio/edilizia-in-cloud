import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { RipartoProposto } from "@/components/accountant/RipartoProposto";

it("l'azienda vede il riparto proposto commessa per commessa, con il prima e il dopo", () => {
  render(<RipartoProposto payload={{
    fattura: "118/2026", fornitore: "Calcestruzzi Esempio Srl", imponibile: 10000,
    prima: { quote: [{ order_id: "c", commessa: "C-03", importo: 10000 }] },
    quote: [{ order_id: "a", commessa: "A-01", importo: 6000 }, { order_id: "b", commessa: "B-02", importo: 4000 }],
    motivo: "Metà dei getti è andata sul cantiere B",
  }} />);
  const tabella = screen.getByRole("table", { name: /prima e dopo/ });
  const riga = (nome: string) => within(screen.getByRole("rowheader", { name: nome }).closest("tr") as HTMLElement);
  expect(riga("A-01").getAllByRole("cell").map((c) => c.textContent?.replace(/\s/g, " "))).toEqual(["—", "6000,00 €", "+6000,00 €"]);
  expect(riga("C-03").getAllByRole("cell").map((c) => c.textContent?.replace(/\s/g, " "))).toEqual(["10.000,00 €", "—", "-10.000,00 €"]);
  expect(within(tabella).getByRole("rowheader", { name: "Sulle commesse" })).toBeTruthy();
  expect(screen.getByText(/La fattura e il debito verso il fornitore non cambiano/)).toBeTruthy();
  expect(screen.queryByText(/restano senza commessa/)).toBeNull();
  expect(screen.getByText("Metà dei getti è andata sul cantiere B")).toBeTruthy();
});

it("dice quanto resta fuori e quando è stato applicato", () => {
  render(<RipartoProposto payload={{ imponibile: 1000, quote: [{ order_id: "a", commessa: "A", importo: 600 }], applicata: { il: "2026-12-14T09:12:00Z" } }} />);
  expect(screen.getByText(/400,00 € restano senza commessa/)).toBeTruthy();
  expect(screen.getByText(/Applicato il 14 dic/)).toBeTruthy();
});

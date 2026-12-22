import "@testing-library/jest-dom";
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SintesiVerifica } from "@/components/costi/SintesiVerifica";
import { QuadroFinanza } from "@/components/costi/QuadroFinanza";
import { ProvaCassa } from "@/components/costi/ScenariAnno";
import type { ForecastDataset } from "@/hooks/useForecastLedger";

const oggi = "2026-12-21";
const cassa: ForecastDataset = {
  today: oggi,
  companyId: "x",
  updatedAt: oggi,
  issues: [],
  warnings: [],
  collected: [],
  opening: { cents: 10000, source: "banca", updatedAt: oggi },
  movements: [
    {
      id: "1",
      description: "rata",
      direction: "out",
      cents: 10500,
      category: "fornitori",
      counterparty: "prova",
      estimated: false,
      date: "2026-12-01",
      source: "demo",
      href: "",
      costId: "c",
    },
  ],
};
const base = {
  oggi,
  mese: "2026-12",
  costi: [] as never[],
  problemi: [] as string[],
  apri: vi.fn(),
};
it("mostra solo i percorsi disponibili, senza dettaglio contabile né scenari aperti", () => {
  const view = render(
    <SintesiVerifica {...base} margine={false} simula={false} />,
  );
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByText("Liquidità di oggi")).not.toBeInTheDocument();
  view.rerender(
    <SintesiVerifica {...base} margine simula cassa={cassa} banca={1} />,
  );
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText(/Possibile carenza/));
  expect(base.apri).toHaveBeenLastCalledWith("banca");
  fireEvent.click(screen.getByText("Prova uno scenario"));
  expect(base.apri).toHaveBeenLastCalledWith("prove");
});
it("separa banca e dettaglio delle spese", () => {
  const props = { ...base, cassa, cambiaMese: vi.fn() };
  const view = render(<QuadroFinanza {...props} sezione="banca" />);
  expect(screen.queryByText(/Dettaglio spese/)).not.toBeInTheDocument();
  expect(screen.getByText(/Cassa dal/)).toBeVisible();
  view.rerender(<QuadroFinanza {...props} sezione="spese" />);
  expect(screen.getByText(/Dettaglio spese/)).toBeVisible();
  expect(screen.queryByText(/Cassa dal/)).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Liquidità negativa prevista/),
  ).not.toBeInTheDocument();
});
it("apre solo la simulazione scelta e ripristina gli arretrati", () => {
  render(<ProvaCassa cassa={cassa} struttura={10000} />);
  const selettore = screen.getByRole("combobox", { name: "Scenario" });
  const inclusi = screen.getByRole("checkbox");
  for (const table of screen.getAllByRole("table", { hidden: true }))
    expect(table).not.toBeVisible();
  fireEvent.click(inclusi);
  fireEvent.change(selettore, { target: { value: "ciclo" } });
  expect(screen.getByText("Saldo finale dopo la riserva")).toBeVisible();
  fireEvent.click(screen.getByText("Ripristina"));
  expect(inclusi).toBeChecked();
  expect(selettore).toHaveValue("base");
});

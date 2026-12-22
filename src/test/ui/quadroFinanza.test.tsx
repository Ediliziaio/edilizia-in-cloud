import "@testing-library/jest-dom";
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QuadroFinanza } from "@/components/costi/QuadroFinanza";
import {
  buildForecastLedger,
  emptyForecastSources,
} from "@/lib/finance/forecastLedger";

it("da scadenza a competenza e ritorno, importi distinti e simulazione reversibile", () => {
  const c = {
    id: "a",
    name: "Noleggio unico",
    amount: 1000,
    vat_rate: 22,
    order_id: "a",
    is_paid: false,
    month: "2026-04",
    category: "Affitto",
    documento_data: "2026-03-10",
    due_date: "2026-04-30",
  };
  const s = emptyForecastSources();
  s.costs = [c];
  s.costPayments = [
    {
      id: "p",
      cost_id: c.id,
      amount: 400,
      direction: "uscita",
      entry_date: "2026-04-01",
    },
  ];
  const oggi = "2026-04-15";
  render(
    <QuadroFinanza
      locale
      oggi={oggi}
      mese="2026-04"
      cambiaMese={vi.fn()}
      costi={[c]}
      cassa={{
        opening: {
          source: "banca",
          cents: 10000,
          contabileCents: 13000,
          updatedAt: oggi,
        },
        movements: buildForecastLedger(s, oggi).movements,
        warnings: [
          "IVA da controllare",
          ...["A1", "A2"].map(
            (n) =>
              "Ordine " +
              n +
              ": il residuo non è verificabile dai documenti disponibili. Controlla se manca una quota nella previsione.",
          ),
        ],
      }}
      ce={{ ricavi: 60000, costi_var: 42000, costi_fissi: 20000 }}
    />,
  );
  fireEvent.click(screen.getByText("Avvertenze di Tesoreria · 2 voci"));
  expect(screen.getByText("IVA da controllare")).toBeVisible();
  fireEvent.click(screen.getByText("Residuo da verificare · 2 ordini"));
  expect(screen.getByText("A1")).toBeVisible();
  expect(screen.getByText("A2")).toBeVisible();

  expect(screen.getByText(/Saldo contabile 130,00/)).toHaveTextContent(
    /-30,00/,
  );
  expect(
    screen.getByRole("button", { name: /Noleggio unico/ }),
  ).toHaveTextContent("820,00");
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca una spesa" }), {
    target: { value: "Noleggio unico" },
  });
  expect(screen.getByText(/Selezione · Imponibile/)).toHaveTextContent(
    /Residuo 820,00/,
  );
  fireEvent.click(screen.getByRole("button", { name: "Competenza" }));
  expect(screen.queryByText("Noleggio unico")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Scadenza" }));
  fireEvent.click(screen.getByRole("button", { name: /Noleggio unico/ }));
  expect(screen.getByText(/Quota diretta/)).toBeVisible();
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "35" } });
  expect(
    screen.getByText(/Risultato semplificato/).parentElement,
  ).toHaveTextContent("-2.000,00");
  expect(screen.getByText(/Liquidità negativa prevista/)).toBeVisible();
});

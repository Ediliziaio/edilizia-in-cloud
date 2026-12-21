import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { it, expect } from "vitest";
import { ElencoCosti } from "@/components/orders/CostiSostenuti";

const base = {
  soggetto: "Edile",
  voce: "Pannelli",
  documento: "Ordine 123",
  ordine: "123",
  cent: 1234,
  fase: "f",
};
const props = { totale: 12.34, fasi: new Map([["f", "Murature"]]), ditte: false };

it("tutte le righe sono visibili, raggruppate e riconciliate senza aprire finestre", () => {
  render(
    <MemoryRouter>
      <ElencoCosti
        {...props}
        link
        righe={[
          base,
          { ...base, voce: "Colla", cent: 300 },
          { ...base, voce: "Reso", soggetto: "Altro", cent: -300, fase: null },
        ]}
      />
    </MemoryRouter>,
  );
  const t = within(screen.getByRole("table"));
  expect(t.getByText("Edile")).toBeVisible();
  expect(t.getByText("Colla")).toBeVisible();
  expect(t.getAllByText("Murature")).toHaveLength(2);
  expect(t.getByText("Senza fase")).toBeVisible();
  expect(t.getByText("Totale righe").parentElement).toHaveTextContent("12,34");
  expect(t.getAllByRole("link")[0]).toHaveAttribute("href", "/azienda/ordini-acquisto/123");
  expect(screen.queryByRole("alert")).toBeNull();
});
it("se mancano importi non crea un fornitore di comodo e non mostra collegamenti senza permesso", () => {
  render(<ElencoCosti {...props} link={false} totale={14.34} righe={[base]} />);
  expect(screen.getByRole("alert")).toHaveTextContent("2,00");
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getAllByRole("rowgroup")).toHaveLength(2);
});
it("distingue voce vuota da un dettaglio non riconciliato", () => {
  const { rerender } = render(<ElencoCosti {...props} link={false} totale={0} righe={[]} />);
  expect(screen.getByText(/Nessun costo registrato/)).toBeVisible();
  rerender(<ElencoCosti {...props} link={false} righe={[]} />);
  expect(screen.getByRole("alert")).toHaveTextContent("12,34");
});
it("una sola riga per ditta quando ogni squadra ha una fase, nessun doppio subtotale", () => {
  render(
    <ElencoCosti
      ditte
      link={false}
      totale={22600}
      fasi={
        new Map([
          ["a", "Idraulico"],
          ["b", "Elettrico"],
          ["c", "Posa"],
        ])
      }
      righe={["Acqua", "Luce", "Piastrelle"].map((soggetto, i) => ({
        soggetto,
        voce: "Squadra esterna",
        documento: "CE33-" + i,
        cent: [480000, 900000, 880000][i],
        fase: "abc"[i],
      }))}
    />,
  );
  expect(screen.getAllByRole("row")).toHaveLength(5);
  expect(screen.getByText("Acqua").parentElement).toHaveTextContent("Idraulico");
  expect(screen.getByText("Luce").parentElement).toHaveTextContent("9.000,00");
  expect(screen.getByText("Totale righe").parentElement).toHaveTextContent("22.600,00");
  expect(screen.queryByRole("alert")).toBeNull();
});

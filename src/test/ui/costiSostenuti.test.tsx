import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { it, expect } from "vitest";
import { ElencoCosti } from "@/components/orders/CostiSostenuti";

import type { SaldoRicevuta } from "@/hooks/useSaldiRicevute";
import type { RigaCosto } from "@/lib/orders/righeCostoVoce";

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

const fattura = { id: "f", numero: "FR-10", data: "2026-03-10", quota: 900, imponibile: 1000, totale: 1220 };
const saldo: SaldoRicevuta = {
  id: "f",
  dovuto: 1220,
  pagato: 500,
  residuo: 720,
  iva_split: 0,
  pagata_il: null,
  data_saldo: null,
  rate_pagate: 0,
  rate_totali: 1,
  stornata: false,
};
const conFt: typeof props & { link: boolean; righe: RigaCosto[] } = {
  ...props,
  link: false,
  totale: 700,
  righe: [{ ...base, ordine: undefined, documento: "FR-10", fatture: [fattura], cent: 70000 }],
};
it("distingue costo della voce, quota di cantiere, totale e saldo della fattura condivisa", () => {
  let documento = "";
  const apri = (id: string) => {
    documento = id;
  };
  const { rerender } = render(<ElencoCosti {...conFt} apri={apri} saldi={new Map([["f", saldo]])} />);
  fireEvent.click(screen.getByText("FT FR-10"));
  expect(documento).toBe("f");
  fireEvent.click(screen.getByRole("button", { name: "Parziale · FR-10" }));
  expect(screen.getByText(/Quota commessa/)).toHaveTextContent("900,00");
  expect(screen.getByText(/Imponibile/)).toHaveTextContent("1.000,00");
  expect(screen.getByText("Da pagare").parentElement).toHaveTextContent("720,00");
  expect(screen.getByText("Pagato").parentElement).toHaveTextContent("500,00");
  rerender(
    <ElencoCosti
      {...conFt}
      apri={apri}
      saldi={new Map([["f", { ...saldo, pagato: 1220, residuo: 0, rate_pagate: 1 }]])}
    />,
  );
  expect(screen.getByRole("button", { name: "Pagata · FR-10" })).toBeVisible();
  expect(screen.getByText("Da pagare").parentElement).toHaveTextContent("0,00");
  expect(screen.getByText(/700,00/)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("un flag senza pagamento riconciliato non azzera il residuo e i permessi proteggono il saldo", () => {
  const saldi = new Map([["f", { ...saldo, pagata_il: "2026-03-14" }]]);
  const { rerender } = render(<ElencoCosti {...conFt} apri={() => {}} saldi={saldi} />);
  fireEvent.click(screen.getByRole("button", { name: "Da verificare · FR-10" }));
  expect(screen.getByText("Da pagare").parentElement).toHaveTextContent("—");
  rerender(<ElencoCosti {...conFt} saldi={saldi} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText("Pagamento")).toBeNull();
});

import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SelettorePeriodo } from "@/components/personale/PeriodoPaghe";
it("separa bozze, buste sospese e netti, cambia mese e anno", () => {
  const change = vi.fn();
  const { rerender } = render(
    <SelettorePeriodo
      periodo={{ anno: "2026", mese: "9" }}
      onChange={change}
      conTutti
      paghe={[
        { mese: 9, netto: 10459, stato: "emesso" },
        { mese: 9, netto: 1200, stato: "bozza" },
        { mese: 10, netto: 15, stato: "pagato" },
      ]}
      documenti={[{ mese: 9, tipo: "cedolino" }]}
      errore={false}
    />,
  );
  const button = (name: RegExp) => screen.getByRole("button", { name });
  expect(
    button(/Settembre.*10.459,00.*1 in bozza.*1 busta/).getAttribute(
      "aria-pressed",
    ),
  ).toBe("true");
  fireEvent.click(button(/Ottobre/));
  fireEvent.click(button(/Totale.*10.474,00/));
  fireEvent.click(button(/Anno precedente/));
  expect(change.mock.calls).toEqual([
    [{ anno: "2026", mese: "10" }],
    [{ anno: "2026", mese: "tutti" }],
    [{ anno: "2025", mese: "9" }],
  ]);
  rerender(
    <SelettorePeriodo
      periodo={{ anno: "2026", mese: "10" }}
      onChange={change}
      conTutti={false}
      errore
    />,
  );
  expect(button(/Totale.*non disponibile/).hasAttribute("disabled")).toBe(true);
});

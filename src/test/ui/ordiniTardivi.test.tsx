import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OrdiniTardivi } from "@/components/orders/OrdiniTardivi";
import { RiepilogoAcquisti } from "@/components/orders/DettagliOperativi";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/useCostiDirettiFasi", () => ({}));
vi.mock("@/hooks/useCostiMaterialiFasi", () => ({
  useCostiMaterialiFasi: () => ({ data: {
    acquisti: [{ order_item_id: "r", quantity: 100, line_total: 5543 }],
    movimenti: [{ order_item_id: "r", quantity: 10, movement_type: "carico", rientro_commessa: true }],
  } }),
}));
afterEach(cleanup);

it("apre solo gli ordini successivi e rispetta il permesso di navigazione", () => {
  const riga = { id: "1", oda_number: "ODA-1", issue_date: "2026-03-04", ordinato: 75, registrato: 50, impegno: 25 };
  const elenco = (link: boolean) => <MemoryRouter><OrdiniTardivi fine="2026-03-03" link={link}
    ordini={[riga, { ...riga, id:"2", oda_number:"ODA-2", issue_date:"2026-03-03" }]} /></MemoryRouter>;
  const { rerender } = render(elenco(false));
  fireEvent.click(screen.getByText(/Ordini di acquisto dopo/));
  expect(screen.getByText("ODA-1")).toBeVisible();
  expect(screen.queryByText("ODA-2")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  rerender(elenco(true));
  expect(screen.getByRole("link")).toHaveAttribute("href", "/azienda/ordini-acquisto/1");
});
it("espone lordo, rientro documentato e netto, segnala differenze non spiegate", () => {
  const elenco = (netto: number) => <RiepilogoAcquisti orderId="o" registrato={34805.79} impegno={0} netto={netto}/>;
  const { rerender } = render(elenco(34251.49));
  for (const n of ["34.805,79","554,30","34.251,49"]) expect(screen.getByText(new RegExp(n))).toBeInTheDocument();
  expect(screen.queryByText(/Differenza da verificare/)).toBeNull();
  rerender(elenco(34251.48));
  expect(screen.getByText(/Differenza da verificare/)).toBeInTheDocument();
});

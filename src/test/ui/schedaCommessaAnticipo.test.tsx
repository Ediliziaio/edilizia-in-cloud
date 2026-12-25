import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import { EsposizioneCommessa } from "@/components/orders/EsposizioneCommessa";
import { OrderDetailNavigation } from "@/components/orders/OrderDetailNavigation";

const mocks = vi.hoisted(() => ({ hasMovimenti: false }));
vi.mock("@/hooks/useEsposizioneCommessa", () => ({ useEsposizioneCommessa: () => ({
  esposizione: { hasMovimenti: mocks.hasMovimenti, incassato: 0, uscite: 0, saldoOggi: 0, daPagare: 0, serieMensile: [] as unknown[] }, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useCostoPrevistoCommessa", () => ({ useCostoPrevistoCommessa: () => ({ isLoading: false, isError: false, costo: 0 }) }));
vi.mock("@/components/tabelle/useTabellaAScelta", () => ({ useTabellaAScelta: () => ({}) }));

it("passando sulla scheda si preparano i suoi dati prima del clic", () => {
  const anticipa = vi.fn();
  render(<Tabs value="finanza"><OrderDetailNavigation selected="finanza" onAnticipa={anticipa} /></Tabs>);
  const scheda = screen.getByRole("tab", { name: "Articoli e Materiali" });
  fireEvent.pointerEnter(scheda);
  fireEvent.focus(scheda);
  expect(anticipa.mock.calls).toEqual([["articoli"], ["articoli"]]);
});

it("senza movimenti «Chi finanzia il cantiere» resta e dice perché è vuoto", () => {
  render(<EsposizioneCommessa orderId="o" totalAmount={100} vatRate={22} financingCost={0} installments={[]} cashTotalGross={122} avanzamentoPct={null} />);
  expect(screen.getByText("Chi finanzia il cantiere")).toBeVisible();
  expect(screen.getByText(/Nessun incasso o pagamento con la data/)).toBeVisible();
});

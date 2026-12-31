// Magazzino → «Da preparare»: elenco, pipeline e calendario dicono della merce quello che dicono ordini e bolle, col nome
// del cliente e le quantità come si leggono. Prima la merce già in cantiere era «Da controllare · 0/6 pronti», la quantità
// «48.5x» e il cliente «Cliente non disponibile» anche quando sulla commessa c'era scritto (23/12/2026).
import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { format } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import WarehouseListView from "@/components/warehouse/WarehouseListView";
import WarehouseKanbanCard from "@/components/warehouse/WarehouseKanbanCard";
import WarehouseCalendarView from "@/components/warehouse/WarehouseCalendarView";
import { clienteDellaMerce, type OrderItemStatus, type WarehouseItem } from "@/types/warehouse";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 0, measureElement: (): void => undefined,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, start: 0, key: index })),
  }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/warehouse/usePreparationBalances", () => ({ usePreparationBalances: () => ({ data: new Map(), isError: false, isFetching: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/warehouse/WarehouseItemDetailDialog", () => ({ default: (): null => null }));
afterEach(cleanup);

const oggi = format(new Date(), "yyyy-MM-dd");
let n = 0;
const articolo = (status: OrderItemStatus, altro: Partial<WarehouseItem> = {}, ordine: Partial<WarehouseItem["order"]> = {}): WarehouseItem => ({
  id: `r${++n}`, name: `Articolo ${n}`, description: null, quantity: 1, unita_misura: "pz", status, supplier_id: null, purchase_price: null, notes: null, ...altro,
  order: { id: "o", order_code: "C-1", company_id: "az", expected_date: oggi, work_start_date: null, current_status_id: null, customer: null, client_name: "Mario Neri", ...ordine },
});
const elenco = (items: WarehouseItem[]) => {
  const p: ComponentProps<typeof WarehouseListView> = {
    orderGroups: [{ orderId: "o", orderCode: "C-1", customerName: clienteDellaMerce(items[0].order), expectedDate: null, items }],
    onStatusChange: vi.fn(), onMarkAllInstalled: vi.fn(), onBatchStatusChange: vi.fn(), getSupplierName: () => null, isUpdating: false,
  };
  render(<MemoryRouter><WarehouseListView {...p} /></MemoryRouter>);
};

describe("elenco per commessa", () => {
  it.each<[string, OrderItemStatus[], string, string | null]>([
    ["tutta in cantiere", ["in_cantiere", "in_cantiere"], "In cantiere", "2/2 pronti"],
    ["parte in cantiere, parte in magazzino", ["in_cantiere", "in_magazzino"], "Pronto per uscita", "2/2 pronti"],
    ["posata tutta", ["installato", "installato"], "Installato", null],
    ["posata in parte", ["installato", "in_magazzino"], "Pronto per uscita", "1/1 pronti"],
    ["ancora per strada", ["ordinato", "in_cantiere"], "Merce in arrivo", "1/2 pronti"],
    ["da ordinare", ["da_ordinare", "in_cantiere"], "Materiali da preparare", "1/2 pronti"],
  ])("%s", (_, stati, etichetta, pronti) => {
    elenco(stati.map((s) => articolo(s)));
    const testata = screen.getByText("C-1 · Mario Neri").parentElement!;
    expect(within(testata).getByText(etichetta)).toBeTruthy();
    if (pronti) expect(screen.getByText(pronti)).toBeTruthy(); else expect(screen.queryByText(/pronti$/)).toBeNull();
    expect(screen.queryByText("Da controllare")).toBeNull();
  });

  it("l'ultima commessa resta chiusa fino alla riapertura esplicita", () => {
    elenco([articolo("in_magazzino", { name: "Collante" })]);
    const pulsante = screen.getByRole("button", { name: /Articoli di C-1/ });
    expect(screen.getByText("Collante")).toBeTruthy();
    fireEvent.click(pulsante);
    expect(screen.queryByText("Collante")).toBeNull();
    expect(pulsante.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(pulsante);
    expect(screen.getByText("Collante")).toBeTruthy();
  });

  it("il consiglio di associare un articolo sta solo dove c'è ancora da comprare", () => {
    elenco([articolo("da_ordinare"), articolo("in_cantiere"), articolo("in_magazzino"), articolo("ordinato")]);
    expect(screen.getAllByText("Associa un articolo per verificare prenotazioni e prelievi")).toHaveLength(1);
  });
});

describe("cliente e quantità", () => {
  it("il nome viene dalla scheda del cliente o, se manca, dalla commessa; se non c'è non si inventa", () => {
    const scheda = { first_name: "Anna", last_name: "Verdi" };
    expect(clienteDellaMerce({ customer: { ...scheda, business_name: "Verdi S.r.l." }, client_name: "Altro" })).toBe("Verdi S.r.l.");
    expect(clienteDellaMerce({ customer: { ...scheda, business_name: " " } })).toBe("Anna Verdi");
    expect(clienteDellaMerce({ customer: { first_name: null, last_name: null }, client_name: "Mario Neri" })).toBe("Mario Neri");
    expect(clienteDellaMerce({ customer: null })).toBe("");
  });

  it("nella pipeline la quantità ha la sua unità e la virgola, e nessun nome di comodo", () => {
    render(<><WarehouseKanbanCard item={articolo("in_magazzino", { quantity: 48.5, unita_misura: "m" })} />
      <WarehouseKanbanCard item={articolo("in_magazzino", { quantity: 1250, unita_misura: "kg" }, { client_name: null })} /></>);
    expect(screen.getByText("48,5 m")).toBeTruthy();
    expect(screen.getByText("1.250 kg")).toBeTruthy();
    expect(screen.getAllByText("Mario Neri")).toHaveLength(1);
    expect(screen.queryByText(/non disponibile/)).toBeNull();
  });
});

it("nel calendario la merce già in cantiere è pronta", () => {
  const { container } = render(<MemoryRouter><WarehouseCalendarView items={[articolo("in_cantiere"), articolo("prenotato"),
    articolo("ordinato", {}, { id: "o2", order_code: "C-2" })]} /></MemoryRouter>);
  const casella = (codice: string) => container.querySelector(`a[href="/azienda/ordini/${codice}"]`)!;
  expect(casella("o").textContent).toBe("C-12"); // codice, poi il numero dei pronti: 2
  expect(casella("o").innerHTML).toContain("bg-emerald-500");
  expect(casella("o").innerHTML).not.toContain("bg-orange-500");
  expect(casella("o2").innerHTML).toContain("bg-orange-500");
});

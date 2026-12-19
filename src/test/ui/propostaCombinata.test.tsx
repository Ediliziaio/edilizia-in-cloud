import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { PropostaCombinata } from "@/components/preventivi/modules/PropostaCombinata";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { righePreventivo } from "@/lib/moduli-vendita/propostaCombinata";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
describe("Proposta combinata", () => {
  it("combina aree, salva e riapre la bozza e aggiunge solo le voci selezionate", () => {
    const add = vi.fn();
    const open = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Proposta combinata" }),
      );
    const change = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    const mount = () =>
      render(
        <PropostaCombinata
          azienda="Demo"
          cliente="Esempio"
          companyId="a:1"
          aree={SALES_AREAS}
          onImport={add}
        />,
      );
    const v = mount();
    open();
    change("Area da combinare", "scavi");
    change("Aggiungi intervento", "scavi-sbancamento");
    change("Prezzo netto €", "125");
    change("Categoria 1", "nolo");
    change("Area da combinare", "giardini");
    change("Aggiungi intervento", "giardino");
    change("Livello 2", "2");
    fireEvent.click(screen.getByText("Salva bozza locale"));
    v.unmount();
    mount();
    open();
    fireEvent.click(screen.getByText("Riapri bozza"));
    expect(screen.getByLabelText("Area da combinare")).toHaveValue("giardini");
    expect(screen.getByLabelText("Descrizione 2")).toBeTruthy();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByText("Aggiungi Essential"));
    const [rows, level] = add.mock.calls[0];
    const result = righePreventivo(rows, level, 4);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      name: "Sbancamento",
      unit_of_measure: "mc",
      item_category: "nolo",
      unit_price: 125,
      sort_order: 4,
    });
  });
});

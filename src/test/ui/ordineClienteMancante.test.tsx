import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OrdineCliente } from "@/components/orders/OrdineCliente";

afterEach(cleanup);
describe("Anagrafica commessa", () => {
  it("consente di completare la stessa commessa quando manca il cliente", () => {
    const url = "/azienda/ordini/demo/modifica";
    render(<MemoryRouter><OrdineCliente customer={null} clienteCollegato={false} modificaClienteUrl={url} /></MemoryRouter>);
    expect(screen.getByText("Cliente da collegare")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Collega cliente" }).getAttribute("href")).toBe(url);
  });
  it("non propone di sostituire un cliente non leggibile", () => {
    render(<MemoryRouter><OrdineCliente customer={null} clienteCollegato modificaClienteUrl="/modifica" /></MemoryRouter>);
    expect(screen.getByText("Cliente non disponibile")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
  it("conserva il nome storico senza mostrare il comando in sola lettura", () => {
    render(<MemoryRouter><OrdineCliente customer={null} clienteCollegato={false} snapshot={{name:"Demo"}} /></MemoryRouter>);
    expect(screen.getByText("Demo")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

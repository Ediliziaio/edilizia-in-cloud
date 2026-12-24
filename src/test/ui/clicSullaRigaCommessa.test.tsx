import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { createPortal } from "react-dom";

/** Le tabelle della commessa: dove porta un clic, e chi può fare che cosa sulle uscite (23/12/2026). */
const m = vi.hoisted(() => ({
  permessi: {} as Record<string, boolean>, bolle: "lette" as "lette" | "rotte" | "in corso", movimenti: [] as unknown[],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, solaLettura: false, ...m.permessi }) }));
vi.mock("@/hooks/warehouse/useWarehouseUscita", () => ({
  valoreUscita: () => 0,
  useUsciteByOrder: () => ({ data: [{ id: "u1", numero: "U-2026-0001", data: "2026-12-23", stato: "registrata", righe: [{ descrizione: "Gres", quantita: 2 }], vettore: null as null, note: null as null, documento_id: null as null }], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/distinta/rapportiniApprovati", () => ({ leggiRapportiniApprovati: () => Promise.resolve([]) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => ({ order: () => ({ range: () => Promise.resolve({ data: [], error: null }) }) }),
    from: (tabella: string) => {
      const dati = () => ({ data: tabella === "warehouse_movements" ? m.movimenti : tabella === "warehouse_stock" ? [{ id: "s1", unita_misura: "sacchi" }] : [], error: null as null });
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "in", "is", "or", "order"]) q[k] = () => q;
      q.range = () => Promise.resolve(dati());
      q.then = (si: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(dati()).then(si, no);
      return q;
    },
  },
}));
import { CELLA_VUOTA, TabellaCommessa } from "@/components/orders/TabellaCommessa";
import { OrderUsciteCard } from "@/components/orders/OrderUsciteCard";
import { useConsumiMateriali } from "@/hooks/useConsumiMateriali";

const dentro = (figli: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{figli}</MemoryRouter></QueryClientProvider>,
);
beforeEach(() => { m.permessi = {}; m.movimenti = []; });
afterEach(cleanup);

describe("clic sulla riga", () => {
  it("la riga si apre, ma non per un clic in un menu aperto da lei", () => {
    const apri = vi.fn(), scegli = vi.fn();
    // Come i menu Radix: disegnati fuori dalla riga, ma il clic di React risale lo stesso fin qui.
    const Menu = () => createPortal(<div role="menuitem" onClick={scegli}>Verificata</div>, document.body);
    dentro(<TabellaCommessa etichetta="Bolle" righe={[{ id: "a", nome: "DDT 7" }]} chiave={(r) => r.id} onRiga={apri}
      colonne={[{ titolo: "Documento", principale: true, cella: (r) => r.nome }, { titolo: "Stato", cella: () => <><button type="button">Attesa</button><Menu /></> }]} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Verificata" }));
    expect(scegli).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Attesa" }));
    expect(apri).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("DDT 7")[0]);
    expect(apri).toHaveBeenCalledOnce();
  });
});

describe("celle senza valore", () => {
  it("da telefono spariscono solo dove la colonna lo chiede; da computer il trattino resta", () => {
    dentro(<TabellaCommessa etichetta="Materiali" righe={[{ id: "a" }, { id: "b" }]} chiave={(r) => r.id}
      colonne={[
        { titolo: "Articolo", principale: true, cella: (r) => r.id },
        { titolo: "Usato", soloSePiena: true, cella: (r) => r.id === "a" ? "—" : "3 mq" },
        { titolo: "Consegna", soloSePiena: true, cella: () => CELLA_VUOTA },
        { titolo: "Fattura", cella: () => "—" },
      ]} />);
    const celle = (titolo: string) => [...document.querySelectorAll(`td[data-etichetta="${titolo}"]`)];
    expect(celle("Usato").map((c) => [c.textContent, c.classList.contains("max-sm:hidden")])).toEqual([["—", true], ["3 mq", false]]);
    expect(celle("Consegna").every((c) => c.textContent === "—" && c.classList.contains("max-sm:hidden"))).toBe(true);
    expect(celle("Fattura").some((c) => c.classList.contains("max-sm:hidden"))).toBe(false);
  });
});

describe("uscite di magazzino della commessa", () => {
  it.each([
    ["magazzino", { canViewWarehouse: true, canEditWarehouse: true }, true, true],
    ["commesse", { canEditOrders: true }, false, true],
    ["fatture", { canViewBilling: true }, false, true],
    ["nessuno dei tre", { canViewWarehouse: true }, false, false],
    ["sola lettura", { canEditWarehouse: true, canViewWarehouse: true, solaLettura: true }, false, false],
  ])("%s: chi può registrare e chi può fare il DDT", (_chi, permessi, registra, ddt) => {
    m.permessi = permessi;
    dentro(<OrderUsciteCard orderId="o1" />);
    expect(screen.queryAllByRole("button", { name: "Uscita merce" }).length > 0).toBe(registra);
    expect(screen.queryAllByRole("button", { name: "Crea DDT" }).length > 0).toBe(ddt);
  });
});

describe("materiale preso dal magazzino senza dire per quale articolo", () => {
  it("quello scalato dal rapportino è già usato: non resta disponibile in cantiere", async () => {
    const scarico = (quantity: number, notes: string | null) => ({ stock_item_id: "s1", movement_type: "scarico", quantity, notes });
    m.movimenti = [scarico(5, "Dal rapportino del 2026-12-22: Colla"), scarico(3, null), scarico(2, "Divisione tra le fasi: bagno")];
    let letto: Map<string, { quantita: number; unita: string | null }> | undefined;
    const Lettore = (): null => { letto = useConsumiMateriali("o1", true).data?.prelievi; return null; };
    dentro(<Lettore />);
    await waitFor(() => expect(letto).toBeDefined());
    expect([...letto!]).toEqual([["s1", { quantita: 3, unita: "sacchi" }]]);
  });
});

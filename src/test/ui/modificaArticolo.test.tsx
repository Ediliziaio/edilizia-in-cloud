import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

/**
 * 23/12/2026 — «Modifica articolo»: scegliere il fornitore cambiava da sola l'IVA già scritta, senza dirlo, e un
 * prezzo scritto su una riga «da definire» la lasciava «da definire», anche nell'ordine al fornitore.
 */
beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterAll(() => vi.unstubAllGlobals());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" }, user: { id: "u1" } }) }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/hooks/useShipmentDDTPDF", () => ({ useShipmentDDTPDF: () => ({ generate: vi.fn() }) }));
const ordini = vi.hoisted(() => ({ copertura: undefined as unknown }));
vi.mock("@/hooks/useMaterialProcurement", () => ({ useMaterialProcurement: () => ({ isPending: !ordini.copertura, isError: false, data: ordini.copertura }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabella: string) => {
    const righe = tabella === "suppliers" ? [{ id: "scelto", name: "Edilferro" }, { id: "vinto", name: "Colle Italia" }] : [];
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "is", "or", "order", "limit", "range", "neq", "not", "ilike", "gt", "filter"]) q[k] = () => q;
    q.maybeSingle = q.single = () => Promise.resolve({ data: null as unknown, error: null as unknown });
    q.then = (si: (r: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: righe as unknown[], error: null as unknown }).then(si, no);
    return q;
  },
  storage: { from: () => ({}) },
} }));
vi.mock("@/components/orders/SupplierSelect", () => ({
  SupplierSelect: ({ onValueChange }: { onValueChange: (id: string | undefined, iva?: number) => void }) => <button type="button" onClick={() => onValueChange("f", 22)}>Scegli fornitore finto</button>,
}));
import { OrderItemsList, type OrderItem } from "@/components/orders/OrderItemsList";

const voce: OrderItem = { id: "i1", name: "Serramento PVC", quantity: 2, status: "da_ordinare", position: 0, purchase_price: 310, vat_rate: 10 };
const apri = (riga: OrderItem = voce, vedeCosti = true) => {
  const cambia = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><OrderItemsList items={[riga]} onItemsChange={cambia} editable canViewCosts={vedeCosti} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getAllByLabelText("Modifica")[0]);
  return { cambia, finestra: within(screen.getByRole("dialog")) };
};
const salvata = (cambia: ReturnType<typeof vi.fn>) => { fireEvent.click(screen.getByText("Salva modifiche")); return cambia.mock.calls[0][0][0] as OrderItem; };
afterEach(() => { cleanup(); ordini.copertura = undefined; });

it("«Già nella commessa» mette la riga ordinata sotto il fornitore dell'ordine, come l'elenco della pagina", async () => {
  const ordinata = (fornitore: string, quantita: number) => [{ id: "r1", order_item_id: "i1", quantity: quantita, quantity_received: 0, unit_of_measure: "pz", purchase_orders: { id: "o1", oda_number: "ODA-1", status: "inviato", supplier_id: fornitore } }];
  const gruppi = async (quantita: number, atteso: string) => {
    ordini.copertura = ordinata("vinto", quantita);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><OrderItemsList items={[{ ...voce, supplier_id: "scelto" }]} onItemsChange={vi.fn()} editable canViewCosts showOdaCoverage /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getAllByRole("button", { name: /Aggiungi articoli|Prepara articoli|Aggiungi/ })[0]);
    const salvate = within(screen.getByRole("region", { name: "Articoli già nella commessa" }));
    expect(await salvate.findByRole("region", { name: `Fornitura salvata ${atteso}` })).toBeInTheDocument();
    expect(salvate.getAllByRole("region")).toHaveLength(1);
    cleanup();
  };
  await gruppi(2, "Colle Italia");
  // Ne resta uno da ordinare: il prossimo ordine va al fornitore scelto sulla riga.
  await gruppi(1, "Edilferro");
  // Dalla vista per fase si apre la sola finestra: gli ordini glieli passa chi la apre, senza rileggerli.
  ordini.copertura = undefined;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><OrderItemsList soloFinestra copertura={ordinata("vinto", 2) as never} richiesta={{ tipo: "nuovo", phaseId: null, nonce: 1 }} items={[{ ...voce, supplier_id: "scelto" }]} onItemsChange={vi.fn()} editable canViewCosts /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole("region", { name: "Fornitura salvata Colle Italia" })).toBeInTheDocument();
});
it("scegliere il fornitore non cambia l'IVA dell'articolo: la propone", () => {
  const { cambia, finestra } = apri();
  fireEvent.click(finestra.getByRole("button", { name: "Scegli fornitore finto" }));
  expect(finestra.getByRole("status")).toHaveTextContent("Questo fornitore di solito applica l'IVA al 22%.");
  expect(salvata(cambia)).toMatchObject({ supplier_id: "f", vat_rate: 10 });
});
it("con un clic si usa quella del fornitore, e la proposta sparisce", () => {
  const { cambia, finestra } = apri();
  fireEvent.click(finestra.getByRole("button", { name: "Scegli fornitore finto" }));
  fireEvent.click(finestra.getByRole("button", { name: "Usa 22%" }));
  expect(finestra.queryByText(/di solito applica/)).not.toBeInTheDocument();
  expect(salvata(cambia)).toMatchObject({ vat_rate: 22 });
});
it("il prezzo scritto su una riga da definire vale come deciso, e svuotarlo lo rimette da definire", () => {
  const { cambia, finestra } = apri({ ...voce, purchase_price: 0, prezzo_da_definire: true });
  const costo = finestra.getByLabelText("Costo unitario previsto");
  expect(costo).toHaveValue("");
  fireEvent.change(costo, { target: { value: "23,50" } });
  const decisa = salvata(cambia);
  expect(decisa).toMatchObject({ purchase_price: 23.5, prezzo_da_definire: false, prezzo_fonte: "manuale" });
  cleanup();
  const seconda = apri(decisa);
  fireEvent.change(seconda.finestra.getByLabelText("Costo unitario previsto"), { target: { value: "" } });
  expect(salvata(seconda.cambia)).toMatchObject({ purchase_price: 0, prezzo_da_definire: true, prezzo_fonte: null });
});
it("uno zero deciso si vede come zero, e salvare altro non cambia da dove viene il prezzo", () => {
  const { cambia, finestra } = apri({ ...voce, purchase_price: 0, prezzo_da_definire: false, prezzo_fonte: "offerta" });
  expect(finestra.getByLabelText("Costo unitario previsto")).toHaveValue("0");
  expect(salvata(cambia)).toMatchObject({ purchase_price: 0, prezzo_da_definire: false, prezzo_fonte: "offerta" });
});
it("chi non vede i costi non decide il prezzo", () => {
  const { cambia, finestra } = apri({ ...voce, purchase_price: undefined, prezzo_da_definire: true }, false);
  expect(finestra.queryByLabelText("Costo unitario previsto")).not.toBeInTheDocument();
  expect(salvata(cambia)).toMatchObject({ prezzo_da_definire: true });
});
it("il costo si legge all'italiana, e uno scritto male non diventa zero", () => {
  const { cambia, finestra } = apri();
  const costo = finestra.getByLabelText("Costo unitario previsto");
  expect(costo).toHaveValue("310");
  fireEvent.change(costo, { target: { value: "12,5x" } });
  fireEvent.click(screen.getByText("Salva modifiche"));
  expect(cambia).not.toHaveBeenCalled();
  expect(screen.getByText("Il costo non è un numero valido.")).toBeInTheDocument();
  fireEvent.change(costo, { target: { value: "1.250,50" } });
  expect(salvata(cambia)).toMatchObject({ purchase_price: 1250.5 });
});

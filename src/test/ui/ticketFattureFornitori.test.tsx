import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const dati = vi.hoisted(() => ({ ordini: [{ id: "oda1", oda_number: "ODA-1" }], errore: false, secondaria: false, filtri: [] as Array<[string, unknown]> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  let filtroIn = "";
  const q = { select: () => q, eq: (campo: string, valore: unknown) => { dati.filtri.push([campo, valore]); return q; }, in: (campo: string, valore: unknown) => { filtroIn = campo; dati.filtri.push([campo, valore]); return q; }, order: () => q, range: async () => tabella === "purchase_orders" ? { data: dati.ordini, error: null as null } : dati.errore ? { data: null as null, error: new Error("errore") } : tabella === "fattura_ricevuta_ordini" ? { data: [{ id: "q1", fattura_id: "f1", purchase_order_id: "oda1" }], error: null as null } : { data: dati.secondaria && filtroIn === "purchase_order_id" ? [] : [{ id: "f1", numero_fattura: "F1", data_fattura: "2026-11-01", cedente_ragione_sociale: "Fornitore demo", totale_documento: 150, stato: "ricevuta", purchase_order_id: dati.secondaria ? "altro" : "oda1" }], error: null as null } };
  return q;
} } }));
import { TicketFattureFornitori } from "@/components/tickets/TicketFattureFornitori";
afterEach(() => { cleanup(); dati.ordini = [{ id: "oda1", oda_number: "ODA-1" }]; dati.errore = false; dati.secondaria = false; dati.filtri = []; });
function avvia() { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); render(<QueryClientProvider client={client}><MemoryRouter><TicketFattureFornitori companyId="azienda1" ticketId="ticket1" /></MemoryRouter></QueryClientProvider>); }
it("mostra solo fatture degli ordini del ticket e specifica il totale documento", async () => {
  avvia(); expect(await screen.findByText(/Fornitore demo · F1/)).toBeVisible();
  expect(screen.getByText(/non viene attribuito automaticamente/)).toBeVisible();
  expect(dati.filtri).toContainEqual(["company_id", "azienda1"]);
  expect(dati.filtri).toContainEqual(["ticket_id", "ticket1"]);
  expect(dati.filtri).toContainEqual(["purchase_order_id", ["oda1"]]);
});
it("include una fattura ripartita sull'ordine anche se l'ordine principale è un altro, senza duplicarla", async () => {
  dati.secondaria = true; avvia();
  expect(await screen.findByText(/Fornitore demo · F1/)).toBeVisible();
  expect(screen.getByText(/Ordine.*ODA-1/)).toBeVisible();
  expect(screen.getAllByText(/Fornitore demo · F1/)).toHaveLength(1);
  expect(dati.filtri).toContainEqual(["id", ["f1"]]);
});
it("se non ci sono ordini non presenta fatture di altre commesse", async () => {
  dati.ordini = []; avvia();
  expect(await screen.findByText(/Nessuna fattura collegata/)).toBeVisible();
  expect(dati.filtri.some(([chiave]) => chiave === "purchase_order_id")).toBe(false);
});
it("se la lettura fallisce mostra un errore invece di dire che non ci sono fatture", async () => {
  dati.errore = true; avvia();
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a caricare le fatture collegate");
});

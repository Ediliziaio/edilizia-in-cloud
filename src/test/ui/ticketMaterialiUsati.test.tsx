import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
const state = vi.hoisted(() => ({ errore: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ isLoading: false, isError: state.errore, refetch: vi.fn(), data: state.errore ? undefined : [{ id: "r1", data_intervento: "2026-11-30T10:00:00Z", materiali_usati: [{ nome: "Guarnizione", quantita: 2, unita: "pz" }, { descrizione: "Silicone", quantita: 1, unita: "pz" }] }] }) }));
import { TicketMaterialiUsati } from "@/components/tickets/TicketMaterialiUsati";
afterEach(() => { cleanup(); state.errore = false; });
it("mostra i materiali dei due formati di rapportino senza presentarli come scarichi", () => {
  render(<TicketMaterialiUsati companyId="azienda" ticketId="ticket" />);
  expect(screen.getByText("Guarnizione")).toBeVisible();
  expect(screen.getByText("Silicone")).toBeVisible();
  expect(screen.getByText(/non indicano da sole uno scarico/)).toBeVisible();
});
it("distingue un errore di lettura dall'assenza di materiali", () => {
  state.errore = true;
  render(<TicketMaterialiUsati companyId="azienda" ticketId="ticket" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a leggere i materiali");
  expect(screen.queryByText("Nessun materiale indicato nei rapportini.")).not.toBeInTheDocument();
});

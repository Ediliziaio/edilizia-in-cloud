import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DiarioAssistenzeAzienda } from "@/components/orders/DiarioAssistenzeAzienda";

const m = vi.hoisted(() => ({
  errore: false, filtri: [] as unknown[][],
  canEdit: true,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewTickets: true, canViewCosts: true, canEditTickets: m.canEdit }) }));
vi.mock("@/components/orders/ScriviRendicontoScegliCommessa", () => ({ ScriviRendicontoScegliCommessa: (): null => null }));
vi.mock("@/components/orders/ScriviRapportiniScegliCommessa", () => ({ ScriviRapportiniScegliCommessa: (): null => null }));
vi.mock("@/components/tickets/RendicontoAssistenza", () => ({ RendicontoAssistenza: ({ ticketId, canEdit }: { ticketId: string; canEdit: boolean }) => <div>Rendiconto {ticketId} {canEdit ? "modificabile" : "lettura"}</div> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q = {
    select: () => q, order: () => q, range: () => q, in: () => q,
    eq: (c: string, v: string) => { m.filtri.push([tabella, c, v]); return q; },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({
      error: m.errore ? new Error("offline") : null,
      data: tabella === "tickets" ? [{ id: "t1", subject: "Riparazione impianto" }]
        : tabella === "rendiconti_assistenza" ? [{ id: "r1", ticket_id: "t1", data: "2026-12-03" }, { id: "r2", ticket_id: "non-visibile", data: "2026-12-03" }]
        : [{ id: "rp1", ticket_id: "t1", data_intervento: "2026-12-03T10:00:00Z", numero: 2, descrizione: "Guarnizione sostituita", stato: "firmato" }],
    }).then(resolve),
  }; return q;
} } }));
beforeEach(() => { m.errore = false; m.filtri = []; m.canEdit = true; });
afterEach(cleanup);
const draw = (rendiconti = true) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DiarioAssistenzeAzienda rendiconti={rendiconti} /></QueryClientProvider></MemoryRouter>);
it("rende raggiungibile il rendiconto da elenco generale e scarta ticket non visibili", async () => {
  draw(); expect(await screen.findByText("Riparazione impianto")).toBeVisible();
  expect(screen.getAllByRole("button", { name: "Apri rendiconto" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Apri rendiconto" }));
  expect(screen.getByText("Rendiconto t1 modificabile")).toBeVisible();
  expect(m.filtri).toContainEqual(["rendiconti_assistenza", "company_id", "c1"]);
  expect(m.filtri).toContainEqual(["tickets", "company_id", "c1"]);
});
it("filtra i rapportini e apre l'assistenza corrispondente", async () => {
  draw(false); expect(await screen.findByText("Guarnizione sostituita")).toBeVisible();
  expect(screen.getByRole("link", { name: "Apri assistenza" })).toHaveAttribute("href", "/azienda/assistenza/t1?scheda=lavoro&vista_lavoro=rapportini");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "nessuna corrispondenza" } });
  expect(screen.getByRole("status")).toHaveTextContent("Nessun documento");
});
it("distingue errore da elenco vuoto e consente di riprovare", async () => {
  m.errore = true; draw(); expect(await screen.findByRole("alert")).toHaveTextContent("Documenti non caricati");
  m.errore = false; fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await waitFor(() => expect(screen.getByText("Riparazione impianto")).toBeVisible());
});
it("chi può leggere apre il documento senza modificarlo", async () => {
  m.canEdit = false; draw(); fireEvent.click(await screen.findByRole("button", { name: "Apri rendiconto" }));
  expect(screen.getByText("Rendiconto t1 lettura")).toBeVisible();
});

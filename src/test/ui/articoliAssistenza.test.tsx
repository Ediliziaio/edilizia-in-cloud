import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const stato = vi.hoisted(() => ({ inseriti: [] as Record<string, unknown>[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
 const q = { select: () => q, eq: () => q, order: () => tabella === "assistenza_lavorazioni" ? Promise.resolve({ data: [{ id: "fase1", nome: "Riparazione" }], error: null as null }) : q, range: async () => ({ data: stato.inseriti.map((a, i) => ({ ...a, id: `a${i}`, versione: 1 })), error: null as null }), insert: async (r: Record<string, unknown>) => { stato.inseriti.push(r); return { error: null as null }; } };
 return q;
} } }));
import { ArticoliAssistenza } from "@/components/tickets/ArticoliAssistenza";
afterEach(() => { cleanup(); stato.inseriti = []; });
it("crea un articolo con fase, codice, quantità e misure dell'assistenza", async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
 render(<QueryClientProvider client={client}><ArticoliAssistenza companyId="c1" ticketId="t1" canEdit /></QueryClientProvider>);
 fireEvent.click(await screen.findByRole("button", { name: /Aggiungi articolo/ }));
 fireEvent.change(screen.getByLabelText("Descrizione *"), { target: { value: "Guarnizione" } });
 fireEvent.change(screen.getByLabelText("Codice"), { target: { value: "G1" } });
 fireEvent.change(screen.getByLabelText("Quantità *"), { target: { value: "3" } });
 fireEvent.change(screen.getByLabelText("Misure"), { target: { value: "2 m" } });
 await screen.findByRole("option", { name: "Riparazione" });
 fireEvent.change(screen.getByLabelText("Fase"), { target: { value: "fase1" } });
 fireEvent.click(screen.getByRole("button", { name: "Salva articolo" }));
 await waitFor(() => expect(stato.inseriti).toHaveLength(1));
 expect(stato.inseriti[0]).toMatchObject({ company_id: "c1", ticket_id: "t1", nome: "Guarnizione", codice: "G1", quantita: 3, misure: "2 m", fase_id: "fase1" });
 expect(await screen.findByText("Guarnizione")).toBeVisible();
});
it("non permette modifiche in sola lettura", async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><ArticoliAssistenza companyId="c1" ticketId="t1" canEdit={false} /></QueryClientProvider>);
 expect(await screen.findByText(/Nessun articolo inserito/)).toBeVisible();
 expect(screen.queryByRole("button", { name: /Aggiungi articolo/ })).not.toBeInTheDocument();
});
it("filtra per fase e ricerca senza mescolare gli articoli", async () => {
 stato.inseriti = [
  { nome: "Guarnizione", codice: "G1", quantita: 3, unita: "pz", misure: null, fase_id: "fase1" },
  { nome: "Motore", codice: "M2", quantita: 1, unita: "pz", misure: null, fase_id: null },
 ];
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={client}><ArticoliAssistenza companyId="c1" ticketId="t1" canEdit /></QueryClientProvider>);
 expect(await screen.findByText("Guarnizione")).toBeVisible();
 fireEvent.click(await screen.findByRole("button", { name: /Riparazione/ }));
 expect(screen.getByText("Guarnizione")).toBeVisible();
 expect(screen.queryByText("Motore")).not.toBeInTheDocument();
 fireEvent.change(screen.getByRole("textbox", { name: "Cerca articolo" }), { target: { value: "inesistente" } });
 expect(screen.getByText("Nessun articolo corrisponde ai filtri.")).toBeVisible();
 fireEvent.change(screen.getByRole("textbox", { name: "Cerca articolo" }), { target: { value: "" } });
 fireEvent.click(screen.getByRole("button", { name: /Tutte le fasi/ }));
 expect(screen.getByText("Motore")).toBeVisible();
});

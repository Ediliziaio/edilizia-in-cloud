import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const stato = vi.hoisted(() => ({ salvato: null as Record<string, unknown> | null, attesa: null as Promise<void> | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (_tabella: string) => ({
  select: () => {
    const chain = { eq: () => chain, maybeSingle: async () => ({ data: stato.salvato ? { ...stato.salvato, id: "doc1", versione: 1 } : null, error: null as null }), order: async () => ({ data: [{ id: "r1", ore_lavoro_effettive: 2, ore_lavoro: null as null, materiali_usati: [{ descrizione: "Guarnizione", quantita: 3, unita: "pz" }] }], error: null as null }) };
    return chain;
  },
  insert: (payload: Record<string, unknown>) => { stato.salvato = payload; return { select: () => ({ single: async () => { await stato.attesa; return { data: { versione: 1 }, error: null as null }; } }) }; },
}) } }));
import { RendicontoAssistenza } from "@/components/tickets/RendicontoAssistenza";
afterEach(() => { cleanup(); stato.salvato = null; stato.attesa = null; });
it("importa ore e materiali una volta, lascia i prezzi da definire e salva una bozza separata", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const vista = render(<QueryClientProvider client={client}><RendicontoAssistenza ticketId="t1" companyId="c1" titolo="Riparazione" canEdit /></QueryClientProvider>);
  await screen.findByText("Rendiconto autonomo · bozza");
  await waitFor(() => expect(screen.getByRole("button", { name: "Importa dai rapportini" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Importa dai rapportini" }));
  fireEvent.click(screen.getByRole("button", { name: "Importa dai rapportini" }));
  expect(screen.getAllByPlaceholderText("Da definire")).toHaveLength(2);
  expect(screen.getByText(/2 voci da prezzare/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  await waitFor(() => expect(stato.salvato).not.toBeNull());
  expect(stato.salvato).toMatchObject({ company_id: "c1", ticket_id: "t1", righe: [{ descrizione: "Manodopera", quantita: "2", prezzo: "" }, { descrizione: "Guarnizione", quantita: "3", prezzo: "" }] });
  vista.unmount();
  const riapertura = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={riapertura}><RendicontoAssistenza ticketId="t1" companyId="c1" titolo="Riparazione" canEdit /></QueryClientProvider>);
  expect(await screen.findByDisplayValue("Guarnizione")).toBeVisible();
});
it("mostra ma non consente di modificare il rendiconto in sola lettura", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RendicontoAssistenza ticketId="t1" companyId="c1" titolo="Riparazione" canEdit={false} /></QueryClientProvider>);
  expect(await screen.findByRole("button", { name: "Aggiungi voce" })).toBeDisabled();
});
it("durante il salvataggio blocca le modifiche che altrimenti resterebbero fuori dalla bozza salvata", async () => {
  let completa!: () => void; stato.attesa = new Promise((resolve) => { completa = resolve; });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RendicontoAssistenza ticketId="t1" companyId="c1" titolo="Controllo" canEdit /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Aggiungi voce" }));
  fireEvent.change(screen.getByLabelText("Voce 1"), { target: { value: "Controllo caldaia" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
  await waitFor(() => expect(screen.getByLabelText("Voce 1")).toBeDisabled());
  expect(screen.getByLabelText("Note")).toBeDisabled(); expect(screen.getByRole("button", { name: "Aggiungi voce" })).toBeDisabled();
  await act(async () => { completa(); });
  await waitFor(() => expect(screen.getByLabelText("Voce 1")).toBeEnabled());
  expect(stato.salvato).toMatchObject({ righe: [expect.objectContaining({ descrizione: "Controllo caldaia" })] });
});

import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const chiamate = vi.hoisted(() => ({ rpc: vi.fn(), collegaErrore: false, conflitto: false, filtri: [] as Array<[string, unknown]>, valori: [] as unknown[], errore: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: chiamate.errore } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({
    update: (valori: unknown) => {
      chiamate.valori.push(valori);
      const q = { eq: (k: string, v: unknown) => { chiamate.filtri.push([k,v]); return q; }, is: (k: string, v: unknown) => { chiamate.filtri.push([k,v]); return q; }, select: () => q, maybeSingle: async () => ({ data: chiamate.collegaErrore || chiamate.conflitto ? null : { id: "t1" }, error: chiamate.collegaErrore ? new Error("offline") : null }), then: (resolve: (v: unknown) => void) => Promise.resolve({ error: null }).then(resolve) };
      return q;
    },
    select: () => ({ eq: () => ({ eq: () => ({ eq: async () => ({ data: [{ ore_lavoro_effettive: 2, ore_lavoro: 3 }, { ore_lavoro_effettive: 1, ore_lavoro: null }], error: null as null }) }) }) }),
  }), rpc: chiamate.rpc },
}));
vi.mock("@/components/tickets/CreaFatturaAssistenzaDialog", () => ({ CreaFatturaAssistenzaDialog: ({ open, onCreated }: { open: boolean; onCreated: (id: string) => Promise<void> }) => open ? <button onClick={() => void onCreated("doc-creato").catch(() => {})}>Simula fattura creata</button> : null }));
import { TicketCostiCard } from "@/components/tickets/TicketCostiCard";
import { TicketPagamentoCard } from "@/components/tickets/TicketPagamentoCard";

afterEach(() => { cleanup(); chiamate.rpc.mockReset(); chiamate.errore.mockReset(); chiamate.collegaErrore = false; chiamate.conflitto = false; chiamate.filtri = []; chiamate.valori = []; });
function cliente() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { client, invalidate: vi.spyOn(client, "invalidateQueries") };
}

it("aggiorna assistenza e manutenzione dopo il salvataggio dei costi", async () => {
  const { client, invalidate } = cliente();
  render(<QueryClientProvider client={client}><TicketCostiCard ticketId="t1" companyId="c1" ticket={{ ore_effettive: 2, costo_orario_applicato: 10 }} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Salva costi" }));
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin-ticket", "t1"] }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["interventi-impianto"] });
});
it("non salva costi negativi", async () => {
  const { client } = cliente();
  render(<QueryClientProvider client={client}><TicketCostiCard ticketId="t1" companyId="c1" ticket={{}} /></QueryClientProvider>);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Ore" }), { target: { value: "-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva costi" }));
  await waitFor(() => expect(chiamate.errore).toHaveBeenCalledWith("Inserisci valori validi e non negativi."));
  expect(chiamate.filtri).toEqual([]);
});
it("non trasforma le ore previste in ore effettive salvando altri costi", async () => {
  const { client } = cliente();
  render(<QueryClientProvider client={client}><TicketCostiCard ticketId="t1" companyId="c1" ticket={{ durata_ore: 3 }} /></QueryClientProvider>);
  expect(screen.getByText(/Durata prevista/)).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "Ore" })).toHaveValue(null);
  fireEvent.click(screen.getByRole("button", { name: "Salva costi" }));
  await waitFor(() => expect(chiamate.valori).toContainEqual(expect.objectContaining({ ore_effettive: null })));
});
it("segnala quando il salvataggio dei costi non modifica alcun intervento", async () => {
  chiamate.conflitto = true;
  const { client } = cliente();
  render(<QueryClientProvider client={client}><TicketCostiCard ticketId="t1" companyId="c1" ticket={{}} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Salva costi" }));
  await waitFor(() => expect(chiamate.errore).toHaveBeenCalledWith("Intervento non disponibile o non modificabile."));
  expect(chiamate.filtri).toContainEqual(["company_id", "c1"]);
});

it("propone le ore firmate senza sovrascrivere quelle già inserite", async () => {
  const { client } = cliente();
  render(<QueryClientProvider client={client}><TicketCostiCard ticketId="t1" companyId="c1" ticket={{ ore_effettive: 2, costo_orario_applicato: 10 }} /></QueryClientProvider>);
  const usa = await screen.findByRole("button", { name: "Usa queste ore" });
  expect(usa).toBeDisabled();
  const campoOre = screen.getByRole("spinbutton", { name: "Ore" });
  fireEvent.change(campoOre, { target: { value: "" } });
  expect(usa).toBeEnabled();
  fireEvent.click(usa);
  expect(campoOre).toHaveValue(3);
});

it("aggiorna assistenza e manutenzione dopo il salvataggio del pagamento", async () => {
  const { client, invalidate } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: false }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin-ticket", "t1"] }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["interventi-impianto"] });
});

it("rifiuta il salvataggio se pagamento o documento sono cambiati dopo l'apertura", async () => {
  chiamate.conflitto = true;
  const { client, invalidate } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_finale: 100, pagato: false }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamate.errore).toHaveBeenCalledWith(expect.stringMatching(/potrebbero essere cambiati/)));
  expect(chiamate.filtri).toEqual(expect.arrayContaining([["pagato", false], ["importo_finale", 100], ["documento_fiscale_id", null], ["scadenza_id", null]]));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ticket", "t1"] });
});

it("distingue dati salvati, fattura e stato dell'incasso e richiede un importo positivo", () => {
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true }} /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByText("Nessuna fattura collegata")).toBeVisible();
  expect(screen.getByRole("button", { name: "Segna incassato" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crea fattura" })).toBeDisabled();
  fireEvent.change(screen.getByRole("spinbutton", { name: "Finale (€)" }), { target: { value: "50" } });
  expect(screen.getByRole("button", { name: "Segna incassato" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crea fattura" })).toBeDisabled();
  expect(screen.getByText(/non registra un movimento bancario|movimento bancario e la fattura/i)).toBeVisible();
});

it("segna l'incasso manuale tramite operazione atomica sull'importo salvato", async () => {
  chiamate.rpc.mockResolvedValue({ data: "t1", error: null });
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_finale: 100 }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Segna incassato" }));
  await waitFor(() => expect(chiamate.rpc).toHaveBeenCalledWith("assistenza_segna_incassato", { p_ticket: "t1", p_importo: 100 }));
});

it("dopo l'incasso salva usando la nuova versione e conserva l'importo finale", async () => {
  chiamate.rpc.mockResolvedValue({ data: "t1", error: null });
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_preventivato: 100, pagato: false }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Segna incassato" }));
  await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Finale (€)" })).toHaveValue(100));
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamate.filtri).toContainEqual(["pagato", true]));
  expect(chiamate.filtri).toContainEqual(["importo_finale", 100]);
});

it("crea la scadenza con un'operazione atomica e solo sull'importo salvato", async () => {
  chiamate.rpc.mockResolvedValue({ data: "s1", error: null });
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_finale: 100 }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Finale (€)" }), { target: { value: "120" } });
  expect(screen.getByRole("button", { name: /Metti a scadenzario/ })).toBeDisabled();
  fireEvent.change(screen.getByRole("spinbutton", { name: "Finale (€)" }), { target: { value: "100" } });
  fireEvent.click(screen.getByRole("button", { name: /Metti a scadenzario/ }));
  await waitFor(() => expect(chiamate.rpc).toHaveBeenCalledWith("assistenza_crea_scadenza", { p_ticket: "t1", p_importo: 100 }));
});

it("non crea una seconda scadenza o incasso manuale se l'intervento ha già una fattura", () => {
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_finale: 100, documento_fiscale_id: "doc1" }} /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole("button", { name: /Metti a scadenzario/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Segna incassato" })).toBeDisabled();
  expect(screen.getByRole("link", { name: /Apri la fattura/ })).toHaveAttribute("href", "/azienda/documenti/doc1");
  expect(screen.getByText("Fattura collegata")).toBeVisible();
  expect(screen.queryByText("Da incassare")).not.toBeInTheDocument();
});

it("recupera una fattura già creata se il collegamento fallisce, senza offrire di crearne un'altra", async () => {
  chiamate.collegaErrore = true;
  const { client } = cliente();
  render(<QueryClientProvider client={client}><MemoryRouter><TicketPagamentoCard ticketId="t1" companyId="c1" ticket={{ a_pagamento: true, importo_finale: 100 }} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Crea fattura" }));
  fireEvent.click(screen.getByRole("button", { name: "Simula fattura creata" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("non è ancora collegata");
  expect(screen.queryByRole("button", { name: "Crea fattura" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Apri fattura creata" })).toHaveAttribute("href", "/azienda/documenti/doc-creato");
  chiamate.collegaErrore = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova collegamento" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Fattura collegata"));
  expect(screen.queryByRole("button", { name: "Crea fattura" })).not.toBeInTheDocument();
});

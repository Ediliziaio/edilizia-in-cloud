import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/guide/archivio", () => ({ caricaArchivio: async () => ({ guide: [{ id: "7", titolo: "Come metto le ferie?" }] }) }));
import DomandeGuideTab from "@/pages/admin/cs/DomandeGuideTab";

const base = { aziende: ["Impresa di prova"], ultima: "2026-12-31T10:00:00Z", guide: ["7"], aperta: null as string | null, senza: 0, utili: 0, non_utili: 0, sistemata_il: null as string | null };
const dati = {
  totale: 4, senza: 1, non_utili: 0, da_sistemare: 1, aziende: [{ id: "x", nome: "Impresa di prova", volte: 4 }],
  domande: [
    { ...base, chiave: "ferie", domanda: "dove segno le ferie", volte: 3, esito: "nessuna", senza: 3, da_sistemare: true },
    { ...base, chiave: "fattura", domanda: "come faccio una fattura", volte: 1, esito: "trovata", utili: 1, da_sistemare: false },
  ],
};

it("mostra le domande senza risposta, le guide proposte e le segna sistemate", async () => {
  rpc.mockImplementation(async (nome: string) => ({ data: nome === "admin_guide_domande" ? dati : null, error: null }));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><DomandeGuideTab /></QueryClientProvider></MemoryRouter>);
  const tabella = await screen.findByRole("table", { name: "Domande alle guide" });
  expect(within(tabella).getByText("dove segno le ferie")).toBeTruthy();
  expect(within(tabella).getByText("Nessuna guida trovata")).toBeTruthy();
  expect(within(tabella).queryByText("come faccio una fattura")).toBeNull();
  fireEvent.click(within(tabella).getByRole("button", { name: /Apri: dettagli/ }));
  expect((await screen.findAllByText("Come metto le ferie?")).length).toBeGreaterThan(0);
  fireEvent.click(within(tabella).getByRole("button", { name: "Sistemata" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_guida_domanda_sistemata", { p_chiave: "ferie", p_sistemata: true }));
  fireEvent.click(screen.getByRole("button", { name: "Tutte" }));
  expect(within(tabella).getByText("Risolta con la guida")).toBeTruthy();
});

it("un errore si vede e non sembra un elenco vuoto", async () => {
  rpc.mockResolvedValue({ data: null, error: { message: "no" } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DomandeGuideTab /></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText("Non riesco a leggere le domande.")).toBeTruthy();
  expect(screen.queryByText(/Niente da sistemare/)).toBeNull();
});

it("raggruppa i passaggi segnalati separatamente dai voti negativi",async()=>{
  const passo = { ...base, chiave:"passo", aperta:"7", domanda:"Passaggio poco chiaro 3 · guida 7", volte:2, esito:"trovata", da_sistemare:false };
  rpc.mockImplementation(async()=>({data:{...dati,domande:[passo]},error:null}));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><DomandeGuideTab /></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText(/Passaggi poco chiari/)).toBeTruthy();
  expect(screen.getByText(/Passo 3 · Segnalazioni 2/)).toBeTruthy();
});

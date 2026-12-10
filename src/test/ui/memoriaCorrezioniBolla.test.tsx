import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
const api = vi.hoisted(() => ({ leggiMemoriaCorrezioni: vi.fn(), salvaMemoriaCorrezione: vi.fn(), togliMemoriaCorrezione: vi.fn() }));
vi.mock("@/lib/ddt/memoriaCorrezioniApi", () => api);
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
import { MemoriaCorrezioniBolla } from "@/components/ddt/MemoriaCorrezioniBolla";
const riga = (extra = {}): DDTRigaNuova => ({ posizione: 1, codice_articolo: "B0X", descrizione: "Cemento", unita_misura: "SAC", quantita: 2.5, prezzo_unitario: 7,
  importo: 17.5, iva_percentuale: 22, origine: "ai", testo_grezzo: null, note: null, order_item_id: null,
  ai_originale: { codice_articolo: "B0X", descrizione: "Cemento", unita_misura: "SAC", quantita: 25 }, ...extra });
const regola = { id: "r1", company_id: "a", supplier_id: "s", campo: "codice_articolo", originale: "B0X", corretto: "BOX", chiave: "b0x" };
const monta = (righe: DDTRigaNuova[], onRigheChange = vi.fn(), supplierId: string | null = "s") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoriaCorrezioniBolla companyId="a" supplierId={supplierId} righe={righe} onRigheChange={onRigheChange} />
  </QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); api.leggiMemoriaCorrezioni.mockResolvedValue([]); api.salvaMemoriaCorrezione.mockResolvedValue(undefined); api.togliMemoriaCorrezione.mockResolvedValue(undefined); });
afterEach(cleanup);
it("propone senza applicare né salvare automaticamente: richiede un clic", async () => {
  api.leggiMemoriaCorrezioni.mockResolvedValue([regola]); const onRigheChange = vi.fn(); const righe = [riga()];
  monta(righe, onRigheChange); fireEvent.click(screen.getByText("Correzioni ricordate per questo fornitore"));
  const applica = await screen.findByRole("button", { name: "Applica proposta" });
  expect(onRigheChange).not.toHaveBeenCalled(); expect(api.salvaMemoriaCorrezione).not.toHaveBeenCalled();
  fireEvent.click(applica); expect(onRigheChange).toHaveBeenCalledWith([{ ...righe[0], codice_articolo: "BOX" }]);
});
it("ricorda solo dopo conferma esplicita e consente la rimozione indipendente dalla registrazione bolla", async () => {
  const righe = [riga({ codice_articolo: "BOX" })];
  monta(righe); fireEvent.click(screen.getByText("Correzioni ricordate per questo fornitore"));
  const salva = await screen.findByRole("button", { name: "Ricorda questa correzione" });
  await waitFor(() => expect(salva).not.toBeDisabled()); expect(api.salvaMemoriaCorrezione).not.toHaveBeenCalled();
  api.leggiMemoriaCorrezioni.mockResolvedValue([regola]); fireEvent.click(salva);
  await waitFor(() => expect(api.salvaMemoriaCorrezione).toHaveBeenCalledWith("a", "s", { campo: "codice_articolo", originale: "B0X", corretto: "BOX", chiave: "codice_articolo:b0x" }));
  fireEvent.click(await screen.findByText(/Consulta o rimuovi le regole/));
  const rimuovi = screen.getByRole("button", { name: "Rimuovi regola" }); await waitFor(() => expect(rimuovi).not.toBeDisabled());
  fireEvent.click(rimuovi); await waitFor(() => expect(api.togliMemoriaCorrezione).toHaveBeenCalledWith("a", "s", "r1"));
});
it("un errore della memoria non blocca la bolla e non finge un salvataggio riuscito", async () => {
  api.salvaMemoriaCorrezione.mockRejectedValue(new Error("denied")); monta([riga({ codice_articolo: "BOX" })]);
  fireEvent.click(screen.getByText("Correzioni ricordate per questo fornitore"));
  const salva = await screen.findByRole("button", { name: "Ricorda questa correzione" }); await waitFor(() => expect(salva).not.toBeDisabled());
  fireEvent.click(salva); expect(await screen.findByRole("alert")).toHaveTextContent("Operazione non riuscita");
  expect(screen.queryByText("Correzione ricordata per il fornitore.")).toBeNull();
});
it("senza fornitore identificato non legge né propone regole", () => {
  monta([riga()], vi.fn(), null); expect(api.leggiMemoriaCorrezioni).not.toHaveBeenCalled();
  expect(screen.queryByText("Correzioni ricordate per questo fornitore")).toBeNull();
});

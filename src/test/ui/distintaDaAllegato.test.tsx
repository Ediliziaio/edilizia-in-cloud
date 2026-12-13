import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DistintaDaAllegato } from "@/components/tesoreria/DistintaDaAllegato";

const mock = vi.hoisted(() => ({ eq: vi.fn(), list: vi.fn(), download: vi.fn(), leggi: vi.fn(), registra: vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/finance/distintaLeggiFile", () => ({ MAX_FILE: 1024, leggiEffettiDaFile: mock.leggi }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select() { return this; }, eq: mock.eq, ilike() { return this; }, order() { return this; }, range: mock.list }),
    storage: { from: () => ({ download: mock.download }) },
  },
}));
const pdf = { id: "1", file_name: "Ri.Ba. ottobre.pdf", storage_path: "azienda/a.pdf", created_at: "2026-11-02", size_bytes: 10 };
beforeEach(() => {
  vi.resetAllMocks();
  mock.eq.mockReturnThis();
  mock.list.mockResolvedValue({ data: [pdf, { ...pdf, id: "2", file_name: "altro.pdf", storage_path: "altra/f.pdf" },
    { ...pdf, id: "3", file_name: "collegato.pdf", bank_transaction_id: "diverso" }] });
  mock.download.mockResolvedValue({ data: new Blob(["pdf"]) });
  mock.leggi.mockResolvedValue({ via: "pdf_visione", effetti: [{ fornitore: "Alfa", numero: "45", importo: 10, riga: 1 }] });
  mock.registra.mockResolvedValue(true);
});
afterEach(async () => {
  cleanup();
  // Radix ripristina il focus nel timer successivo allo smontaggio, prima che jsdom venga chiuso.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
});
function mostra() {
  render(<QueryClientProvider client={new QueryClient()}>
    <DistintaDaAllegato companyId="azienda" movimentoId="tx" importo={15} disabled={false} onConfronta={mock.registra} />
  </QueryClientProvider>);
  expect(mock.list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Usa un PDF già allegato"));
}
it("filtra per azienda, confronta i centesimi e registra solo su conferma", async () => {
  mostra();
  const file = await screen.findByText(pdf.file_name);
  expect(mock.eq).toHaveBeenCalledWith("company_id", "azienda");
  expect(screen.queryByText("altro.pdf")).toBeNull();
  expect(screen.queryByText("collegato.pdf")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "riba" } });
  fireEvent.click(file);
  expect(await screen.findByText(/Banca meno documenti.*5,00/)).toBeInTheDocument();
  expect(mock.registra).not.toHaveBeenCalled();
  const button = screen.getByText("Aggiungi al confronto");
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(mock.registra).toHaveBeenCalledTimes(1));
  expect(mock.leggi).toHaveBeenCalledTimes(1);
  expect(mock.download).toHaveBeenCalledWith(pdf.storage_path);
});
it("un errore di lettura non crea effetti e permette di riprovare", async () => {
  mock.download.mockResolvedValueOnce({ error: new Error("offline") });
  mostra();
  fireEvent.click(await screen.findByText(pdf.file_name));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(mock.registra).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(pdf.file_name));
  fireEvent.click(await screen.findByText("Indietro"));
  expect(mock.registra).not.toHaveBeenCalled();
});

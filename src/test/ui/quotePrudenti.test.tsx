import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RipartizioneMovimento } from "@/components/tesoreria/RipartizioneMovimento";
import { type BankMovement, bankRpc } from "@/lib/finance/bankWorkspace";
vi.mock("@/lib/finance/bankWorkspace", async (original) => ({ ...await original<object>(), bankRpc: vi.fn() }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function prepara() {
  const m = {
    id: "mov",
    description: "Bonifico 12/A, 13/B",
    status: "booked",
    currency: "EUR",
    debtor_name: "Impresa Alfa",
    amount: 732,
    links: { remaining: 732, revision: 4 },
  } as unknown as BankMovement;
  const conferma = vi.fn();
  const candidati = ["12/A", "13/B"].map((id, i) => ({
    id,
    key: id,
    tipo: "invoice" as const,
    titolo: id,
    residuo: i ? 332.01 : 399.99,
    sottotitolo: "Impresa Alfa · 2026-03-01",
  }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RipartizioneMovimento
        contesto={{ company: "lab", m }}
        resto={732}
        candidati={candidati}
        inCorso={false}
        etichettaDocumenti="fatture"
        onConferma={conferma}
      />
    </QueryClientProvider>,
  );
  return conferma;
}
it("simula il cumulativo e salva soltanto le quote", async () => {
  vi.mocked(bankRpc).mockResolvedValue([]);
  const conferma = prepara();
  fireEvent.click(screen.getByRole("button", { name: /Prepara le fatture citate/ }));
  expect(screen.getByRole("region", { name: "Simulazione" })).toBeTruthy();
  expect(bankRpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Salva quote" }));
  expect(bankRpc).toHaveBeenCalledWith(
    "tes_bozza",
    expect.objectContaining({
      p_revision: 4,
      p_azione: "salva",
      p_scelte: [{ tipo: "invoice", id: "12/A", importo: 399.99 }, {
        tipo: "invoice",
        id: "13/B",
        importo: 332.01,
      }],
    }),
  );
  expect(conferma).not.toHaveBeenCalled();
});
it("non applica una bozza contenente un documento scomparso", async () => {
  vi.mocked(bankRpc).mockResolvedValue([{ tipo: "invoice", id: "12/A", importo: 90 }, {
    tipo: "invoice",
    id: "sparito",
    importo: 100,
  }]);
  const conferma = prepara();
  fireEvent.click(screen.getByRole("button", { name: "Riprendi bozza" }));
  await screen.findByText(/Controlla importi e documenti/i);
  expect(screen.queryByLabelText("Importo per 12/A")).toBeNull();
  expect(conferma).not.toHaveBeenCalled();
});

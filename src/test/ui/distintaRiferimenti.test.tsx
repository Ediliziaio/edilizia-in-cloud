import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DistintaDocumentiArea } from "@/components/tesoreria/DistintaDocumentiArea";
import { riferimentiMultipli, verificaAbbinamento } from "@/lib/finance/distintaRibaRiferimenti";
import type { RigaConfronto } from "@/lib/finance/distintaRibaConfronto";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(cleanup);

function riga(numero: string, importo: number): RigaConfronto {
  return { stato: "da_decidere", chiave: numero, famiglia: "nostra_rata_in_piu", azione: null,
    automatica: false, scarto: -importo, prova: "", loro: null,
    nostro: { fornitore: "Alfa SPA", numero_fattura: numero, rata_id: numero, importo } };
}
const gruppo = (numero: string): RigaConfronto => ({
  ...riga("effetto", 30), famiglia: "fattura_mancante", nostro: null,
  loro: { fornitore: "Alfa S.p.A.", numero, importo: 30, effetto_id: "effetto" },
});
it("non deduce le fatture omesse e richiede righe univoche, importi e fornitore", () => {
  const a = riga("10", 10), b = riga("11", 20);
  expect(riferimentiMultipli([a, b, gruppo("10, 11")])[0].coincide).toBe(true);
  expect(riferimentiMultipli([a, b, gruppo("10, 11…")])[0].coincide).toBe(false);
  expect(riferimentiMultipli([a, a, b, gruppo("10, 11")])[0].coincide).toBe(false);
  expect(riferimentiMultipli([a, riga("11", 20.01), gruppo("10, 11")])[0].coincide).toBe(false);
  expect(riferimentiMultipli([a, { ...b, nostro: { ...b.nostro, fornitore: "Beta" } }, gruppo("10, 11")])[0].coincide).toBe(false);
});

it("blocca la chiusura finché i riferimenti divergenti non sono verificati senza scrivere pagamenti", async () => {
  const r: RigaConfronto = { ...riga("A/10", 30), famiglia: null, stato: "abbinata", scarto: 0, loro: gruppo("A-11").loro };
  expect(verificaAbbinamento({ ...r, loro: gruppo("A-10").loro })).toBe(false);
  rpc.mockResolvedValue({ data: { righe: [r], documenti: [{ id: "doc", nome_file: "lista.pdf", effetti: 1, importo_totale: 30 }],
    strumento: "riba", residuo: 30, da_decidere: 0, importo_banca: 30, loro: 30, scarto_documenti: 0 } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>
    <DistintaDocumentiArea companyId="a" movimentoId="b" dataDistinta={null} onChiusa={vi.fn()} />
  </QueryClientProvider>);
  const verifica = await screen.findByRole("checkbox", { name: /Ho verificato/ });
  const chiudi = screen.getByRole("button", { name: "Chiudi la distinta" });
  expect(chiudi).toBeDisabled();
  fireEvent.click(verifica);
  expect(chiudi).toBeEnabled();
  fireEvent.click(verifica);
  expect(chiudi).toBeDisabled();
  expect(rpc.mock.calls.map(args => args[0])).toEqual(["distinta_confronto"]);
});

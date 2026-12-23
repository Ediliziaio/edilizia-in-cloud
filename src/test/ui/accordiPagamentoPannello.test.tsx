/**
 * Accordi di pagamento: confermati tutti gli accordi, le rate già arrivate senza scadenza restano
 * da datare. Il comando che le mostra non può dipendere dall'elenco dei fornitori senza accordo.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AccordiPagamentoPanel } from "@/components/suppliers/AccordiPagamento";

const finto = vi.hoisted(() => ({ righe: [] as Record<string, unknown>[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async () => ({ data: finto.righe, error: null as null }) },
}));

const proposta = {
  fornitore_id: "f1", fornitore: "Rossi Serramenti", termini_giorni: null as null, termini_fine_mese: null as null,
  metodo_attuale: null as null, rate_senza_data: 2, importo_senza_data: 900, fatture_lette: 8, prove: 8,
  fatture_rateizzate: 0, mediana_giorni: 60, giorni_minimi: 60, giorni_massimi: 60, a_fine_mese: 8,
  proposta_giorni: 60, proposta_fine_mese: true, proposta_metodo: "bonifico", azzeccate: 8, concordi: true,
  motivo: "mediana 60 giorni su 8 fatture",
};
const apri = (righe: Record<string, unknown>[], puoModificare = true) => {
  finto.righe = righe;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AccordiPagamentoPanel companyId="azienda" puoModificare={puoModificare} />
    </QueryClientProvider>,
  );
};
afterEach(cleanup);

describe("Accordi di pagamento", () => {
  it("anche senza fornitori da sistemare si possono datare le rate senza scadenza", async () => {
    apri([]);
    expect(await screen.findByText("Nessun accordo da sistemare")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rate senza scadenza/ })).toBeEnabled();
  });
  it("toccare la riga, non solo la casella, sceglie il fornitore", async () => {
    apri([proposta]);
    fireEvent.click(await screen.findByText("Rossi Serramenti"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("button", { name: "Conferma 1 accordo" })).toBeEnabled();
  });
  it("in sola lettura non c'è niente da scegliere", async () => {
    apri([proposta], false);
    expect(await screen.findByText("Rossi Serramenti")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { AvvisoImportBanca } from "@/components/tesoreria/AvvisoImportBanca";

const stato = vi.hoisted(() => ({ errore: null as string | null, giro: "error" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const righe = tabella === "bank_connections"
    ? [{ id: "b", institution_name: "Banca di prova", status: "linked", error_message: stato.errore, last_sync_at: "2026-12-26T09:12:00Z" }]
    : [{ connection_id: "b", status: stato.giro, error_message: stato.errore, started_at: "2026-12-28T14:41:00Z" }];
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe, error: null }).then(ok) };
  for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
  return q;
} } }));
beforeEach(() => { stato.errore = null; stato.giro = "error"; });
const mostra = (soloGuasti: boolean) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <AvvisoImportBanca companyId="azienda" soloGuasti={soloGuasti} /><span>pronto</span>
</QueryClientProvider>);

it("sopra i movimenti dice quale banca non risponde, da quando e che cosa fare", async () => {
  stato.errore = "La banca non risponde.";
  mostra(true);
  expect(await screen.findByText(/Banca di prova · La banca non risponde/)).toBeInTheDocument();
  expect(screen.getByText(/Ultimo aggiornamento riuscito/)).toBeInTheDocument();
  expect(screen.getByText(/Riprova da «Aggiorna movimenti»/)).toBeInTheDocument();
});

it("con l'elenco vuoto spiega solo la banca senza movimenti: il guasto è già scritto sopra", async () => {
  stato.giro = "empty";
  mostra(false);
  expect(await screen.findByText(/non ha ancora dato nessun movimento/)).toBeInTheDocument();
});

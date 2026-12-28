import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AvvisiAbbinamento } from "@/components/tesoreria/AvvisiAbbinamento";
import { RipartizioneMovimento, type CandidatoRipartizione } from "@/components/tesoreria/RipartizioneMovimento";

const db = vi.hoisted(() => ({ tabelle: {} as Record<string, unknown[]>, errore: null as Error | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      const q = { select: () => q, eq: () => q, in: async () => ({ data: db.errore ? null : db.tabelle[t] ?? [], error: db.errore }) };
      return q;
    },
  },
}));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => { db.errore = null; db.tabelle = {}; });
afterEach(cleanup);

const movimento = { transaction_type: "debit" as const, booking_date: "2026-12-12", description: "BONIFICO CONSORZIO LAGHI" };
const rata: CandidatoRipartizione = { key: "rata_fornitore:r", tipo: "rata_fornitore", id: "r", titolo: "Rata 1 · 88/A", sottotitolo: "Verdi srl · 2027-01-31", residuo: 100 };

it("li mostra sotto i documenti scelti e lascia confermare", async () => {
  db.tabelle = { rate_fornitori: [{ id: "r", fattura_ricevuta_id: "f" }], fatture_ricevute: [{ id: "f", data_fattura: "2026-12-20" }] };
  const onConferma = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <RipartizioneMovimento resto={100} candidati={[rata]} inCorso={false} etichettaDocumenti="scadenze" onConferma={onConferma}
      avvisi={(scelti) => <AvvisiAbbinamento company="a" movimento={movimento} documenti={scelti} />} />
  </QueryClientProvider>);
  expect(screen.queryByText(/non compare/)).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /Rata 1/ }));
  expect(screen.getByText(/non compare «Verdi srl»/)).toBeInTheDocument();
  expect(await screen.findByText(/la fattura è del 20 dic 2026, dopo il pagamento del 12 dic 2026/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  expect(onConferma).toHaveBeenCalledTimes(1);
});

it("se la data non si legge lo dice, non tace", async () => {
  db.errore = new Error("rete");
  render(<QueryClientProvider client={new QueryClient()}>
    <AvvisiAbbinamento company="a" movimento={{ ...movimento, description: "Verdi" }} documenti={[rata]} />
  </QueryClientProvider>);
  expect(await screen.findByText(/Non è stato possibile leggere la data/)).toBeInTheDocument();
});

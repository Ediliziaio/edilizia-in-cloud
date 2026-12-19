/**
 * «Collega a una fattura arrivata dopo»: si sceglie la fattura, si vede cosa succede, si collega;
 * con importi diversi serve la spunta «è la stessa spesa»; il collegamento si può annullare dal toast.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  chiamate: [] as Array<{ nome: string; args: Record<string, unknown> }>,
  candidate: [] as unknown[],
  offline: false,
  errore: null as null | { message: string },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      if (stato.offline) return { error: { message: "offline" }, data: null };
      stato.chiamate.push({ nome, args });
      if (nome === "uscita_fatture_candidate") return { data: stato.candidate, error: null as null | { message: string } };
      return { data: { collegata: true }, error: stato.errore };
    },
  },
}));

import { toast } from "sonner";
import { CollegaUscitaAFattura } from "@/components/fatturazione/CollegaUscitaAFattura";

const uscita = { id: "u1", name: "Bonifico fornitore", amount: 100, vat_rate: 22 };
const fattura = (extra: Record<string, unknown> = {}) => ({
  fattura_id: "f1", numero_fattura: "FT-7", data_fattura: "2026-12-01", fornitore: "Rossi srl", totale: 122,
  stesso_fornitore: true, differenza: 0, importo_coincide: true, costo_fattura_id: null as string | null, costo_fattura_importo: null as number | null, ...extra,
});

function monta(onChiudi = vi.fn(), collegata = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><CollegaUscitaAFattura costo={uscita} aperto onChiudi={onChiudi} collegata={collegata} /></QueryClientProvider>);
  return { onChiudi, collegata };
}

beforeEach(() => { stato.offline = false; stato.chiamate = []; stato.errore = null; stato.candidate = [fattura()]; vi.clearAllMocks(); });
afterEach(cleanup);

describe("Collega l'uscita a una fattura", () => {
  it("distingue una ricerca fallita da un elenco vuoto e consente di riprovare", async () => {
    stato.offline = true;
    monta();
    const riprova = await screen.findByRole("button", { name: "Riprova" });
    expect(screen.queryByText(/Nessuna fattura da collegare/)).not.toBeInTheDocument();
    stato.offline = false;
    fireEvent.click(riprova);
    expect(await screen.findByRole("radio")).toBeInTheDocument();
  });

  it("senza scelta il pulsante è spento; scelta la fattura spiega l'effetto e collega", async () => {
    const { onChiudi, collegata } = monta();
    const bottone = await screen.findByRole("button", { name: "Collega alla fattura" });
    expect(bottone).toBeDisabled();
    fireEvent.click(await screen.findByRole("radio", { name: /FT-7/ }));
    expect(screen.getByText("Il pagamento già registrato resta com'è: nessun movimento si sposta.")).toBeInTheDocument();
    expect(bottone).toBeEnabled();
    fireEvent.click(bottone);
    await waitFor(() => expect(onChiudi).toHaveBeenCalled());
    expect(collegata).toHaveBeenCalled();
    expect(stato.chiamate.find((c) => c.nome === "uscita_collega_fattura")?.args).toEqual({ p_costo: "u1", p_fattura: "f1", p_forza: false });
  });

  it("se la fattura aveva già un costo lo dice, e con importi diversi chiede la spunta", async () => {
    stato.candidate = [fattura({ importo_coincide: false, differenza: 30, totale: 152, costo_fattura_id: "c9", costo_fattura_importo: 124.59 })];
    monta();
    fireEvent.click(await screen.findByRole("radio", { name: /FT-7/ }));
    expect(screen.getByText(/si annulla, non si cancella/)).toBeInTheDocument();
    const bottone = screen.getByRole("button", { name: "Collega alla fattura" });
    expect(bottone).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(bottone).toBeEnabled();
    fireEvent.click(bottone);
    await waitFor(() => expect(stato.chiamate.find((c) => c.nome === "uscita_collega_fattura")?.args.p_forza).toBe(true));
  });

  it("il toast offre di annullare il collegamento", async () => {
    monta();
    fireEvent.click(await screen.findByRole("radio", { name: /FT-7/ }));
    fireEvent.click(screen.getByRole("button", { name: "Collega alla fattura" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const opzioni = (toast.success as unknown as { mock: { calls: Array<[string, { action: { onClick: () => void } }]> } }).mock.calls[0][1];
    opzioni.action.onClick();
    await waitFor(() => expect(stato.chiamate.some((c) => c.nome === "uscita_scollega_fattura")).toBe(true));
  });

  it("un rifiuto del server resta in vista e il dialogo non si chiude", async () => {
    stato.errore = { message: "La fattura è già collegata a un'altra uscita." };
    const { onChiudi } = monta();
    fireEvent.click(await screen.findByRole("radio", { name: /FT-7/ }));
    fireEvent.click(screen.getByRole("button", { name: "Collega alla fattura" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onChiudi).not.toHaveBeenCalled();
  });
});

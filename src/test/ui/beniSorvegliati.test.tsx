import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const s = vi.hoisted(() => ({
  imp: null as Record<string, unknown> | null,
  beni: [] as RigaFinta[],
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewPrimaNota: true, solaLettura: false }),
}));
vi.mock("@/hooks/useImpostazioniIVA", () => ({
  useImpostazioniIVA: () => ({ impostazioni: s.imp, isLoading: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const q: Record<string, unknown> = {};
      const self = () => q as never;
      Object.assign(q, {
        select: self,
        eq: self,
        gte: self,
        lte: self,
        gt: self,
        order: self,
        limit: self,
        abortSignal: () => Promise.resolve({ data: s.beni, error: null }),
      });
      return q;
    },
    rpc: () => Promise.resolve({ data: null, error: null }),
  },
}));
import { BeniSorvegliati } from "@/components/contabilita/BeniSorvegliati";

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

/** La riga come la restituisce il database: i `numeric` arrivano come stringa. */
interface RigaFinta {
  id: string;
  fattura_ricevuta_id: string | null;
  documento_riferimento: string | null;
  descrizione: string;
  natura: string;
  data_acquisto: string;
  data_entrata_funzione: string | null;
  data_ultimazione: string | null;
  costo_unitario: string;
  imposta_acquisto: string;
  imposta_detratta: string;
  percentuale_detrazione_origine: string;
  coefficiente_ammortamento: string | null;
  pro_rata_applicabile: boolean;
  opzione_sotto_soglia: boolean;
  anno_inizio_sorveglianza: number | null;
  anni_sorveglianza: number;
  anno_fine_sorveglianza: number | null;
  stato: string;
  data_uscita: string | null;
  motivo_uscita: string | null;
  note: string | null;
}

/** Il capannone del caso di accettazione: imposta 125.000, detratta 100.000 all'80%. */
const capannone: RigaFinta = {
  id: "f1",
  fattura_ricevuta_id: null,
  documento_riferimento: "Rogito del 01/06/2024",
  descrizione: "Capannone di via Roma",
  natura: "fabbricato",
  data_acquisto: "2024-06-01",
  data_entrata_funzione: null,
  data_ultimazione: null,
  costo_unitario: "568181.82",
  imposta_acquisto: "125000.00",
  imposta_detratta: "100000.00",
  percentuale_detrazione_origine: "80.00",
  coefficiente_ammortamento: "3.00",
  pro_rata_applicabile: true,
  opzione_sotto_soglia: false,
  anno_inizio_sorveglianza: 2024,
  anni_sorveglianza: 10,
  anno_fine_sorveglianza: 2033,
  stato: "sorvegliato",
  data_uscita: null,
  motivo_uscita: null,
  note: null,
};

/** Un bene la cui sorveglianza è finita nel 2022: non deve produrre numeri nel 2026. */
const furgoneVecchio: RigaFinta = {
  ...capannone,
  id: "v1",
  descrizione: "Furgone del 2018",
  natura: "ammortizzabile",
  data_acquisto: "2018-01-01",
  data_entrata_funzione: "2018-01-01",
  imposta_acquisto: "6600.00",
  imposta_detratta: "5280.00",
  coefficiente_ammortamento: "20.00",
  anni_sorveglianza: 5,
  anno_inizio_sorveglianza: 2018,
  anno_fine_sorveglianza: 2022,
};

beforeEach(() => {
  s.imp = { pro_rata_percentuale: 65 };
  s.beni = [capannone, furgoneVecchio];
});
afterEach(() => cleanup());

describe("beni sotto sorveglianza", () => {
  it("mostra il decimo del fabbricato e il totale dell'anno, senza accordion", async () => {
    wrap(<BeniSorvegliati anno={2026} />);
    expect(await screen.findByText("Capannone di via Roma")).toBeInTheDocument();
    // 125.000 × (80% − 65%) / 10 = 1.875, a sfavore.
    const righe = screen.getAllByText(/1\.875,00/);
    expect(righe.length).toBeGreaterThan(0);
    expect(screen.getAllByText(/a sfavore/).length).toBeGreaterThan(0);
    // La sorveglianza va dal 2024 al 2033: otto anni residui nel 2026.
    expect(screen.getByText("2024–2033")).toBeInTheDocument();
    expect(screen.getByText("8 anni")).toBeInTheDocument();
  });

  it("il bene fuori sorveglianza resta in elenco ma senza rettifica", async () => {
    wrap(<BeniSorvegliati anno={2026} />);
    expect(await screen.findByText("Furgone del 2018")).toBeInTheDocument();
    expect(screen.getByText("fuori sorveglianza")).toBeInTheDocument();
    expect(screen.getByText("finita")).toBeInTheDocument();
  });

  it("dice che la rettifica va in dichiarazione annuale, non nella liquidazione", async () => {
    wrap(<BeniSorvegliati anno={2026} />);
    expect(
      await screen.findByText(/nella dichiarazione annuale/i),
    ).toBeInTheDocument();
  });

  it("senza percentuale dell'anno elenca i beni e non inventa uno zero", async () => {
    s.imp = { pro_rata_percentuale: null };
    wrap(<BeniSorvegliati anno={2026} />);
    expect(await screen.findByText("Capannone di via Roma")).toBeInTheDocument();
    expect(screen.getAllByText("non impostata").length).toBeGreaterThan(0);
    expect(screen.getByText("non calcolata")).toBeInTheDocument();
  });

  it("senza beni lo dice, invece di mostrare una tabella vuota", async () => {
    s.beni = [];
    wrap(<BeniSorvegliati anno={2026} />);
    expect(await screen.findByText(/Nessun bene nel registro/)).toBeInTheDocument();
  });
});

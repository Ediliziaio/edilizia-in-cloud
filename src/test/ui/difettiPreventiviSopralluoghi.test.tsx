import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ComputoEconomia from "@/components/computo/ComputoEconomia";
import { PianificaSopralluogoDialog } from "@/components/sopralluoghi/PianificaSopralluogoDialog";
import SettingsBilling from "@/pages/azienda/settings/SettingsBilling";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";

const stato = vi.hoisted(() => ({ nativo: true, programmi: [] as unknown[], registro: [] as unknown[], filtri: [] as string[] }));
vi.mock("@/hooks/useAnalisiCostiPreventivo", () => ({ useAnalisiCostiPreventivo: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const righe = () => (tabella === "billing_integrations" ? stato.programmi : stato.registro);
      const q = {
        select: () => q,
        eq: () => q,
        in: (c: string, v: string[]) => { stato.filtri.push(`${c} in ${v.join(",")}`); return q; },
        order: () => q,
        limit: () => q,
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: righe() as unknown, error: null as unknown }).then(ok),
      };
      return q;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "demo" } }) }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: stato.nativo }) }));
vi.mock("@/components/impostazioni/BarraImpostazioni", () => ({ BarraImpostazioni: (): null => null }));
vi.mock("@/components/billing/ItalaPlatformConnection", () => ({ ItalaPlatformConnection: (): null => null }));
vi.mock("@/components/billing/MassiveImportPanel", () => ({ MassiveImportPanel: (): null => null }));
vi.mock("@/components/billing/StoricoGiaRegistrato", () => ({ StoricoGiaRegistrato: (): null => null }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useTecniciAzienda", () => ({ useTecniciAzienda: () => new Set() }));
vi.mock("@/hooks/useGoogleCalendarSync", () => ({ useGoogleCalendarSync: () => ({}) }));
vi.mock("@/hooks/useAppleCalendarSync", () => ({ useAppleCalendarSync: () => ({}) }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
});
afterEach(() => { cleanup(); stato.filtri.length = 0; });

const conDati = (nodo: React.ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{nodo}</QueryClientProvider></MemoryRouter>,
);

describe("Sconto del preventivo", () => {
  it("cambiando da euro a percentuale il numero si svuota", async () => {
    const cambia = vi.fn();
    const b = { ...bozzaVuota(), voci: [{ ...voceVuota(), id: "v1", descrizione: "Lavoro", quantita: "1", prezzo: "351" }],
      sconto: { tipo: "importo" as const, valore: "60", descrizione: "" } };
    render(<ComputoEconomia bozza={b} totale={351} onChange={cambia} />);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Tipo di sconto" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "In percentuale" }));
    expect(cambia).toHaveBeenCalledWith(expect.objectContaining({ sconto: { tipo: "percentuale", valore: "", descrizione: "" } }));
  });
});

describe("Sposta il sopralluogo", () => {
  it("senza incaricato propone Nessuno e non parla del calendario del tecnico", () => {
    const sopralluogo = { id: "s", code: "SOP-1", technician_id: null, scheduled_at: null, appointment_id: null } as never;
    conDati(<PianificaSopralluogoDialog sopralluogo={sopralluogo} onClose={vi.fn()} />);
    expect(screen.getByText("Nessuno")).toBeInTheDocument();
    expect(screen.getByText(/Senza un tecnico l'appuntamento va nel calendario dell'azienda/)).toBeInTheDocument();
    expect(screen.queryByText(/calendario del tecnico/)).not.toBeInTheDocument();
  });
});

describe("Impostazioni, programma di fatturazione", () => {
  it("senza programma collegato non dice che resta collegato", async () => {
    stato.programmi = []; stato.registro = [];
    conDati(<SettingsBilling />);
    expect(await screen.findByText("Nessun log di sincronizzazione.")).toBeInTheDocument();
    expect(screen.queryByText(/resta collegato/)).not.toBeInTheDocument();
  });
  it("il registro usa parole normali e lascia fuori le email", async () => {
    stato.programmi = [{ id: "p", provider: "fattureincloud", is_active: true, created_at: "2026-01-01" }];
    stato.registro = [{ id: "l", provider: "fattureincloud", action: "mark_paid", direction: "push", status: "success", executed_at: "2026-12-28T10:00:00Z" }];
    conDati(<SettingsBilling />);
    expect(await screen.findByText("Invio del saldo di una fattura")).toBeInTheDocument();
    expect(screen.queryByText("mark_paid")).not.toBeInTheDocument();
    expect(screen.queryByText("push")).not.toBeInTheDocument();
    expect(screen.getByText(/resta collegato/)).toBeInTheDocument();
    expect(stato.filtri.join()).toContain("provider in fattureincloud");
    expect(stato.filtri.join()).not.toContain("email");
  });
});

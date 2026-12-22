// Impostazioni → Acquisti e materiali: niente scelte che non fanno niente, niente cifre di un'altra azienda, le due
// soglie sulla stessa riga.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ attiva: true, quadratura: vi.fn(), discordanze: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_admin", effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false }) }));
vi.mock("@/components/settings/NumerazioneOrdiniConfig", () => ({ default: (): null => null }));
vi.mock("@/hooks/useImpostazioniAcquisti", () => {
  const ferma = { mutate: vi.fn(), isPending: false, isError: false };
  return {
    useImpostazioniAcquisti: () => ({
      impostazioni: { validazione_obbligatoria: false, giorni_consegna_predefiniti: 7, promemoria_attivo: true, conferma_giorni_promemoria: 3, conferma_tolleranza_mm: 5 },
      isLoading: false, salva: ferma, salvaConferma: ferma,
    }),
    useQuantiValidatori: () => ({ data: 1 }),
    useFattureNelloScadenzario: () => ({ data: false, isLoading: false }),
    useSalvaFattureNelloScadenzario: () => ferma,
    useSoglieQuadratura: () => ({ data: { attiva: stato.attiva, scarto_pct: 1, scarto_euro: 500, sua_pct: null, sua_euro: null }, isLoading: false }),
    useSalvaSoglieQuadratura: () => ({ ...ferma, mutate: stato.quadratura }),
    useSoglieDiscordanze: () => ({ data: { scarto_pct: 2, scarto_euro: 5, attesa_giorni: 60, sua_pct: null, sua_euro: null, sue_giorni: null }, isLoading: false }),
    useSalvaSoglieDiscordanze: () => ({ ...ferma, mutate: stato.discordanze }),
  };
});

import SettingsAcquistiMateriali from "@/pages/azienda/settings/SettingsAcquistiMateriali";

beforeEach(() => { vi.clearAllMocks(); stato.attiva = true; });
afterEach(cleanup);

it("non propone la modalità automatica, che non fa niente", () => {
  render(<SettingsAcquistiMateriali />);
  expect(screen.queryByText("Modalità gestione materiali")).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
});

it("con gli avvisi spenti non racconta il caso di un'altra azienda", () => {
  stato.attiva = false;
  render(<SettingsAcquistiMateriali />);
  expect(document.body.textContent).toContain("bisogna andarlo a guardare");
  expect(document.body.textContent).not.toMatch(/24\.671|tre mesi/);
});

it("percentuale ed euro stanno insieme e salvano come prima, vuoto compreso", async () => {
  render(<SettingsAcquistiMateriali />);
  const [bolla, banca] = screen.getAllByLabelText("Scarto minimo in percentuale");
  expect(bolla).toHaveAttribute("placeholder", "2");
  expect(banca).toHaveAttribute("placeholder", "1");
  fireEvent.change(banca, { target: { value: "2,5" } });
  fireEvent.blur(banca);
  await waitFor(() => expect(stato.quadratura).toHaveBeenCalledWith({ attiva: true, pct: 2.5, euro: null }));
  fireEvent.change(bolla, { target: { value: "3" } });
  fireEvent.blur(bolla);
  await waitFor(() => expect(stato.discordanze).toHaveBeenCalledWith({ pct: 3, euro: null, giorni: null }));
});

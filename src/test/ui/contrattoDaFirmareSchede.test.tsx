/**
 * «Contratto da firmare» nella scheda persona e nella manutenzione (22/12/2026): il pulsante c'è e apre il modello coi
 * dati della scheda. Le due pagine sono state riscritte mentre nasceva: qui si vede se una prossima unione lo perde.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { HrProfilo } from "@/types/hr";

const stato = vi.hoisted(() => ({ dialogo: vi.fn(), vedeImporti: true, dati: {} as Record<string, unknown> }));
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
vi.mock("@/components/condizioni/ContrattoDaModelloDialog", () => ({
  default: (p: { onChiudi: () => void }) => { stato.dialogo(p); return <button type="button" onClick={p.onChiudi}>chiudi il contratto</button>; },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  isLoading: false, solaLettura: false, onlyAssigned: false, canEditPersone: true, canViewPersone: true, canViewOrders: false, canViewBilling: true, canViewCosts: stato.vedeImporti,
}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: stato.dati[String(queryKey[0])] ?? [] as unknown[], isLoading: false, isError: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

// Scheda persona: quello che sta intorno al pulsante non serve alla prova.
vi.mock("@/hooks/useOrganigramma", () => ({ useUpdateHrProfilo: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/useCreateHrProfilo", () => ({ useCreateHrProfilo: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/useDatiRichiesti", () => ({ useDatiRichiesti: () => ({ richiesti: [] as string[] }) }));
vi.mock("@/hooks/useHrDocumenti", () => ({ deleteHrFile: vi.fn() }));
vi.mock("@/hooks/useHrSedi", () => ({ useHrSedi: () => ({ data: [] as never[] }), useHrSiteAuthorization: () => ({ scoped: false, read: true, edit: true }) }));
vi.mock("@/hooks/useHrMansioni", () => ({ useHrMansioni: () => ({ data: [] as never[] }) }));
vi.mock("@/components/hr/scheda/FotoPersona", () => ({ caricaFotoPersona: vi.fn(), FotoPersona: (): null => null }));
vi.mock("@/components/hr/PresenzeDaOrario", () => ({ PresenzeDaOrario: (): null => null }));
vi.mock("@/components/hr/ContrattoPersonaSection", () => ({ ContrattoPersonaSection: (): null => null }));
vi.mock("@/components/manodopera/AccessoAppOperaio", () => ({ AccessoAppInScheda: (): null => null }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (): null => null }));
vi.mock("@/components/hr/CostoPersonaHr", () => ({ CostoPersonaHr: (): null => null }));
vi.mock("@/components/hr/TesserinoQrUfficio", () => ({ TesserinoQrUfficio: (): null => null }));
vi.mock("@/components/hr/HrDocumentiSection", () => ({ HrDocumentiSection: (): null => null }));
vi.mock("@/components/hr/HrAssenzeSection", () => ({ HrAssenzeSection: (): null => null }));
vi.mock("@/components/hr/HrRuoloObiettiviTab", () => ({ HrRuoloObiettiviTab: (): null => null }));
vi.mock("@/components/mezzi/MezziInCaricoProfilo", () => ({ MezziInCaricoProfilo: (): null => null }));
vi.mock("@/components/hr/LinguaAppDipendente", () => ({ LinguaAppDipendente: (): null => null }));

// Manutenzione: idem.
vi.mock("@/components/interventi/NuovoInterventoDialog", () => ({ NuovoInterventoDialog: (): null => null }));
vi.mock("@/components/contacts/QuickContactSendDialog", () => ({ QuickContactSendDialog: (): null => null }));
vi.mock("@/components/tickets/RapportiniIntervento", () => ({ RapportiniIntervento: (): null => null }));
vi.mock("@/components/tickets/CreaFatturaAssistenzaDialog", () => ({ CreaFatturaAssistenzaDialog: (): null => null }));

import { HrProfiloSheet } from "@/components/hr/HrProfiloSheet";
import ImpiantoDetail from "@/pages/azienda/ImpiantoDetail";

const persona = { id: "uno", company_id: "azienda", nome: "Anna", cognome: "Prova", attivo: true, mansione: "Muratore", data_assunzione: "2027-01-11", updated_at: "2026-12-01T10:00:00Z" } as HrProfilo;
const aperto = () => stato.dialogo.mock.calls.at(-1)![0];
const premi = () => fireEvent.click(screen.getByRole("button", { name: "Contratto da firmare" }));

beforeEach(() => {
  stato.dialogo.mockClear();
  stato.vedeImporti = true;
  stato.dati = {
    impianto: { id: "impianto", tipo_impianto: "impianto_elettrico", marca: "Marca", modello: "Uno", matricola: "M-1", attivo: true, customer: { id: "cliente", first_name: "Mario", last_name: "Prova", city: "Lecco" } },
    "contratto-impianto": { comune: null, suo: { id: "contratto", nome_contratto: "Impianto", stato: "attivo", importo_canone: 120, tipo_fatturazione: "annuale", data_inizio: "2027-01-10", data_scadenza: "2028-01-09", rinnovo_automatico: true } },
  };
});
afterEach(cleanup);

it("scheda persona: dalla scheda del contratto apre il modello di lavoro coi suoi dati, e si richiude", async () => {
  render(<MemoryRouter><HrProfiloSheet open onOpenChange={() => {}} profilo={persona} allProfili={[persona]} /></MemoryRouter>);
  expect(screen.queryByRole("button", { name: "Contratto da firmare" })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Contratto e saldi" }), { button: 0 });
  premi();
  const chiudi = await screen.findByRole("button", { name: "chiudi il contratto" });
  expect(aperto()).toMatchObject({ ambito: "lavoro", nomeFile: "Contratto Anna Prova", documento: { committente: { nome: "Anna Prova" } }, iniziali: { mansione: "Muratore", data_assunzione: "2027-01-11" } });
  fireEvent.click(chiudi);
  await waitFor(() => expect(screen.queryByRole("button", { name: "chiudi il contratto" })).not.toBeInTheDocument());
});

it("scheda persona: una persona ancora da creare non ha un contratto da stampare", () => {
  render(<MemoryRouter><HrProfiloSheet open onOpenChange={() => {}} profilo={null} allProfili={[]} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /^Dipendente/ }));
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Contratto e saldi" }), { button: 0 });
  expect(screen.queryByRole("button", { name: "Contratto da firmare" })).not.toBeInTheDocument();
});

const manutenzione = () => render(<MemoryRouter initialEntries={["/m/impianto"]}><Routes><Route path="/m/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);

it("manutenzione: apre il modello coi dati del contratto e dell'impianto", async () => {
  manutenzione();
  premi();
  await screen.findByRole("button", { name: "chiudi il contratto" });
  const { ambito, documento, iniziali } = aperto();
  expect(ambito).toBe("manutenzione");
  expect(documento.committente.nome).toBe("Mario Prova");
  expect(documento.cantiere).toEqual([["Impianto", "impianto elettrico Marca Uno"], ["Matricola", "M-1"], ["Durata", "dal 10/01/2027 al 09/01/2028"], ["Rinnovo", "previsto"]]);
  expect(documento.economico.righe[0].valore).toContain("120");
  expect(iniziali).toMatchObject({ importo_canone: "120", data_scadenza: "2028-01-09" });
});

it("manutenzione: chi non vede gli importi lo stampa col canone da riempire; senza contratto il pulsante non c'è", async () => {
  stato.vedeImporti = false;
  manutenzione();
  premi();
  await screen.findByRole("button", { name: "chiudi il contratto" });
  expect(aperto().documento.economico.righe[0].valore).toBe("__________");
  expect(aperto().iniziali).not.toHaveProperty("importo_canone");
  cleanup();
  stato.dati["contratto-impianto"] = { comune: null, suo: null };
  manutenzione();
  expect(screen.queryByRole("button", { name: "Contratto da firmare" })).not.toBeInTheDocument();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PersonaPage from "@/pages/azienda/personale/PersonaPage";

const TUTTO = { isAdmin: true, isLoading: false, solaLettura: false, canViewPersone: true, canEditPersone: true, canViewOperai: true, canViewOrders: true, canViewMezzi: true, canViewBilling: true, canViewCosts: true };
const m = vi.hoisted(() => ({ p: {} as Record<string, unknown>, scheda: vi.fn(), operaio: vi.fn() }));
const persona = (id: string, nome: string, altro: Record<string, unknown> = {}) => ({ id, company_id: "az", nome, cognome: "Bianchi", attivo: true, tipo_contratto: "indeterminato", mansione: "Impiegata", reparto: "Ufficio", ...altro });
const PERSONE = [
  persona("a", "Anna", { responsabile_id: "b", iban: "IT60X0542811101000000123456", email_privata: "anna@casa.invalid", codice_fiscale: "BNCNNA80A41H501X", ore_settimanali: 40 }),
  persona("b", "Luca"),
];
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.p }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: PERSONE, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useAttesiOggi", () => ({ useAttesiOggi: () => ({ persone: [] as unknown[] }) }));
vi.mock("@/hooks/useDatiRichiesti", () => ({ useDatiRichiesti: () => ({ richiesti: [] as unknown[] }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useCostiOrariPersone", () => ({ useCostiOrariPersone: () => ({ data: m.p.canViewCosts ? new Map([["a", 24.5]]) : undefined }) }));
vi.mock("@/hooks/useHrAssenze", () => ({ useHrAssenze: () => ({ data: [] as unknown[] }), useRichiesteAssenzaPersona: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useHrSedi", () => ({ useHrSedi: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useOperai", () => ({ useSchedaOperaio: (id?: string) => { m.operaio(id); return { data: undefined as unknown, isError: false }; } }));
vi.mock("@/hooks/useHrDocumenti", () => ({ useHrDocumenti: () => ({ data: [{ id: "d", categoria: "visita_medica", titolo: "Visita 2026", data_scadenza: "2020-01-01", alert_giorni_prima: 30 }], isLoading: false, isError: false }), getHrFileUrl: vi.fn() }));
vi.mock("@/components/hr/HrProfiloSheet", () => ({ HrProfiloSheet: (props: Record<string, unknown>): null => { m.scheda(props); return null; } }));
vi.mock("@/components/hr/scheda/RiepiloghiPersona", () => ({ PresenzePersona: () => <p>presenze ufficio</p>, SaldiPersona: () => <p>saldi ferie</p>, TabellaPagamenti: () => <p>cedolini</p> }));
vi.mock("@/components/manodopera/AccessoAppOperaio", () => ({ AccessoAppInScheda: (): null => null, useStatiAppOperai: () => ({ data: {} }) }));
vi.mock("@/components/manodopera/CalendarioPresenze", () => ({ CalendarioPresenze: () => <p>calendario</p> }));
vi.mock("@/components/manodopera/LinkAccessoDialog", () => ({ LinkAccessoDialog: (): null => null }));
vi.mock("@/components/manodopera/PeriodiOperaio", () => ({ PeriodiOperaio: (): null => null }));

const monta = (id = "a") => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[`/azienda/personale/persone/${id}`]}>
    <Routes><Route path="/azienda/personale/persone/:id" element={<PersonaPage />} /></Routes>
  </MemoryRouter></QueryClientProvider>);

beforeEach(() => { m.p = { ...TUTTO }; m.scheda.mockClear(); m.operaio.mockClear(); });
afterEach(cleanup);

describe("la pagina di una persona", () => {
  it("chi gestisce il personale trova tutto, e l'IBAN solo con le ultime cifre", () => {
    monta();
    expect(screen.getByRole("heading", { name: "Anna Bianchi" })).toBeInTheDocument();
    for (const x of ["calendario", "saldi ferie", "cedolini", "Visita 2026", "anna@casa.invalid", /^24,50\s€$/]) expect(screen.getByText(x)).toBeInTheDocument();
    expect(screen.getByText("•••• 3456")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("IT60X0542811101000000123456");
    expect(screen.getByRole("link", { name: /Luca Bianchi/ })).toHaveAttribute("href", "/azienda/personale/persone/b");
  });

  it("«Modifica» e «Apri» portano alla voce giusta della scheda", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
    expect(m.scheda).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, apriSu: { scheda: "anagrafica" } }));
    fireEvent.click(screen.getAllByRole("button", { name: "Apri" })[0]);
    expect(m.scheda).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, apriSu: { scheda: "assenze" } }));
  });

  it("chi guarda soltanto non riceve dati privati, saldi, cedolini né costi", () => {
    m.p = { ...TUTTO, isAdmin: false, canEditPersone: false, canViewOperai: false, canViewBilling: false, canViewCosts: false, canViewMezzi: false };
    monta();
    for (const x of ["saldi ferie", "cedolini", "anna@casa.invalid", "•••• 3456", "BNCNNA80A41H501X", "Costo orario", "Modifica", "Apri"]) expect(screen.queryByText(x)).toBeNull();
    expect(screen.getByText("presenze ufficio")).toBeInTheDocument();
    expect(m.scheda).not.toHaveBeenCalled();
    // Senza «Operai» la funzione del cantiere non si chiama nemmeno: risponderebbe con un errore.
    expect(m.operaio.mock.calls.every(([id]) => id === undefined)).toBe(true);
  });

  it("una persona che non c'è si dice, con la via del ritorno", () => {
    monta("zz");
    expect(screen.getByRole("alert")).toHaveTextContent("Questa persona non c'è o non puoi vederla.");
    expect(screen.getByRole("link", { name: "Torna alle persone" })).toHaveAttribute("href", "/azienda/personale?tab=profili");
  });
});

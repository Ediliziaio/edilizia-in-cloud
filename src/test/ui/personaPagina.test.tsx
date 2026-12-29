import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PersonaPage from "@/pages/azienda/personale/PersonaPage";

const TUTTO = { isAdmin: true, isLoading: false, solaLettura: false, canViewPersone: true, canEditPersone: true, canViewOperai: true, canViewOrders: true, canViewMezzi: true, canViewBilling: true, canViewCosts: true };
const m = vi.hoisted(() => ({ p: {} as Record<string, unknown>, scheda: vi.fn(), operaio: vi.fn(), salva: vi.fn(), apri: vi.fn(), carica: vi.fn(), nuova: vi.fn(), registra: vi.fn(), stampa: vi.fn(), richiesti: [] as string[], richieste: [] as unknown[] }));
const persona = (id: string, nome: string, altro: Record<string, unknown> = {}) => ({ id, company_id: "az", nome, cognome: "Bianchi", attivo: true, tipo_contratto: "indeterminato", mansione: "Impiegata", reparto: "Ufficio", ...altro });
const PERSONE = [
  persona("a", "Anna", { responsabile_id: "b", iban: "IT60X0542811101000000123456", email_privata: "anna@casa.invalid", codice_fiscale: "BNCNNA80A41H501X", ore_settimanali: 40 }),
  persona("b", "Luca"),
];
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.p }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: PERSONE, isLoading: false, isError: false, refetch: vi.fn() }), useUpdateHrProfilo: () => ({ mutateAsync: m.salva, isPending: false }) }));
vi.mock("@/hooks/useRichieste", () => ({ useRichieste: () => ({ data: [] as unknown[] }) }));
vi.mock("@/lib/campo/apriDocumento", () => ({ apriDocumentoDopoAttesa: m.apri }));
vi.mock("@/lib/personale/documentiNuovaPersona", () => ({ caricaDocumentiPersona: m.carica }));
vi.mock("@/components/hr/scheda/DocumentiNuovaPersona", () => ({ DocumentiNuovaPersona: ({ onCambia, proposta }: { onCambia: (d: unknown[]) => void; proposta?: string }) => <button data-proposta={proposta} type="button" onClick={() => onCambia([{ id: "x", file: new File(["a"], "patente.pdf"), categoria: "patente", data_scadenza: "" }])}>scegli</button> }));
vi.mock("@/components/personale/richieste/NuovaRichiestaDialog", () => ({ NuovaRichiestaDialog: (props: Record<string, unknown>) => { m.nuova(props); return <p>finestra assenza</p>; } }));
vi.mock("@/components/personale/RegistraPresenzaDialog", () => ({ RegistraPresenzaDialog: (props: Record<string, unknown>) => { m.registra(props); return <p>finestra presenza</p>; } }));
vi.mock("@/components/hr/scheda/StoriaPersona", () => ({ StoriaPersona: ({ vede }: { vede: { costi: boolean } }) => <p>storia {vede.costi ? "con" : "senza"} costi</p> }));
vi.mock("@/lib/personale/scaricaSchedaPersona", () => ({ scaricaSchedaPersona: m.stampa }));
vi.mock("@/hooks/useAttesiOggi", () => ({ useAttesiOggi: () => ({ persone: [] as unknown[] }) }));
vi.mock("@/hooks/useDatiRichiesti", () => ({ useDatiRichiesti: () => ({ richiesti: m.richiesti }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useCostiOrariPersone", () => ({ useCostiOrariPersone: () => ({ data: m.p.canViewCosts ? new Map([["a", 24.5]]) : undefined }) }));
vi.mock("@/hooks/useHrAssenze", () => ({ useHrAssenze: () => ({ data: [] as unknown[] }), useRichiesteAssenzaPersona: () => ({ data: m.richieste }) }));
vi.mock("@/hooks/useHrSedi", () => ({ useHrSedi: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useOperai", () => ({ chiaviOperai: { tutti: ["manodopera"] }, oggiRoma: () => "2026-12-25", useSchedaOperaio: (id?: string) => { m.operaio(id); return { data: undefined as unknown, isError: false }; } }));
vi.mock("@/hooks/useHrDocumenti", () => ({ useHrDocumenti: () => ({ data: [{ id: "d", categoria: "visita_medica", titolo: "Visita 2026", data_scadenza: "2020-01-01", alert_giorni_prima: 30, file_path: "az/a/visita.pdf", file_name: "visita.pdf" }], isLoading: false, isError: false }), getHrFileUrl: vi.fn(), rileggiDocumentiPersona: vi.fn() }));
vi.mock("@/components/hr/HrProfiloSheet", () => ({ HrProfiloSheet: (props: Record<string, unknown>): null => { m.scheda(props); return null; } }));
vi.mock("@/components/hr/scheda/RiepiloghiPersona", () => ({ PresenzePersona: () => <p>presenze ufficio</p>, SaldiPersona: () => <p>saldi ferie</p>, TabellaPagamenti: () => <p>cedolini</p> }));
vi.mock("@/components/manodopera/AccessoAppOperaio", () => ({ AccessoAppInScheda: (): null => null, useStatiAppOperai: () => ({ data: {} }) }));
vi.mock("@/components/manodopera/CalendarioPresenze", () => ({ CalendarioPresenze: ({ onCorreggi }: { onCorreggi?: (g: unknown) => void }) => <><p>calendario</p>{onCorreggi && <button type="button" onClick={() => onCorreggi({ data: "2026-12-24", prima_entrata: "08:21:00", ultima_uscita: null, uscita_mancante: true })}>correggi</button>}</> }));
vi.mock("@/components/manodopera/LinkAccessoDialog", () => ({ LinkAccessoDialog: (): null => null }));
vi.mock("@/components/manodopera/PeriodiOperaio", () => ({ PeriodiOperaio: (): null => null }));

const monta = (id = "a", state?: unknown) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[{ pathname: `/azienda/personale/persone/${id}`, state }]}>
    <Routes><Route path="/azienda/personale/persone/:id" element={<PersonaPage />} /></Routes>
  </MemoryRouter></QueryClientProvider>);

beforeEach(() => { m.p = { ...TUTTO }; vi.clearAllMocks(); m.richiesti = []; m.richieste = []; m.apri.mockResolvedValue(true); m.salva.mockResolvedValue(undefined); });
afterEach(cleanup);

describe("la pagina di una persona", () => {
  it("elimina dagli attivi solo la scheda confermata e conserva la versione", async () => {
    const altra = persona("altra", "Anna", { updated_at: "2026-12-20T10:00:00Z", created_at: "2026-12-12T10:00:00Z" });
    PERSONE.push(altra);
    try {
      monta("altra");
      const apri = () => fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
      apri();
      expect(screen.getByText(/non ha un dipendente collegato/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
      expect(m.salva).not.toHaveBeenCalled();
      apri();
      fireEvent.click(screen.getByRole("button", { name: "Elimina dagli attivi" }));
      await waitFor(() => expect(m.salva).toHaveBeenCalledWith({ id: "altra", attivo: false, updated_at: "2026-12-20T10:00:00Z" }));
      expect(m.salva).toHaveBeenCalledTimes(1);
    } finally { PERSONE.pop(); }
  });

  it.each([{ isAdmin: false }, { solaLettura: true }])("nasconde Elimina senza amministrazione in scrittura %o", (limiti) => {
    m.p = { ...TUTTO, ...limiti };
    monta();
    expect(screen.queryByRole("button", { name: "Elimina" })).toBeNull();
  });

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
    for (const x of ["saldi ferie", "cedolini", "anna@casa.invalid", "•••• 3456", "BNCNNA80A41H501X", "Costo orario", "Modifica", "Apri", "Carica", "Nuova assenza", "correggi", "Da sistemare:", "Scheda PDF", "storia con costi", "storia senza costi"]) expect(screen.queryByText(x)).toBeNull();
    expect(screen.getByText("presenze ufficio")).toBeInTheDocument();
    expect(m.scheda).not.toHaveBeenCalled();
    // Il documento si legge ma il file non si apre.
    expect(screen.getByText("Visita 2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Visita 2026" })).toBeNull();
    // Senza «Operai» la funzione del cantiere non si chiama nemmeno: risponderebbe con un errore.
    expect(m.operaio.mock.calls.every(([id]) => id === undefined)).toBe(true);
  });

  it("i dati che mancano si scrivono tutti insieme, e si salvano solo quelli scritti", async () => {
    m.richiesti = ["data_nascita", "emergenza", "iban", "mansione"];
    monta();
    fireEvent.click(screen.getAllByRole("button", { name: /Compila tutti/ })[0]);
    // L'IBAN c'è già: non si richiede.
    expect(screen.queryByLabelText("IBAN per lo stipendio")).toBeNull();
    fireEvent.change(screen.getByLabelText("Data di nascita"), { target: { value: "1980-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(m.salva).toHaveBeenCalledWith({ data_nascita: "1980-01-01", id: "a", updated_at: undefined });
  });

  it("ciò che scade o aspetta una decisione sta in alto", () => {
    m.richieste = [{ id: "r1", tipo: "ferie", stato: "in_attesa", data_inizio: "2027-02-01", data_fine: "2027-02-01" }];
    monta();
    expect(screen.getByRole("link", { name: "Ferie da approvare" })).toHaveAttribute("href", "/azienda/personale?tab=richieste&hr_richiesta=r1");
    fireEvent.click(screen.getByRole("button", { name: /Visita 2026: da rinnovare dal/ }));
    expect(m.scheda).toHaveBeenLastCalledWith(expect.objectContaining({ apriSu: { scheda: "documenti" } }));
  });

  it("documenti, assenze e giornate si sistemano senza lasciare la pagina", async () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Visita 2026" }));
    await waitFor(() => expect(m.apri).toHaveBeenCalled());
    // Un file che non parte resta nella finestra: non si perde e non si carica doppio.
    m.carica.mockResolvedValueOnce(["patente.pdf"]).mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole("button", { name: "Carica" }));
    fireEvent.click(screen.getByRole("button", { name: "scegli" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(m.carica).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Nuova assenza" }));
    await screen.findByText("finestra assenza");
    expect(m.nuova).toHaveBeenLastCalledWith(expect.objectContaining({ personaIniziale: "a" }));
    fireEvent.click(screen.getByRole("button", { name: "correggi" }));
    await screen.findByText("finestra presenza");
    expect(m.registra).toHaveBeenLastCalledWith(expect.objectContaining({ personaIniziale: "a", dataIniziale: "2026-12-24", orari: { entrata: "08:21:00", uscita: null } }));
  });

  it("si passa alla persona dopo e si torna indietro", () => {
    monta();
    expect(screen.getByRole("button", { name: "Persona precedente" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Persona successiva" }));
    expect(screen.getByRole("heading", { name: "Luca Bianchi" })).toBeInTheDocument();
  });

  it("dall'elenco filtrato le frecce restano dentro il filtro", () => {
    monta("b", { daElenco: true, fila: ["b"] });
    expect(screen.queryByRole("button", { name: "Persona successiva" })).toBeNull();
    cleanup();
    monta("b", { daElenco: true, fila: ["b", "a"] });
    fireEvent.click(screen.getByRole("button", { name: "Persona successiva" }));
    expect(screen.getByRole("heading", { name: "Anna Bianchi" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Persona successiva" })).toBeDisabled();
  });

  it("un documento obbligatorio mai caricato si dice in alto e si carica da lì", () => {
    m.richiesti = ["doc:documento_identita", "doc:contratto", "doc:durc"];
    monta();
    // Il DURC si chiede solo a chi ha partita IVA.
    expect(screen.queryByRole("button", { name: "Carica: DURC" })).toBeNull();
    expect(screen.getByRole("button", { name: "Carica: Contratto" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Carica: Documento d'identità" }));
    expect(screen.getByRole("button", { name: "scegli" })).toHaveAttribute("data-proposta", "documento_identita");
  });

  it("la scheda si stampa con l'elenco di ciò che manca; i costi nella storia solo a chi li vede", async () => {
    m.richiesti = ["doc:contratto"];
    m.p = { ...TUTTO, canViewCosts: false };
    monta();
    expect(screen.getByText("storia senza costi")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scheda PDF" }));
    await waitFor(() => expect(m.stampa).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), expect.any(Array), undefined, ["Contratto"]));
  });

  it("una persona che non c'è si dice, con la via del ritorno", () => {
    monta("zz");
    expect(screen.getByRole("alert")).toHaveTextContent("Questa persona non c'è o non puoi vederla.");
    expect(screen.getByRole("link", { name: "Torna alle persone" })).toHaveAttribute("href", "/azienda/personale?tab=profili");
  });
});

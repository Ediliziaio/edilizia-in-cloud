/**
 * La scheda «Rapportini e verbali» dentro Campi personalizzati, e i due rimandi fra le pagine.
 * Sola lettura: il registro mostra e manda all'editor del modulo, non salva.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CampoRegistro } from "@/lib/custom-fields/registroCampi";

const stato = vi.hoisted(() => ({
  registro: [] as unknown[],
  errore: false,
  vedeImpostazioniCommesse: true as boolean | undefined,
  scritture: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, user: { id: "u1" }, role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    canEditSettingsCustomization: true,
    canViewSettingsCustomization: true,
    canViewSettingsOrders: stato.vedeImpostazioniCommesse,
  }),
}));
vi.mock("@/hooks/useRegistroCampi", () => ({
  useRegistroCampi: () => ({
    data: stato.errore ? undefined : stato.registro,
    isPending: false,
    isError: stato.errore,
    error: stato.errore ? new Error("Rete indisponibile") : null,
    refetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const b = {
    select: () => b, eq: () => b, order: () => b, range: () => b, abortSignal: () => b, is: () => b, not: () => b,
    insert: () => { stato.scritture(); return b; }, update: () => { stato.scritture(); return b; }, delete: () => { stato.scritture(); return b; },
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
  };
  return b;
} } }));

const riga = (p: Partial<CampoRegistro> = {}): CampoRegistro => ({
  provenienza: "modulo_cantiere", company_id: "c1", oggetto: "modulo_rapportino",
  definizione_id: "m1", modulo_id: "m1", modulo_nome: "Rapportino edile",
  chiave: "metri_posati", nome: "Metri posati", tipo: "number", obbligatorio: true,
  opzioni: [], unita: "m²", aiuto: null, chi_compila: "capo", livello: "fase", stampa: "cliente",
  archiviato: false, documenti_con_valore: 12, aggiornato_il: "2026-12-01T10:00:00Z",
  gestito_in: "/azienda/impostazioni/rapportini-cantiere#campi-propri", ...p,
});
const campoPersonalizzato = (p: Partial<CampoRegistro> = {}): CampoRegistro =>
  riga({ provenienza: "custom_field", oggetto: "contact", modulo_id: null, modulo_nome: null,
    nome: "Lotto", chiave: "f1", definizione_id: "f1", unita: null, chi_compila: null, livello: null,
    stampa: null, documenti_con_valore: 3, gestito_in: "/azienda/impostazioni/campi-personalizzati", ...p });

function monta(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  stato.registro = []; stato.errore = false; stato.vedeImpostazioniCommesse = true;
});
afterEach(cleanup);

describe("scheda «Rapportini e verbali»", () => {
  it("elenca i campi dei moduli con dove si compilano, la stampa e i documenti che li usano", async () => {
    stato.registro = [riga()];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByText("Metri posati")).toBeInTheDocument();
    expect(screen.getByText(/Numero · m² · obbligatorio/)).toBeInTheDocument();
    expect(screen.getByText("Rapportino di cantiere")).toBeInTheDocument();
    expect(screen.getByText("Rapportino edile")).toBeInTheDocument();
    expect(screen.getByText("su ogni fase, solo il capocantiere")).toBeInTheDocument();
    expect(screen.getByText("Anche nel documento al cliente")).toBeInTheDocument();
    expect(screen.getByText("12 documenti")).toBeInTheDocument();
  });

  it("non mostra i campi dell'altro impianto: quelli stanno nella scheda dell'azienda", async () => {
    stato.registro = [riga(), campoPersonalizzato()];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByText("Metri posati")).toBeInTheDocument();
    expect(screen.queryByText("Lotto")).not.toBeInTheDocument();
  });

  it("ogni campo porta al suo editor: si modifica dove vive, non qui", async () => {
    stato.registro = [riga(), riga({ oggetto: "modulo_verbale", chiave: "esito", nome: "Esito collaudo", modulo_id: "m2", modulo_nome: "Fine lavori", gestito_in: "/azienda/impostazioni/rapportini-cantiere#verbali" })];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByRole("link", { name: /Modifica «Metri posati»/ })).toHaveAttribute("href", "/azienda/impostazioni/rapportini-cantiere#campi-propri");
    expect(screen.getByRole("link", { name: /Modifica «Esito collaudo»/ })).toHaveAttribute("href", "/azienda/impostazioni/rapportini-cantiere#verbali");
    // Nessun campo scrivibile e nessuna scrittura: la scheda è un elenco.
    expect(screen.queryByRole("textbox", { name: "Nome del campo" })).not.toBeInTheDocument();
    expect(stato.scritture).not.toHaveBeenCalled();
  });

  it("avvisa quando un nome è usato anche nell'altro impianto", async () => {
    stato.registro = [riga({ nome: "Lotto", chiave: "lotto" }), campoPersonalizzato({ nome: "lotto" })];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByText(/Lo stesso nome è usato anche nell’altro impianto/)).toBeInTheDocument();
  });

  it("senza il permesso sulle impostazioni delle commesse non carica niente e lo dice", async () => {
    stato.vedeImpostazioniCommesse = false;
    stato.registro = [riga()];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByRole("status")).toHaveTextContent(/impostazioni delle commesse/);
    expect(screen.queryByText("Metri posati")).not.toBeInTheDocument();
  });

  it("in errore offre Riprova, non un elenco vuoto che sembra «nessun campo»", async () => {
    stato.errore = true;
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByText("Registro dei campi non disponibile")).toBeInTheDocument();
    expect(screen.queryByText(/Nessun campo nei moduli di cantiere/)).not.toBeInTheDocument();
  });

  it("dice perché le voci libere del rapportino non sono nel registro", async () => {
    stato.registro = [riga()];
    const { RegistroCampiModuli } = await import("@/components/settings/RegistroCampiModuli");
    monta(<RegistroCampiModuli />);
    expect(screen.getByText(/voci libere del rapportino sono righe scritte su un documento/)).toBeInTheDocument();
  });
});

describe("Campi personalizzati: la scheda e l'avviso sui doppioni", () => {
  it("la scheda c'è, col numero dei campi dei moduli", async () => {
    stato.registro = [riga(), riga({ chiave: "altro", nome: "Altro" }), riga({ chiave: "vecchio", nome: "Vecchio", archiviato: true })];
    const { CustomFieldsConfig } = await import("@/components/settings/CustomFieldsConfig");
    monta(<CustomFieldsConfig />);
    const scheda = await screen.findByRole("tab", { name: /Rapportini e verbali/ });
    expect(scheda).toHaveTextContent("2"); // l'archiviato non si conta
    fireEvent.mouseDown(scheda);
    fireEvent.click(scheda);
    expect(await screen.findByText("Metri posati")).toBeInTheDocument();
  });

  it("creando un campo con un nome già usato nei moduli avvisa, ma lascia salvare", async () => {
    stato.registro = [riga({ nome: "Metri posati" })];
    const { CustomFieldsConfig } = await import("@/components/settings/CustomFieldsConfig");
    monta(<CustomFieldsConfig />);
    const aggiungi = screen.getByRole("button", { name: "Aggiungi campo" });
    await waitFor(() => expect(aggiungi).toBeEnabled());
    fireEvent.click(aggiungi);
    fireEvent.change(screen.getByPlaceholderText("es. Tipo di caldaia"), { target: { value: "  metri   POSATI " } });
    expect(await screen.findByText(/Esiste già un campo «Metri posati» su «Rapportino di cantiere»/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aggiungi" })).toBeEnabled();
  });

  it("un nome nuovo non fa comparire l'avviso", async () => {
    stato.registro = [riga({ nome: "Metri posati" })];
    const { CustomFieldsConfig } = await import("@/components/settings/CustomFieldsConfig");
    monta(<CustomFieldsConfig />);
    const aggiungi = screen.getByRole("button", { name: "Aggiungi campo" });
    await waitFor(() => expect(aggiungi).toBeEnabled());
    fireEvent.click(aggiungi);
    fireEvent.change(screen.getByPlaceholderText("es. Tipo di caldaia"), { target: { value: "Tipo di caldaia" } });
    expect(screen.queryByText(/Esiste già un campo/)).not.toBeInTheDocument();
  });
});

describe("Dall'editor del modulo si torna al registro", () => {
  it("dice quanti altri campi ha l'azienda e porta alla pagina", async () => {
    stato.registro = [riga(), campoPersonalizzato(), campoPersonalizzato({ chiave: "f2", definizione_id: "f2", nome: "Zona" })];
    const { RimandoRegistroCampi } = await import("@/components/settings/RimandoRegistroCampi");
    monta(<RimandoRegistroCampi etichette={["Metri posati"]} />);
    expect(screen.getByText(/anche 2 altri campi personalizzati/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Vedi tutti i campi/ })).toHaveAttribute("href", "/azienda/impostazioni/campi-personalizzati");
  });

  it("avvisa se un campo del modulo si chiama come un campo personalizzato", async () => {
    stato.registro = [campoPersonalizzato({ nome: "Lotto" })];
    const { RimandoRegistroCampi } = await import("@/components/settings/RimandoRegistroCampi");
    monta(<RimandoRegistroCampi etichette={["  lotto ", "Metri posati"]} />);
    expect(screen.getByText(/Esiste già un campo «Lotto» su «Contatto»/)).toBeInTheDocument();
  });

  it("senza altri campi e senza doppioni non occupa spazio", async () => {
    stato.registro = [riga()];
    const { RimandoRegistroCampi } = await import("@/components/settings/RimandoRegistroCampi");
    monta(<RimandoRegistroCampi etichette={["Metri posati"]} />);
    expect(screen.queryByText(/altri campi personalizzati/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Esiste già un campo/)).not.toBeInTheDocument();
  });
});

/** Il menu delle impostazioni: gruppi che si aprono sul posto, una ricerca sola col percorso, e la riga di ciò che manca. */
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MenuImpostazioni } from "@/components/impostazioni/MenuImpostazioni";
import SettingsMobileHub from "@/pages/azienda/settings/SettingsMobileHub";
import { puntiAvvio, type DatiAvvio } from "@/lib/impostazioni/cosaManca";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";

const state = vi.hoisted(() => ({
  barra: { state: "expanded", isMobile: false, setOpen: vi.fn() },
  admin: true,
  letture: {} as Record<string, unknown>,
  chieste: [] as string[],
}));
vi.mock("@/components/ui/sidebar", () => ({ useSidebar: () => state.barra }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { email: "mario@esempio.it" }, profile: null as unknown, signOut: vi.fn() }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => (state.admin ? AMMINISTRATORE : NESSUNO) }));
const AMMINISTRATORE = { isAdmin: true, isLoading: false };
const NESSUNO = { isAdmin: false, isLoading: false };
const PIANO = { stato: { tuttoVisibile: true } };
vi.mock("@/hooks/useStatoPiano", () => ({ useStatoPiano: () => PIANO }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (tabella: string) => {
    state.chieste.push(tabella);
    const risposta = state.letture[tabella];
    const catena: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(risposta).then(ok) };
    for (const m of ["select", "eq", "maybeSingle"]) catena[m] = () => catena;
    return catena;
  } },
}));

const PIENA = { vat_number: "123", legal_address: "Via Roma 1", logo_url: "logo.png", billing_mode: "native", billing_mode_set_at: "2026-01-01" };
const A_POSTO = (): Record<string, unknown> => ({
  companies: { data: PIENA, error: null },
  anagrafica_azienda: { data: { iban_principale: "IT60", conti_fatturazione: null }, error: null },
  external_teams: { count: 2, error: null },
  condizioni_modelli: { count: 1, error: null },
});
beforeEach(() => { state.barra = { state: "expanded", isMobile: false, setOpen: vi.fn() }; state.admin = true; state.letture = A_POSTO(); state.chieste = []; });
afterEach(cleanup);

const Dove = () => <output>{useLocation().pathname}</output>;
const monta = (cosa: ReactElement, via = "/azienda/impostazioni") =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[via]}>{cosa}<Dove /></MemoryRouter></QueryClientProvider>);
const gruppo = (nome: string) => screen.getByRole("button", { name: new RegExp(`^${nome}`) });
const cerca = (testo: string) => fireEvent.change(screen.getByRole("textbox", { name: "Cerca un'impostazione" }), { target: { value: testo } });

describe("il menu", () => {
  it("il gruppo della pagina aperta è già aperto, anche per una scheda interna; gli altri sono chiusi", () => {
    monta(<MenuImpostazioni />, "/azienda/impostazioni/scontistica");
    expect(gruppo("Preventivi e vendite")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Modelli preventivi e contratti" })).toHaveAttribute("aria-current", "page");
    for (const g of ["Azienda e persone", "Cantieri", "Soldi", "Avanzate"]) expect(gruppo(g)).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Banca" })).toBeNull();
  });

  it("un tocco apre il gruppo con tutte le sue voci, un altro lo chiude", () => {
    monta(<MenuImpostazioni />);
    fireEvent.click(gruppo("Soldi"));
    for (const v of ["Fatturazione", "Banca", "Modelli di pagamento", "Categorie costi", "Fornitori", "Automazioni finanza"]) expect(screen.getByRole("link", { name: v })).toBeInTheDocument();
    fireEvent.click(gruppo("Soldi"));
    expect(screen.queryByRole("link", { name: "Banca" })).toBeNull();
  });

  it("cambiando pagina si apre il gruppo di quella nuova", () => {
    monta(<MenuImpostazioni />, "/azienda/impostazioni/banca");
    cerca("sedi");
    fireEvent.click(screen.getAllByRole("link", { name: /^Sedi/ })[0]);
    expect(gruppo("Azienda e persone")).toHaveAttribute("aria-expanded", "true");
    expect(gruppo("Soldi")).toHaveAttribute("aria-expanded", "false");
  });

  it("«iban» trova la banca e dice dove sta; Invio apre il primo risultato", () => {
    monta(<MenuImpostazioni />);
    cerca("iban");
    const lista = screen.getByRole("list", { name: "Risultati della ricerca" });
    expect(within(lista).getByRole("link", { name: /^Banca\s*Soldi › Banca$/ })).toHaveAttribute("href", "/azienda/impostazioni/banca");
    expect(within(lista).getByRole("link", { name: /Conto corrente e IBAN\s*Soldi › Fatturazione/ })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(document.querySelector("output")?.textContent).toMatch(/^\/azienda\/impostazioni\/.+/);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("⌘K porta alla casella; nel pannello del tablet la casella non c'è, la ricerca è in testata", () => {
    monta(<MenuImpostazioni />);
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    expect(screen.getByRole("textbox")).toHaveFocus();
    cleanup();
    state.barra = { ...state.barra, isMobile: true };
    monta(<MenuImpostazioni />);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("a scomparsa le voci sono le stesse, la casella sta in testata e un gruppo si apre sul posto", () => {
    state.barra = { ...state.barra, state: "collapsed" };
    monta(<MenuImpostazioni />);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(gruppo("Cantieri"));
    expect(gruppo("Cantieri")).toHaveAttribute("aria-expanded", "true");
    expect(state.barra.setOpen).not.toHaveBeenCalled();
  });
});

describe("cosa manca", () => {
  it("dice quante cose mancano, dai dati veri, e dove si completano", async () => {
    state.letture = { ...A_POSTO(), anagrafica_azienda: { data: { iban_principale: null, conti_fatturazione: [] }, error: null }, external_teams: { count: 0, error: null } };
    monta(<SettingsMobileHub />);
    expect(await screen.findByText("Mancano 2 cose per partire")).toBeInTheDocument();
    expect(screen.getByText("4 di 6 a posto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Apri: Squadre" })).toHaveAttribute("href", "/azienda/impostazioni/calendari-lavori");
  });

  it("tutto a posto: la riga non c'è", async () => {
    monta(<SettingsMobileHub />);
    expect(await screen.findByRole("heading", { name: "Cantieri" })).toBeInTheDocument();
    expect(screen.queryByText(/per partire/)).toBeNull();
  });

  it("un dato non letto non conta né come mancante né come fatto", async () => {
    state.letture = { ...A_POSTO(), external_teams: { count: null, error: { message: "no" } }, condizioni_modelli: { count: 0, error: null } };
    monta(<SettingsMobileHub />);
    expect(await screen.findByText("Manca una cosa per partire")).toBeInTheDocument();
    expect(screen.getByText("4 di 5 a posto")).toBeInTheDocument();
    expect(screen.queryByText("Squadre")).toBeNull();
  });

  it("chi non è amministratore non la vede e non si legge niente", async () => {
    state.admin = false;
    state.letture = {};
    monta(<SettingsMobileHub />);
    expect(await screen.findByRole("link", { name: "Il mio profilo" })).toBeInTheDocument();
    expect(state.chieste).toEqual([]);
  });

  it("chi fattura con un altro programma non si sente chiedere l'IBAN, e le frasi sono tradotte", () => {
    const dati: DatiAvvio = { azienda: { ...PIENA, billing_mode: "external" }, iban: false, squadre: 1, condizioni: 1 };
    expect(puntiAvvio(dati).some((p) => p.titolo === "Dove incassi")).toBe(false);
    for (const p of puntiAvvio({ ...dati, azienda: PIENA })) for (const f of [p.titolo, p.perche]) expect(en[f], f).toBeTruthy();
  });
});

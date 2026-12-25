import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CaricoTeam } from "@/components/accountant/area/CaricoTeam";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio" } }),
  useAccountantCompanies: () => ({ data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() }),
}));

const chiamate = (nome: string) => finto.rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1]);
const colleghi = (ruolo: string) => [
  { user_id: "io", nome: "Anna", ruolo, sono_io: true, sostituisce: [] as string[], sostituito_da: null as string | null, assente_al: null as string | null },
  { user_id: "marco", nome: "Marco", ruolo: "collaborator", sono_io: false, sostituisce: [], sostituito_da: "luca", assente_al: "2026-12-30" },
  { user_id: "luca", nome: "Luca", ruolo: "collaborator", sono_io: false, sostituisce: ["marco"], sostituito_da: null, assente_al: null },
];
const apri = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CaricoTeam /></QueryClientProvider>);

beforeEach(() => {
  finto.risposte = {
    studio_colleghi: colleghi("owner"),
    studio_carico_colleghi: [{ user_id: "marco", clienti: 3, attivita_aperte: 2, attivita_in_ritardo: 1, controlli_aperti: 4 }],
    studio_colleghi_disattivati: [],
    studio_sostituzioni: [{ id: "s1", assente: "marco", sostituto: "luca", dal: "2026-12-01", al: "2099-12-30", motivo: "Ferie", creata_da: "Anna", creata_il: "2026-11-30T10:00:00Z" }],
  };
  finto.rpc.mockImplementation(async (nome: string) => { const r = finto.risposte[nome]; return r instanceof Error ? { data: null, error: r } : { data: r ?? { clienti: 3, attivita: 2, controlli: 4 }, error: null }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const riga = async (nome: string) => within((await screen.findByText(nome, { selector: "p > *, p" })).closest("li")!);

it("mostra carico e sostituzione, e passa il lavoro solo dopo aver scelto a chi", async () => {
  apri();
  const marco = await riga("Marco");
  expect(marco.getByText(/assente fino al 30\/12\/2026, lo sostituisce Luca/)).toBeTruthy();
  expect(await marco.findByText("· 1 in ritardo")).toBeTruthy();
  expect((await riga("Luca")).getByText(/sostituisce Marco/)).toBeTruthy();
  fireEvent.click(marco.getByRole("button", { name: "Passa il lavoro" }));
  const passa = () => marco.getAllByRole("button", { name: "Passa il lavoro" }).at(-1) as HTMLButtonElement;
  expect(passa().disabled).toBe(true);
  fireEvent.change(marco.getByLabelText("A chi passa il lavoro di Marco"), { target: { value: "luca" } });
  fireEvent.click(marco.getByRole("checkbox", { name: /Attività aperte \(2\)/ }));
  fireEvent.click(passa());
  await waitFor(() => expect(chiamate("studio_passa_lavoro")).toEqual([{ p_studio: "studio", p_da: "marco", p_a: "luca", p_clienti: true, p_attivita: false, p_controlli: true }]));
});

it("la disattivazione passa il lavoro a chi si sceglie, anche a nessuno", async () => {
  apri();
  const marco = await riga("Marco");
  fireEvent.click(marco.getByRole("button", { name: "Disattiva" }));
  fireEvent.change(marco.getByLabelText("A chi passa il lavoro di Marco"), { target: { value: "nessuno" } });
  fireEvent.click(marco.getByRole("button", { name: "Disattiva Marco" }));
  await waitFor(() => expect(chiamate("studio_disattiva_collega")).toEqual([{ p_studio: "studio", p_utente: "marco", p_a: null }]));
  expect(chiamate("studio_crea_sostituzione")).toEqual([]);
});

it("una sostituzione si crea con chi, dal, al e motivo; un collaboratore legge senza comandi", async () => {
  apri();
  const anna = within((await screen.findByText("(tu)")).closest("li")!);
  expect(anna.queryByRole("button", { name: "Sostituzione" })).toBeNull();
  const marco = await riga("Marco");
  fireEvent.click(marco.getByRole("button", { name: "Sostituzione" }));
  fireEvent.change(marco.getByLabelText("Chi sostituisce Marco"), { target: { value: "io" } });
  fireEvent.change(marco.getByLabelText("Sostituzione di Marco al"), { target: { value: "2099-01-10" } });
  fireEvent.change(marco.getByLabelText("Motivo della sostituzione di Marco"), { target: { value: "Malattia" } });
  fireEvent.click(marco.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamate("studio_crea_sostituzione")).toEqual([expect.objectContaining({ p_assente: "marco", p_sostituto: "io", p_al: "2099-01-10", p_motivo: "Malattia" })]));
  cleanup();

  finto.risposte.studio_colleghi = colleghi("collaborator");
  apri();
  await riga("Marco");
  expect(screen.queryByRole("button", { name: /Passa il lavoro|Disattiva|Sostituzione|Annulla/ })).toBeNull();
});

it("senza le funzioni nuove lo dice e non mostra comandi né zeri", async () => {
  finto.risposte.studio_sostituzioni = Object.assign(new Error("x"), { code: "PGRST202" });
  finto.risposte.studio_carico_colleghi = Object.assign(new Error("x"), { code: "PGRST202" });
  apri();
  expect(await screen.findByText(/non sono ancora attivi su questo server/, undefined, { timeout: 4000 })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Passa il lavoro" })).toBeNull();
  expect(screen.queryByText("Clienti")).toBeNull();
});

it("chi è stato disattivato si riattiva da qui; un amministratore non riattiva un amministratore", async () => {
  finto.risposte.studio_colleghi = colleghi("admin");
  finto.risposte.studio_colleghi_disattivati = [{ user_id: "ugo", nome: "Ugo", ruolo: "collaborator" }, { user_id: "ivo", nome: "Ivo", ruolo: "admin" }];
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Riattiva Ugo" }));
  await waitFor(() => expect(chiamate("studio_riattiva_collega")).toEqual([{ p_studio: "studio", p_utente: "ugo" }]));
  expect(screen.queryByRole("button", { name: "Riattiva Ivo" })).toBeNull();
  expect(screen.getByText(/lo riattiva il titolare/)).toBeTruthy();
});

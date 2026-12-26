import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  permessi: {} as Record<string, boolean>, mobile: false,
  richiami: { data: [] as unknown[], isError: false }, chiamate: { data: [] as unknown[] | undefined, isError: false },
  attivita: { data: [] as unknown[], isPending: false, isError: false }, segna: vi.fn(), annulla: vi.fn(),
  pratiche: { data: [] as unknown[], isError: false }, linee: [{ line_id: "l" }] as unknown[],
}));
const vuoto = vi.hoisted(() => (nome: string) => () => nome);
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "a" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/hooks/useOperatorePresenza", () => ({ useOperatorePresenza: () => ({ disponibile: true }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: [] as unknown[] }) }));
vi.mock("@/hooks/useUnifiedAgents", () => ({ useUnifiedAgents: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useCentralinoCalls", () => ({
  useCentralinoCalls: () => ({ ...stato.chiamate, refetch: vi.fn() }), useCallStats: () => ({}),
}));
vi.mock("@/lib/centralinoLines", () => ({ useVoiceLines: () => ({ data: stato.linee }) }));
vi.mock("@/lib/fishCallbacks", async (orig) => ({ ...(await orig<object>()), useFishCallbacks: () => ({ ...stato.richiami, refetch: vi.fn() }) }));
vi.mock("@/lib/chiamatePerseAttivita", () => ({ useAttivitaPerse: () => stato.attivita, segnaSentita: stato.segna, annullaSentita: stato.annulla }));
vi.mock("@/lib/fishAssistanceActivities", () => ({ useFishAssistanceActivities: () => stato.pratiche }));
vi.mock("@/components/telephony/SoftphoneProvider", () => ({ useSoftphoneOptional: () => ({ status: "idle", startCall: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/telephony/CentralinoInterni", () => ({ CentralinoInterni: vuoto("pagina interni") }));
vi.mock("@/components/telephony/CentralinoLines", () => ({ CentralinoLines: vuoto("pagina linee"), BrowserLine: (): null => null }));
vi.mock("@/components/telephony/CentralinoRules", () => ({ CentralinoRules: vuoto("pagina regole") }));
vi.mock("@/components/telephony/CentralinoMonitor", () => ({ CentralinoLive: vuoto("diretta"), CentralinoStats: vuoto("statistiche") }));
vi.mock("@/components/silvio/SilvioAssistanceActivities", () => ({ SilvioAssistanceActivities: vuoto("assistenza") }));
import Centralino from "@/pages/azienda/Centralino";

const richiamo = { id: "r", fish_call_id: "f", contact_id: null as string | null, title: "Richiamare Laura Conti (assistente AI)", notes: "Motivo: preventivo\nNumero: +39 0200000001", status: "da_fare", due_date: "2020-01-01", assigned_to: "io", updated_at: "x" };
const persa = { id: "p", kind: "human", direction: "inbound", number: "+393331234567", status: "missed", name: "Marco Ferri", date: new Date(Date.now() - 3_600_000).toISOString() };
let indirizzo = "";
const segna = (search: string) => { indirizzo = search; };
function Dove(): null { const { search } = useLocation(); useEffect(() => segna(search), [search]); return null; }
const apri = (query = "") => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/centralino" + query]}><Centralino /><Dove /></MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  stato.permessi = { isAdmin: true, canViewTickets: true }; stato.mobile = false;
  stato.richiami = { data: [richiamo], isError: false }; stato.chiamate = { data: [persa], isError: false };
  stato.pratiche = { data: [], isError: false }; stato.attivita = { data: [], isPending: false, isError: false }; stato.segna.mockReset().mockResolvedValue({ company: "a", riaprire: [], creata: "nuova" }); stato.annulla.mockReset().mockResolvedValue(undefined); stato.linee = [{ line_id: "l" }];
});
afterEach(cleanup);

it("riunisce richiami, chiamate perse e assistenza, e i contatori filtrano", () => {
  apri();
  expect(screen.getByRole("heading", { name: "Richiamare Laura Conti" })).toBeTruthy();
  expect(screen.getByText("Marco Ferri")).toBeTruthy();
  expect(screen.getAllByText("1 scaduto").length).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Chiamate perse/ }));
  expect(indirizzo).toContain("vista=perse");
  expect(screen.queryByRole("heading", { name: "Richiamare Laura Conti" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Chiamate perse/ }));
  expect(indirizzo).not.toContain("vista");
});
it("il vecchio indirizzo dei richiami apre «Da gestire» già filtrato", () => {
  apri("?tab=richiami");
  expect(screen.getByRole("tab", { name: "Da gestire" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("heading", { name: "Richiamare Laura Conti" })).toBeTruthy();
  expect(screen.queryByText("Marco Ferri")).toBeNull();
});
it("senza nulla da fare lo dice una volta sola, ma non se una lettura è fallita", () => {
  stato.richiami.data = []; stato.chiamate.data = [];
  apri();
  expect(screen.getByText("Tutto in ordine")).toBeTruthy();
  cleanup();
  stato.chiamate = { data: undefined, isError: true };
  apri();
  expect(screen.queryByText("Tutto in ordine")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
});
it("chi vede solo le attività trova i richiami e nessuna altra scheda", () => {
  stato.permessi = { canViewOrders: true };
  apri("?tab=richiami");
  expect(screen.getAllByRole("tab")).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "Richiamare Laura Conti" })).toBeTruthy();
  expect(screen.queryByText("Marco Ferri")).toBeNull();
});
it("le impostazioni stanno in una scheda sola e gli indirizzi di prima valgono ancora", async () => {
  apri("?tab=regole");
  expect(screen.getByRole("tab", { name: "Impostazioni" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText("pagina regole")).toBeTruthy();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Impostazioni del centralino" })).getByRole("link", { name: "Interni" }));
  await waitFor(() => expect(screen.getByText("pagina interni")).toBeTruthy());
  expect(indirizzo).toBe("?tab=interni");
});
it("senza numeri collegati spiega cosa fare", () => {
  stato.linee = [];
  apri();
  expect(screen.getByRole("link", { name: "Collega un numero" }).getAttribute("href")).toContain("tab=linee");
});
it("una persa si segna come già sentita una volta sola, chiudendo l'attività creata dalla regola", async () => {
  stato.attivita.data = [{ id: "att", numero: "+393331234567", chiusa: false, daRegola: true, modificabile: true, quando: 0, assegnata: "io", stato: "da_fare", creata: persa.date }];
  apri();
  expect(screen.getByText(/Attività assegnata a te/)).toBeTruthy();
  const bottone = screen.getByRole("button", { name: "Già sentito Marco Ferri" });
  fireEvent.click(bottone); fireEvent.click(bottone);
  await waitFor(() => expect(stato.segna).toHaveBeenCalled());
  expect(stato.segna.mock.calls).toEqual([["a", "+393331234567", [{ id: "att", stato: "da_fare" }]]]);
});
it("sparisce chi ha un richiamo chiuso dopo la chiamata, e in sola lettura non si segna niente", () => {
  stato.attivita.data = [{ id: "att", numero: "+393331234567", chiusa: true, daRegola: false, quando: Date.now(), assegnata: null }];
  apri();
  expect(screen.queryByText("Marco Ferri")).toBeNull();
  cleanup();
  stato.attivita.data = []; stato.permessi = { isAdmin: true, solaLettura: true };
  apri();
  expect(screen.getByText("Marco Ferri")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Già sentito/ })).toBeNull();
});
it("finché i richiami si leggono non conta le perse, e se falliscono lo dice", () => {
  stato.attivita = { data: undefined as never, isPending: true, isError: false };
  apri();
  expect(screen.queryByText("Marco Ferri")).toBeNull();
  cleanup();
  stato.attivita = { data: undefined as never, isPending: false, isError: true };
  apri();
  expect(screen.getByText(/potrebbero essere già seguite/)).toBeTruthy();
});
it("dal telefono non si arriva a linee e regole", () => {
  stato.mobile = true;
  apri("?tab=regole");
  expect(screen.getByText("pagina interni")).toBeTruthy();
  expect(screen.queryByText("pagina regole")).toBeNull();
});
it("esito e nota restano se si cambia filtro prima di salvare, e il proprio richiamo è «a te»", () => {
  apri();
  expect(screen.getByText(/In carico a te/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Segna esito" }));
  fireEvent.change(screen.getByLabelText("Nota facoltativa"), { target: { value: "richiamare dopo le 18" } });
  fireEvent.click(screen.getByRole("button", { name: /Chiamate perse/ }));
  expect(screen.queryByLabelText("Nota facoltativa")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Chiamate perse/ }));
  expect((screen.getByLabelText("Nota facoltativa") as HTMLTextAreaElement).value).toBe("richiamare dopo le 18");
});
it("se il cliente è già stato sentito, l'attività della regola resta in vista finché non si chiude", async () => {
  stato.richiami.data = [];
  stato.chiamate.data = [persa, { ...persa, id: "ok", direction: "outbound", status: "completed", date: new Date().toISOString() }];
  stato.attivita.data = [{ id: "att", numero: "+393331234567", chiusa: false, daRegola: true, modificabile: true, quando: 0, assegnata: null, stato: "in_corso", creata: persa.date }];
  apri();
  expect(screen.queryByText("Tutto in ordine")).toBeNull();
  expect(screen.getByText(/Cliente già sentito/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Chiudi l’attività di Marco Ferri/ }));
  await waitFor(() => expect(stato.segna.mock.calls).toEqual([["a", "+393331234567", [{ id: "att", stato: "in_corso" }]]]));
});
it("mentre riprova dopo un errore l'elenco delle perse non sparisce", () => {
  stato.attivita = { data: undefined as never, isPending: true, isError: false, errorUpdateCount: 1 } as never;
  apri();
  expect(screen.getByText("Marco Ferri")).toBeTruthy();
  expect(screen.getByText(/potrebbero essere già seguite/)).toBeTruthy();
});
it("il collega segna la persa come sentita senza toccare l'attività di un altro, e non vede pulsanti che fallirebbero", async () => {
  stato.permessi = { isAdmin: false, canViewOrders: true, canEditOrders: true, canViewMarketingAiAgent: true, canViewCallbacks: true };
  stato.richiami.data = [{ ...richiamo, assigned_to: "altro", created_by: "altro" }];
  stato.attivita.data = [
    { id: "att", numero: "+393331234567", chiusa: false, daRegola: true, modificabile: false, quando: 0, assegnata: "altro", stato: "da_fare", creata: persa.date },
    { id: "b", numero: "+393339999999", chiusa: false, daRegola: true, modificabile: false, quando: 0, assegnata: "altro", stato: "da_fare", creata: persa.date }];
  apri();
  expect(screen.queryByRole("button", { name: "Segna esito" })).toBeNull();
  expect(screen.queryByText("Attività da chiudere")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Già sentito Marco Ferri" }));
  await waitFor(() => expect(stato.segna.mock.calls).toEqual([["a", "+393331234567", []]]));
});

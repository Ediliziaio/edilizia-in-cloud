import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
const aggiorna = vi.hoisted(() => vi.fn());
const inneschi = vi.hoisted((): { data: unknown; error: unknown } => ({ data: [], error: null }));
const accesso = vi.hoisted(() => ({ hasAccess: true, permLoading: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: (tabella: string) => ({
  select: () => { const q = { eq: () => q, is: () => q, then: (si: (v: unknown) => void) => si(inneschi) }; return q; },
  update: (valori: unknown) => {
  const filtri: Record<string, unknown> = {};
  const q = { eq: (k: string, v: unknown) => { filtri[k] = v; return q; }, in: (k: string, v: unknown) => { filtri[k] = v; return q; }, select: () => Promise.resolve(aggiorna(tabella, valori, filtri)) };
  return q;
} }) } }));
const utente = vi.hoisted(() => ({ role: "super_admin" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => utente }));
vi.mock("@/components/admin/crm-dashboard/CrmSegmentBars", () => ({ CrmFunnelCard: (): null => null }));
vi.mock("@/components/admin/crm-dashboard/CrmSegmentDonuts", () => ({ CrmWinLossCard: (): null => null }));
vi.mock("@/hooks/useAdminMarketing", () => ({ useAdminMarketing: () => accesso }));
vi.mock("@/components/admin/PlatformCompanyProvider", () => ({ PlatformCompanyProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/pages/azienda/ReportisticaPage", () => ({ default: ({ senzaTitolo }: { senzaTitolo?: boolean }) => <p>Report di vendita {senzaTitolo ? "senza titolo" : "con titolo"}</p> }));
import AdminAndamento from "@/pages/admin/marketing/AdminAndamento";
import { giorno, provenienza, quante, raggruppa, testoDemo, type Persona } from "@/components/admin/report-lead/dati";
import { percorsoArea } from "@/hooks/useAreaNavigate";
import { LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";

afterEach(() => { cleanup(); rpc.mockReset(); aggiorna.mockReset(); accesso.hasAccess = true; inneschi.data = []; inneschi.error = null; utente.role = "super_admin"; });

const al = "2026-12-22T12:00:00Z";
const fa = (giorni: number) => new Date(Date.parse(al) - giorni * 86_400_000).toISOString();
let n = 0;
const persona = (dati: Partial<Persona>): Persona => ({
  id: "p" + ++n, nome: "Persona " + n, azienda: null, telefono: null, email: null, fonte: "demo", importata: false, campagna: null, arrivo: fa(5), trattativa: null, stato: null,
  pipeline: null, passo: null, nel_passo_dal: null, primo_passo: null, demo: false, demo_il: null, esito_demo: null, demo_id: null, demo_stato: null, cliente: null, ...dati,
});
const azienda = (id: string, dati = {}) => ({ id, nome: "Azienda " + id, stato: "trial", creata: fa(3), paga: false, gia_cliente: false, ...dati });

function Indirizzo() { return <output data-testid="url">{useLocation().search}</output>; }
function apri(persone: Persona[], url = "", senza_contatto: unknown[] = [], error: unknown = null) {
  rpc.mockImplementation(() => ({ abortSignal: () => Promise.resolve({ data: error ? null : { dal: fa(730), al, persone, senza_contatto }, error }) }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 1 } } })}>
    <MemoryRouter initialEntries={["/admin/marketing/dashboard" + (url || "?sezione=contatti")]}><AdminAndamento /><Indirizzo /></MemoryRouter>
  </QueryClientProvider>);
}
const tabella = () => screen.findByRole("table", { name: "Dai contatti ai clienti" });
const celle = (t: HTMLElement, nome: string) => within(within(t).getByRole("rowheader", { name: nome }).closest("tr")!).getAllByRole("cell").map((x) => x.textContent);

it("conta ogni passo per provenienza, confronta col periodo prima e apre le stesse persone", async () => {
  apri([
    persona({ nome: "Anna", demo: true, esito_demo: "da_segnare", demo_il: "2026-12-20" }),
    persona({ nome: "Bruno", primo_passo: true }),
    persona({ nome: "Carla", cliente: azienda("a", { paga: true }) }),
    persona({ nome: "Dino", fonte: "Meta Lead Ads" }),
    persona({ nome: "Vecchio", arrivo: fa(120) }),
    persona({ nome: "Primo", arrivo: fa(200) }),
  ]);
  const t = await tabella();
  // Persone, periodo prima, ferme, demo, senza esito, registrate, %, paganti
  expect(celle(t, "Richiesta demo dal sito").slice(0, 8)).toEqual(["3", "1", "1", "1", "1", "1", "33,3%", "1"]);
  expect(celle(t, "Totale").slice(0, 8)).toEqual(["4", "1", "1", "1", "1", "1", "25%", "1"]);
  expect(rpc).toHaveBeenCalledWith("admin_report_lead", { p_liste: LISTE_IMPORTATE });
  fireEvent.click(within(t).getByRole("button", { name: "Richiesta demo dal sito · demo senza esito: 1" }));
  const elenco = within(screen.getByRole("dialog"));
  expect(elenco.getByRole("link", { name: "Anna" })).toHaveAttribute("href", expect.stringContaining("/admin/marketing/contatti/"));
  expect(elenco.getByText("20 dic 2026")).toBeInTheDocument();
  expect(elenco.queryByText("Bruno")).toBeNull();
});

it("non confronta con un periodo in cui i dati non c'erano ancora", async () => {
  apri([persona({}), persona({ arrivo: fa(100) })]);
  const t = await tabella();
  expect(within(t).queryByRole("columnheader", { name: "Periodo prima" })).toBeNull();
});

it("chi era già cliente non è un risultato", () => {
  const persone = [persona({ cliente: azienda("x") }), persona({ cliente: azienda("y", { gia_cliente: true, paga: true }) })];
  expect(quante(persone, "prove")).toBe(1);
  expect(quante(persone, "clienti")).toBe(0);
});

it("divide per mese italiano, dal più recente, senza confronto", () => {
  const righe = raggruppa([persona({ arrivo: "2026-11-10T10:00:00Z" }), persona({ arrivo: "2026-11-30T23:30:00Z" })], [persona({})], "mese");
  expect(righe.map((r) => [r.nome, r.persone.length, r.prima])).toEqual([["dicembre 2026", 1, 0], ["novembre 2026", 1, 0]]);
});

it("traduce le fonti e i giorni della demo", () => {
  expect(["form_385a", "home_quick_modal", "outreach_email", "prenotazione_demo", "accesso_google_recupero", null].map(provenienza)).toEqual([
    "Altri moduli del sito", "Riquadro in home page", "Risposte alle email a freddo", "Richiesta demo dal sito", "Accesso senza azienda", "Non indicata"]);
  expect(giorno("2026-12-01")).toBe("1 dic 2026");
  expect(testoDemo(persona({ demo: true, esito_demo: "da_segnare" }))).toBe("Senza esito");
});

it("tiene periodo e divisione nell'indirizzo", async () => {
  apri([persona({ campagna: "Estate", arrivo: fa(100) })], "?sezione=contatti&periodo=365&per=campagna");
  expect(celle(await tabella(), "Estate")[0]).toBe("1");
  fireEvent.change(screen.getByLabelText("Dividi per"), { target: { value: "provenienza" } });
  expect(screen.getByTestId("url")).toHaveTextContent("?sezione=contatti&periodo=365");
  fireEvent.change(screen.getByLabelText("Periodo"), { target: { value: "30" } });
  expect(screen.getByText(/Nessuna persona arrivata/)).toBeInTheDocument();
});

it("dice quante aziende registrate non hanno un contatto", async () => {
  apri([persona({})], "", [azienda("z", { paga: true }), azienda("w", { creata: fa(200) })]);
  await tabella();
  fireEvent.click(screen.getByRole("button", { name: "Vedi quali" }));
  const elenco = within(screen.getByRole("dialog"));
  expect(elenco.getByText("Pagante")).toBeInTheDocument();
  expect(elenco.queryByText("Azienda w")).toBeNull();
});

it("la scheda azienda si apre solo ai superadmin", async () => {
  utente.role = "platform_marketing";
  apri([persona({})], "", [azienda("z")]);
  await tabella();
  fireEvent.click(screen.getByRole("button", { name: "Vedi quali" }));
  expect(within(screen.getByRole("dialog")).queryByRole("link")).toBeNull();
});

async function apriDemo(persone: Persona[]) {
  apri(persone);
  fireEvent.click(within(await tabella()).getByRole("button", { name: /^Totale · demo senza esito/ }));
  return within(screen.getByRole("dialog"));
}
const demo = (dati: Partial<Persona> = {}) => persona({ nome: "Anna", demo: true, esito_demo: "da_segnare", demo_il: "2026-12-20", demo_id: "app1", demo_stato: "confermato", ...dati });

it("segna l'esito sull'appuntamento, solo se nessuno l'ha cambiato, e lo annulla", async () => {
  aggiorna.mockReturnValue({ data: [{ id: "app1" }], error: null });
  const elenco = await apriDemo([demo()]);
  fireEvent.click(elenco.getByRole("button", { name: "Non presentata: Anna" }));
  const annulla = await elenco.findByRole("button", { name: "Annulla l’esito: Anna" });
  expect(aggiorna).toHaveBeenLastCalledWith("appointments", { status: "no_show" }, { company_id: "00000000-0000-0000-0000-000000000001", id: ["app1"], status: "confermato" });
  await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  fireEvent.click(annulla);
  expect(await elenco.findByRole("button", { name: "Fatta: Anna" })).toBeInTheDocument();
  expect(aggiorna).toHaveBeenLastCalledWith("appointments", { status: "confermato" }, expect.objectContaining({ status: "no_show" }));
});

it("se non salva lo dice e lascia i pulsanti", async () => {
  aggiorna.mockReturnValue({ data: [], error: null });
  const elenco = await apriDemo([demo()]);
  fireEvent.click(elenco.getByRole("button", { name: "Fatta: Anna" }));
  expect(await elenco.findByRole("alert")).toHaveTextContent("Non salvato");
  expect(elenco.getByRole("button", { name: "Fatta: Anna" })).toBeEnabled();
});

it.each([["appuntamento_no_show", "Non presentata"], ["appointment_status_changed", "Fatta"]])("non segna se un'automazione accesa parte da %s", async (item_id, esito) => {
  inneschi.data = [{ config_json: { item_id }, automation_flows: { name: "Recupero" } }];
  const elenco = await apriDemo([demo()]);
  fireEvent.click(elenco.getByRole("button", { name: esito + ": Anna" }));
  expect(await elenco.findByRole("alert")).toHaveTextContent("Non salvato: farebbe partire l’automazione «Recupero»");
  expect(aggiorna).not.toHaveBeenCalled();
});

it("non annulla se partirebbe la conferma, e senza il controllo non salva", async () => {
  aggiorna.mockReturnValue({ data: [{ id: "app1" }], error: null });
  inneschi.data = [{ config_json: { trigger_event: "appuntamento_creato" }, automation_flows: { name: "Prenotato" } }, { config_json: { item_id: "appuntamento_confermato" }, automation_flows: { name: "Conferma" } }];
  const elenco = await apriDemo([demo()]);
  fireEvent.click(elenco.getByRole("button", { name: "Fatta: Anna" }));
  const annulla = await elenco.findByRole("button", { name: "Annulla l’esito: Anna" });
  fireEvent.click(annulla);
  expect(await elenco.findByRole("alert")).toHaveTextContent("«Conferma»");
  inneschi.error = new Error("rete");
  fireEvent.click(annulla);
  await vi.waitFor(() => expect(elenco.getByRole("alert")).toHaveTextContent("controllo delle automazioni non riuscito"));
  expect(aggiorna).toHaveBeenCalledTimes(1);
});

it("senza appuntamento in calendario manda alla trattativa", async () => {
  const elenco = await apriDemo([demo({ demo_id: null, demo_stato: null, trattativa: "t1" })]);
  expect(elenco.getByRole("link", { name: "Apri trattativa" })).toHaveAttribute("href", "/admin/marketing/opportunita?apri=t1");
  expect(elenco.queryByRole("button", { name: /Fatta/ })).toBeNull();
});

it("un errore non sembra un periodo vuoto", async () => {
  apri([], "", [], { message: "no" });
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare il report.");
  expect(screen.queryByText(/Nessuna persona/)).toBeNull();
});

it("resta sui report di vendita quando il pannello Oggi cambia la sua vista", async () => {
  apri([], "?sezione=vendite&vista=config");
  expect(await screen.findByText("Report di vendita senza titolo")).toBeInTheDocument();
});

it("i vecchi indirizzi aprono i report di vendita, senza doppio titolo né lettura inutile", async () => {
  apri([], "?tab=venditori");
  expect(await screen.findByText("Report di vendita senza titolo")).toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Contatti" }), { button: 0 });
  expect(screen.getByTestId("url").textContent).toBe("?sezione=contatti");
});

it("senza permesso non legge niente", () => {
  accesso.hasAccess = false;
  apri([persona({})]);
  expect(screen.getByText("Accesso negato")).toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalled();
});

it("i collegamenti dei pannelli comuni restano nell'area in cui ci si trova", () => {
  const qui = "/admin/marketing/dashboard";
  expect(percorsoArea(qui, "/azienda/marketing/contatti/1?a=b")).toBe("/admin/marketing/contatti/1?a=b");
  expect(percorsoArea(qui, "/azienda/impostazioni/integrazioni")).toBe("/admin/impostazioni/integrazioni");
  expect(percorsoArea(qui, "/azienda/marketing/pubblicita")).toBe("/admin/impostazioni/integrazioni?apri=meta");
  expect(percorsoArea("/azienda/marketing/reportistica", "/azienda/marketing/contatti")).toBe("/azienda/marketing/contatti");
});

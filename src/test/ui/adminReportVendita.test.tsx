import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
const aggiorna = vi.hoisted(() => vi.fn());
const annullaRpc = vi.hoisted(() => vi.fn());
const tabelle = vi.hoisted((): Record<string, { data: unknown; error: unknown }> => ({}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: (nome: string) => ({
  select: () => { const q = { eq: () => q, in: () => q, is: () => q, order: () => q, then: (si: (v: unknown) => void) => si(tabelle[nome] ?? { data: [], error: null }) }; return q; },
  update: (valori: unknown) => {
    const filtri: Record<string, unknown> = {};
    const segna = (k: string, v: unknown) => { filtri[k] = v; return q; };
    const q = { eq: segna, in: segna, is: segna, select: () => Promise.resolve(aggiorna(valori, filtri)) };
    return q;
  },
}) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "super_admin" }) }));
vi.mock("@/components/admin/crm-dashboard/CrmSegmentBars", () => ({ CrmFunnelCard: (): null => null }));
vi.mock("@/components/admin/crm-dashboard/CrmSegmentDonuts", () => ({ CrmWinLossCard: (): null => null }));
vi.mock("@/hooks/useAdminMarketing", () => ({ useAdminMarketing: () => ({ hasAccess: true, permLoading: false }) }));
vi.mock("@/components/admin/PlatformCompanyProvider", () => ({ PlatformCompanyProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/pages/azienda/ReportisticaPage", () => ({ default: (): null => null }));
import AdminAndamento from "@/pages/admin/marketing/AdminAndamento";
import type { Persona } from "@/components/admin/report-lead/dati";
import { gruppoVideo, mediana, nomeSettimana, presenza, serieVideo, settimanaDi, tempi, type Abbonamento, type Trattativa, type Vendita, type Videochiamata } from "@/components/admin/report-vendita/dati";

afterEach(() => { cleanup(); rpc.mockReset(); aggiorna.mockReset(); annullaRpc.mockReset(); for (const k of Object.keys(tabelle)) delete tabelle[k]; });

const al = "2026-12-22T12:00:00Z"; // martedì
const fa = (g: number) => new Date(Date.parse(al) - g * 86_400_000).toISOString();
const saas = "Pipeline Vendita SaaS";
let n = 0;
const persona = (d: Partial<Persona>): Persona => ({
  id: "p" + ++n, nome: "Persona " + n, azienda: null, telefono: null, email: null, fonte: "demo", importata: false, campagna: null, arrivo: fa(5), trattativa: null, stato: null,
  pipeline: saas, passo: null, nel_passo_dal: null, primo_passo: null, demo: false, demo_il: null, esito_demo: null, demo_id: null, demo_stato: null, cliente: null, ...d,
});
const video = (d: Partial<Videochiamata>): Videochiamata => ({
  id: "v" + ++n, contatto: null, nome: "Video " + n, azienda: null, telefono: null, percorso: saas, giorno: "2026-12-16", ora: "15:00", prenotata: "2026-12-14T09:00:00Z", stato: "confermato", esito: "da_segnare", calendario: "Demo", responsabile: null, ...d,
});
const trattativa = (d: Partial<Trattativa>): Trattativa => ({
  id: "t" + ++n, contatto: null, nome: "Trattativa " + n, azienda: null, telefono: null, percorso: saas, passo: "a", stato: "open", creata: fa(5), nel_passo_dal: fa(5), motivo: null, chiusa: null, storico: [{ passo: "a", il: fa(5) }], ...d,
});
const abbonamento = (d: Partial<Abbonamento>): Abbonamento => ({ id: "c" + ++n, nome: "Azienda " + n, creata: fa(5), piano: "Pro", scade: null, ultimo_accesso: null, situazione: "prova", canone: 0, primo_pagamento: null, ...d });
const passi = [{ id: "a", percorso: saas, nome: "Lead Nuovo", posizione: 0 }, { id: "b", percorso: saas, nome: "Demo Fissata", posizione: 1 }, { id: "z", percorso: "Altro percorso", nome: "Inizio", posizione: 0 }];

function apri(sezione: string, vendita: Partial<Vendita> = {}, persone: Persona[] = [], errore = false) {
  rpc.mockImplementation((nome: string, dati?: unknown) => nome === "admin_annulla_spostamento" ? Promise.resolve(annullaRpc(dati)) : ({ abortSignal: () => Promise.resolve(nome === "admin_report_lead" ? { data: { dal: fa(730), al, persone, senza_contatto: [] }, error: null }
    : errore ? { data: null, error: new Error("no") } : { data: { al, passi, trattative: [], videochiamate: [], aziende: [], ...vendita }, error: null }) }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 1 } } })}>
    <MemoryRouter initialEntries={["/admin/marketing/dashboard" + sezione]}><AdminAndamento /><Indirizzo /></MemoryRouter>
  </QueryClientProvider>);
}
function Indirizzo() { return <output data-testid="url">{useLocation().search}</output>; }
const tabella = (name: string) => screen.findByRole("table", { name });
const celle = (t: HTMLElement, nome: string) => within(within(t).getByRole("rowheader", { name: nome }).closest("tr")!).getAllByRole("cell").map((x) => x.textContent);

it("la presenza si calcola solo sugli esiti segnati", () => {
  expect(presenza([video({}), video({ esito: "annullata" })])).toBe("—");
  expect(presenza([video({ esito: "fatta" }), video({ esito: "fatta" }), video({ esito: "assente" }), video({}), video({ esito: "annullata" })])).toBe("67%");
});

it("le settimane cominciano il lunedì italiano e il grafico tiene quelle vuote", () => {
  expect(settimanaDi("2026-12-20")).toBe("2026-12-14");
  expect(settimanaDi("2026-12-20T23:30:00Z")).toBe("2026-12-21");
  expect(nomeSettimana("2026-12-28")).toBe("28 dic – 3 gen");
  expect(serieVideo([video({ giorno: "2026-12-01" }), video({ giorno: "2026-12-16", esito: "fatta" })]).map((s) => [s.settimana, s.fatte, s.esito])).toEqual([["2026-11-30", 0, 1], ["2026-12-07", 0, 0], ["2026-12-14", 1, 0]]);
});

it("divide le videochiamate per ora e per anticipo", () => {
  const nomi = (d: Partial<Videochiamata>) => [gruppoVideo(video(d), "ora", new Map())[1], gruppoVideo(video(d), "anticipo", new Map())[1]];
  expect(nomi({})).toEqual(["Dalle 14 alle 17", "1 o 2 giorni prima"]);
  expect(nomi({ ora: null, prenotata: "2026-12-16T08:00:00Z" })).toEqual(["Senza ora", "Lo stesso giorno"]);
  expect(nomi({ ora: "09:30", prenotata: "2026-12-01T08:00:00Z" })).toEqual(["Prima delle 11", "Oltre una settimana prima"]);
});

it("i tempi usano la mediana e saltano chi manca", () => {
  expect(mediana([1, 9, 3])).toBe(3);
  expect(mediana([])).toBeNull();
  const p = persona({ arrivo: "2026-12-10T10:00:00Z" });
  const t = tempi([p, persona({})], [video({ contatto: p.id }), video({ contatto: p.id, esito: "annullata", prenotata: "2026-12-11T09:00:00Z" })], [abbonamento({ creata: "2026-12-01T10:00:00Z", primo_pagamento: "2026-12-11T10:00:00Z" })]);
  expect(t.map((x) => [x.casi, x.mediana])).toEqual([[1, 4], [1, 2], [0, null], [1, 10]]);
});

it("il riepilogo mostra cosa fare e parte dalla vendita del software", async () => {
  apri("?sezione=riepilogo", {
    videochiamate: [video({ nome: "Anna" }), video({ percorso: "Altro percorso" }), video({ esito: "futura", giorno: "2026-12-24" })],
    trattative: [trattativa({ nel_passo_dal: fa(20) }), trattativa({ passo: "b", nel_passo_dal: fa(30) }), trattativa({ nel_passo_dal: fa(14) })],
    aziende: [abbonamento({ scade: new Date(Date.parse(al) + 3 * 86_400_000).toISOString() }), abbonamento({ situazione: "insoluto" }), abbonamento({ situazione: "pagante", canone: 127 })],
  }, [persona({ demo: true, esito_demo: "fatta" }), persona({ pipeline: null }), persona({ pipeline: "Altro percorso" })]);
  const t = await tabella("Da fare adesso");
  for (const [nome, quante] of [["Demo senza esito", "1"], ["Videochiamate in arrivo", "1"], ["Trattative ferme al primo passo", "1"], ["Trattative ferme più avanti", "1"], ["Prove che stanno per finire", "1"], ["In prova e mai entrate", "1"], ["Pagamenti falliti", "1"]])
    expect(celle(t, nome)[0], nome).toBe(quante);
  const percorso = await tabella("Il percorso di vendita");
  expect(celle(percorso, "Persone arrivate")[0]).toBe("2");
  expect(celle(percorso, "Demo fatta").slice(0, 2)).toEqual(["1", "50%"]);
  expect(screen.getByText("1 · 127 €")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Percorso di vendita" }), { target: { value: "tutti" } });
  expect(celle(await tabella("Da fare adesso"), "Demo senza esito")[0]).toBe("2");
});

it("le trattative dicono chi c'è, chi è fermo e chi è passato", async () => {
  apri("?sezione=trattative", { trattative: [
    trattativa({ nel_passo_dal: fa(20), storico: [{ passo: "a", il: fa(20) }] }),
    trattativa({ nome: "Bruno", passo: "b", storico: [{ passo: "a", il: fa(10) }, { passo: "b", il: fa(5) }] }),
    trattativa({ stato: "won", chiusa: fa(3), storico: [] }), trattativa({ stato: "won", chiusa: fa(200), storico: [] }),
    trattativa({ passo: "b", nel_passo_dal: fa(300), storico: [{ passo: "b", il: fa(300) }] }),
  ] });
  const t = await tabella("Trattative passo per passo");
  // Adesso, ferme, di solito, entrate, uscite, %
  expect(celle(t, "Lead Nuovo").slice(0, 6)).toEqual(["1", "1", "20 giorni", "2", "1", "50%"]);
  expect(celle(t, "Demo Fissata").slice(0, 6)).toEqual(["2", "1", "152,5 giorni", "1", "0", "0%"]);
  expect(screen.getByText("Vinte nel periodo").closest(".dato")).toHaveTextContent("1");
  fireEvent.click(within(t).getByRole("button", { name: "Lead Nuovo · poi uscite: 1" }));
  expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Apri la trattativa di Bruno" })).toBeInTheDocument();
});

it("dall'elenco delle videochiamate si segna l'esito e si rileggono i numeri", async () => {
  aggiorna.mockReturnValue({ data: [{ id: "x" }], error: null });
  const c = persona({ cliente: { id: "k", nome: "K", stato: "trial", creata: "2026-12-17T10:00:00Z", paga: false, gia_cliente: false } });
  apri("?sezione=videochiamate", { videochiamate: [video({ id: "x", nome: "Anna", contatto: c.id }), video({ esito: "fatta" }), video({ esito: "futura", giorno: "2026-12-24" })] }, [c]);
  const t = await tabella("Videochiamate e presenze");
  // In agenda, annullate, fatte, non presentate, senza esito, presenza, poi registrate
  expect(celle(t, "Totale").slice(0, 7)).toEqual(["2", "0", "1", "0", "1", "100%", "1"]);
  fireEvent.click(within(t).getByRole("button", { name: "Totale · senza esito: 1" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Fatta: Anna" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(4));
  expect(aggiorna).toHaveBeenCalledWith({ status: "presentato" }, { company_id: "00000000-0000-0000-0000-000000000001", id: ["x"], status: "confermato" });
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Annulla l’esito: Anna" })).toBeInTheDocument();
});

it("prove e abbonamenti: gli importi solo a chi può vederli", async () => {
  apri("?sezione=abbonamenti", { aziende: [abbonamento({ situazione: "pagante", canone: null, ultimo_accesso: fa(1) }), abbonamento({ canone: null }), abbonamento({ creata: fa(200), canone: null }), abbonamento({ creata: fa(900), canone: null })] });
  const t = await tabella("Prove e abbonamenti");
  // Registrate, mai entrate, usate di recente, in prova, scadute, senza canone, paganti
  expect(celle(t, "Totale").slice(0, 7)).toEqual(["2", "1", "1", "1", "0", "0", "1"]);
  expect(within(t).queryByRole("columnheader", { name: "Canone al mese" })).toBeNull();
  expect(screen.queryByText(/€/)).toBeNull();
});

it("cambiando sezione restano periodo e percorso, riparte «dividi per»", async () => {
  apri("?sezione=videochiamate&periodo=30&per=ora&percorso=tutti");
  await screen.findByText("Nessuna videochiamata in questo periodo.");
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Trattative" }), { button: 0 });
  expect(screen.getByTestId("url")).toHaveTextContent("?sezione=trattative&periodo=30&percorso=tutti");
});

it("un errore si vede e si riprova", async () => {
  apri("?sezione=trattative", {}, [], true);
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare il report.");
  expect(screen.queryByRole("table")).toBeNull();
});

it("segna più videochiamate insieme, dice chi non è stato salvato e annulla", async () => {
  aggiorna.mockImplementation((_v: unknown, f: { id: string[] }) => ({ data: f.id.filter((id) => id !== "c").map((id) => ({ id })), error: null }));
  apri("?sezione=videochiamate", { videochiamate: [video({ id: "a", nome: "Anna" }), video({ id: "b", nome: "Bruno", stato: "pianificato" }), video({ id: "c", nome: "Carla" }), video({ id: "d", nome: "Dario", esito: "fatta" })] });
  fireEvent.click(within(await tabella("Videochiamate e presenze")).getByRole("button", { name: "Totale · in agenda: 4" }));
  const d = within(screen.getByRole("dialog"));
  // Chi ha già un esito non si può scegliere.
  expect(d.getAllByRole("checkbox")).toHaveLength(4);
  fireEvent.click(d.getByRole("checkbox", { name: /Scegli Anna/ }));
  expect(d.getByText("1 scelta su 3")).toBeInTheDocument();
  fireEvent.click(d.getByRole("checkbox", { name: "1 scelta su 3" }));
  fireEvent.click(d.getByRole("button", { name: "Segna le scelte come: Non presentata" }));
  expect(await d.findByText("2 segnate: non presentata")).toBeInTheDocument();
  expect(d.getByRole("alert")).toHaveTextContent("1 non salvata");
  // Ognuna parte dallo stato che aveva.
  expect(aggiorna.mock.calls.map((c) => [c[0], c[1].id, c[1].status])).toEqual([[{ status: "no_show" }, ["a", "c"], "confermato"], [{ status: "no_show" }, ["b"], "pianificato"]]);
  expect(d.getByText("1 scelta su 1")).toBeInTheDocument();
  aggiorna.mockClear();
  fireEvent.click(d.getByRole("button", { name: "Annulla gli esiti appena segnati: 2" }));
  expect(await d.findByText("2 rimesse senza esito")).toBeInTheDocument();
  expect(aggiorna.mock.calls.map((c) => [c[0], c[1].id, c[1].status])).toEqual([[{ status: "confermato" }, ["a"], "no_show"], [{ status: "pianificato" }, ["b"], "no_show"]]);
  expect(d.getByText("Scegli tutte (3)")).toBeInTheDocument();
});

it("con una ricerca «Scegli tutte» prende solo le righe trovate, e cambiarla azzera la scelta", async () => {
  aggiorna.mockImplementation((_v: unknown, f: { id: string[] }) => ({ data: f.id.map((id) => ({ id })), error: null }));
  apri("?sezione=videochiamate", { videochiamate: Array.from({ length: 10 }, (_, i) => video({ id: "r" + i, nome: i < 2 ? "Rossi " + i : "Altro " + i })) });
  fireEvent.click(within(await tabella("Videochiamate e presenze")).getByRole("button", { name: "Totale · senza esito: 10" }));
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: "Scegli tutte (10)" }));
  fireEvent.change(d.getByLabelText("Cerca nome, azienda o telefono"), { target: { value: "rossi" } });
  fireEvent.click(d.getByRole("checkbox", { name: "Scegli tutte (2)" }));
  fireEvent.click(d.getByRole("button", { name: "Segna le scelte come: Fatta" }));
  await d.findByText("2 segnate: fatta");
  expect(aggiorna).toHaveBeenCalledTimes(1);
  expect(aggiorna.mock.calls[0][1].id).toEqual(["r0", "r1"]);
});

it("se l'annulla non riesce si può riprovare, e una riga cambiata a mano resta fuori", async () => {
  const salva = (_v: unknown, f: { id: string[] }) => ({ data: f.id.map((id) => ({ id })), error: null as unknown });
  aggiorna.mockImplementation(salva);
  apri("?sezione=videochiamate", { videochiamate: [video({ id: "a", nome: "Anna" }), video({ id: "b", nome: "Bruno" })] });
  fireEvent.click(within(await tabella("Videochiamate e presenze")).getByRole("button", { name: "Totale · senza esito: 2" }));
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: "Scegli tutte (2)" }));
  fireEvent.click(d.getByRole("button", { name: "Segna le scelte come: Fatta" }));
  // Mentre salva non si tocca altro.
  expect(d.getByRole("button", { name: "Fatta: Anna" })).toBeDisabled();
  await d.findByText("2 segnate: fatta");
  expect(d.getByRole("group", { name: "Segna più videochiamate insieme" })).toHaveFocus();
  aggiorna.mockReturnValueOnce({ data: null, error: new Error("rete") });
  fireEvent.click(d.getByRole("button", { name: "Annulla gli esiti appena segnati: 2" }));
  expect(await d.findByRole("alert")).toHaveTextContent("2 non annullate: riprova");
  // Anna si annulla e si segna di nuovo a mano: il gruppo non la tocca più.
  fireEvent.click(d.getByRole("button", { name: "Annulla l’esito: Anna" }));
  fireEvent.click(await d.findByRole("button", { name: "Fatta: Anna" }));
  await d.findByRole("button", { name: "Annulla l’esito: Anna" });
  aggiorna.mockClear();
  fireEvent.click(d.getByRole("button", { name: "Annulla gli esiti appena segnati: 1" }));
  await d.findByText("1 rimessa senza esito");
  expect(aggiorna.mock.calls.map((c) => c[1].id)).toEqual([["b"]]);
});

const regole = (inneschi: Record<string, unknown>[] = []) => {
  tabelle.marketing_pipeline_stages = { data: [["a", "Lead Nuovo", null], ["b", "Demo Fissata", "open"], ["c", "No show", "open"], ["d", "Perso", "lost"]].map(([id, name, auto_status]) => ({ id, name, auto_status, pipeline_id: "pl" })), error: null };
  tabelle.automation_nodes = { data: inneschi.map((config_json) => ({ config_json, automation_flows: { name: "Non si è presentato" } })), error: null };
};
const passiVeri = [["a", "Lead Nuovo"], ["b", "Demo Fissata"], ["c", "No show"], ["d", "Perso"]].map(([id, nome], posizione) => ({ id, nome, percorso: saas, posizione }));
const salvaTutte = (_v: unknown, f: { id: string[] }) => ({ data: f.id.map((id) => ({ id })), error: null as unknown });
async function apriFerme(trattative: Trattativa[]) {
  apri("?sezione=riepilogo", { passi: passiVeri, trattative });
  fireEvent.click(await screen.findByRole("button", { name: "Trattative ferme al primo passo: " + trattative.length }));
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: "Scegli tutte (" + trattative.length + ")" }));
  return { d, scelta: await d.findByRole("combobox", { name: "Cosa fare con le scelte" }) };
}

it("sposta più trattative insieme, non offre i passi con un'automazione e annulla rimettendo i giorni", async () => {
  regole([{ itemId: "opportunita_stage_cambiato", stage_a: "c", pipeline_id: "pl" }]);
  aggiorna.mockImplementation(salvaTutte);
  const { d, scelta } = await apriFerme([trattativa({ id: "t1", nome: "Anna", nel_passo_dal: fa(40) }), trattativa({ id: "t2", nome: "Bruno", nel_passo_dal: fa(30) })]);
  expect(within(scelta).getByRole("option", { name: "No show (fa partire un’automazione)" })).toBeDisabled();
  expect(within(scelta).queryByRole("option", { name: "Perso" })).toBeNull();
  fireEvent.change(scelta, { target: { value: "s:b" } });
  fireEvent.click(d.getByRole("button", { name: "Sposta 2" }));
  expect(await d.findByText("2 spostate in Demo Fissata")).toBeInTheDocument();
  expect(aggiorna.mock.calls).toEqual([[{ stage_id: "b" }, expect.objectContaining({ id: ["t1", "t2"], status: "open", stage_id: "a", deleted_at: null })]]);
  aggiorna.mockClear();
  annullaRpc.mockReturnValue({ data: ["t1", "t2"], error: null });
  fireEvent.click(d.getByRole("button", { name: "Annulla l’ultima modifica: 2" }));
  expect(await d.findByText("2 rimesse com’erano")).toBeInTheDocument();
  expect(annullaRpc).toHaveBeenCalledWith({ p_da: "b", p_righe: [{ id: "t1", passo: "a", dal: fa(40) }, { id: "t2", passo: "a", dal: fa(30) }] });
  expect(aggiorna).not.toHaveBeenCalled();
});

it("chiude come perse con il motivo e tiene scelte quelle non salvate", async () => {
  regole();
  aggiorna.mockImplementation(() => ({ data: [{ id: "t1" }], error: null }));
  const { d, scelta } = await apriFerme([trattativa({ id: "t1", nome: "Anna", nel_passo_dal: fa(40) }), trattativa({ id: "t2", nome: "Bruno", nel_passo_dal: fa(30) })]);
  fireEvent.change(scelta, { target: { value: "p:nessuna_risposta" } });
  fireEvent.click(d.getByRole("button", { name: "Chiudi 2" }));
  expect(await d.findByText("1 chiusa come persa")).toBeInTheDocument();
  expect(aggiorna.mock.calls[0][0]).toEqual({ status: "lost", lost_reason_category: "nessuna_risposta" });
  expect(d.getByRole("alert")).toHaveTextContent("1 non salvata");
  expect(d.getByRole("checkbox", { name: "1 scelta su 1" })).toBeChecked();
  expect(d.getByRole("button", { name: "Chiudi 1" })).toBeEnabled();
});

it("se non può controllare le automazioni non lascia spostare", async () => {
  tabelle.automation_nodes = { data: null, error: new Error("rete") };
  apri("?sezione=riepilogo", { passi: passiVeri, trattative: [trattativa({ nel_passo_dal: fa(40) }), trattativa({ nel_passo_dal: fa(30) })] });
  fireEvent.click(await screen.findByRole("button", { name: "Trattative ferme al primo passo: 2" }));
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: "Scegli tutte (2)" }));
  expect(await d.findByText(/Non riesco a controllare le automazioni/, {}, { timeout: 3000 })).toBeInTheDocument();
  expect(d.queryByRole("combobox")).toBeNull();
});

it("chi esce da un passo con un'automazione non ci torna con Annulla", async () => {
  regole([{ itemId: "opportunita_stage_cambiato", stage_a: "a" }]);
  aggiorna.mockImplementation(salvaTutte);
  const { d, scelta } = await apriFerme([trattativa({ nel_passo_dal: fa(40) }), trattativa({ nel_passo_dal: fa(30) })]);
  fireEvent.change(scelta, { target: { value: "s:b" } });
  fireEvent.click(d.getByRole("button", { name: "Sposta 2" }));
  expect(await d.findByText(/2 non annullabili/)).toBeInTheDocument();
  expect(d.queryByRole("button", { name: /^Annulla/ })).toBeNull();
});

it("un'automazione accesa mentre l'elenco è aperto ferma tutto, anche se scritta nel formato dei modelli", async () => {
  regole();
  aggiorna.mockImplementation(salvaTutte);
  const { d, scelta } = await apriFerme([trattativa({ nel_passo_dal: fa(40) }), trattativa({ nel_passo_dal: fa(30) })]);
  fireEvent.change(scelta, { target: { value: "p:prezzo" } });
  regole([{ trigger_type: "opportunita_persa" }]);
  fireEvent.click(d.getByRole("button", { name: "Chiudi 2" }));
  expect(await d.findByRole("alert")).toHaveTextContent("Fermato: farebbe partire l’automazione «Non si è presentato»");
  expect(aggiorna).not.toHaveBeenCalled();
});

it("se la rete cade rilegge, e se non può sapere lo dice", async () => {
  regole();
  const cade = () => ({ data: null as unknown, error: new Error("rete") });
  aggiorna.mockImplementation(cade);
  tabelle.marketing_opportunities = { data: [{ id: "t1" }, { id: "t2" }], error: null };
  const { d, scelta } = await apriFerme([trattativa({ id: "t1", nel_passo_dal: fa(40) }), trattativa({ id: "t2", nel_passo_dal: fa(30) })]);
  fireEvent.change(scelta, { target: { value: "p:prezzo" } });
  fireEvent.click(d.getByRole("button", { name: "Chiudi 2" }));
  expect(await d.findByText("2 chiuse come perse")).toBeInTheDocument();
  tabelle.marketing_opportunities = cade();
  fireEvent.click(d.getByRole("button", { name: /^Annulla/ }));
  expect(await d.findByRole("alert")).toHaveTextContent("non so cosa è stato salvato");
});

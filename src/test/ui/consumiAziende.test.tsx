import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import ConsumiAziendePage from "@/pages/admin/ConsumiAziendePage";
import { andamento } from "@/components/admin/andamentoSpazio";
import { avvisi, creditoFinito, nomeCompito, problemiChiari, resta, schemaAndamento, schemaRiepilogo, serieAndamento } from "@/components/admin/consumi/dati";

afterEach(() => { cleanup(); rpc.mockReset(); });

const zero = { piattaforma: false, ai_richieste: 0, ai_interne: 0, ai_errori: 0, ai_costo: 0, ai_costo_prima: 0, ai_portafoglio: 0, ai_omaggio: 0,
  render_costo: 0, render_costo_prima: 0, email_costo: 0, email_costo_prima: 0,
  email: 0, email_fallite: 0, render: 0, passaggi: 0, passaggi_errori: 0, api: 0, api_errori: 0, ultima: null as string | null };
const cred = { company_id: "a", azienda: "Alfa", portafoglio: 20, omaggio: 5, soglia: 5, debito: 0, fermata: false, usata: true, bloccate: 0, bloccate_ancora: false };
const alfa = { ...zero, company_id: "a", azienda: "Alfa", ai_costo: 2, ai_portafoglio: 1, ai_omaggio: 2, ai_errori: 1, email_fallite: 2, passaggi_errori: 3, api_errori: 4 };
const beta = { ...zero, company_id: "b", azienda: "Beta", ai_costo: 5, ai_portafoglio: 1 };
const riepilogo = (righe: unknown[], interni = { richieste: 0, errori: 0, costo: 0, costo_prima: 0, ultima: null as string | null }, posta: unknown[] = [], crediti: unknown[] = []) =>
  ({ dal: "2026-11-22T00:00:00Z", al: "2026-12-22T00:00:00Z", giorni: 30, righe, interni, posta, crediti });

type Risposta = { data: unknown; error: unknown };
const risposte: Record<string, Risposta> = {};
function Indirizzo() { return <output data-testid="url">{useLocation().search}</output>; }
function apri(dati: Record<string, unknown>, url = "/admin/consumi") {
  for (const chiave of Object.keys(risposte)) delete risposte[chiave];
  for (const [nome, data] of Object.entries({ admin_consumi_andamento: { dal: "2026-12-20T09:00:00Z", al: "2026-12-22T09:00:00Z", momenti: [], valori: [] }, ...dati })) risposte[nome] = { data, error: null };
  rpc.mockImplementation((nome: string) => ({ abortSignal: () => Promise.resolve(risposte[nome] ?? { data: null, error: { message: "no" } }) }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 1 } } })}>
    <MemoryRouter initialEntries={[url]}><ConsumiAziendePage /><Indirizzo /></MemoryRouter>
  </QueryClientProvider>);
}
const tabella = (nome = "Consumi per azienda") => screen.findByRole("table", { name: nome });
const nomi = (t: HTMLElement) => within(t).getAllByRole("rowheader").map((x) => x.textContent);
const celle = (t: HTMLElement, nome: string) => within(within(t).getByRole("rowheader", { name: nome }).closest("tr")!).getAllByRole("cell").map((x) => x.textContent);
const scegli = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("ordina per costo, cambia ordine, somma i problemi e il totale segue la ricerca", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa, beta]) });
  const t = await tabella();
  expect(nomi(t)).toEqual(["Beta", "Alfa", "Totale"]);
  expect(celle(t, "Alfa")[9]).toBe("10");
  scegli("Ordina per", "problemi");
  expect(nomi(t)).toEqual(["Alfa", "Beta", "Totale"]);
  expect(screen.getByTestId("url")).toHaveTextContent("?ordine=problemi");
  scegli("Cerca azienda", "bet");
  expect(celle(screen.getByRole("table", { name: "Consumi per azienda" }), "Totale")[1]).toMatch(/^5,00/);
  scegli("Cerca azienda", "zzz");
  fireEvent.click(screen.getByRole("button", { name: "Azzera" }));
  expect(screen.getByTestId("url").textContent).toBe("?ordine=problemi");
});

it("legge periodo, ricerca e ordine dall'indirizzo", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa, beta]) }, "/admin/consumi?giorni=7&cerca=alf&ordine=nome");
  expect(nomi(await tabella())).toEqual(["Alfa", "Totale"]);
  expect(rpc).toHaveBeenCalledWith("admin_consumi_riepilogo", { p_giorni: 7 });
  expect(screen.getByLabelText("Periodo")).toHaveValue("7");
  expect(screen.getByLabelText("Ordina per")).toHaveValue("nome");
});

it("dà un nome chiaro ai compiti", () => {
  expect(nomeCompito("ddt_ocr", "DDT")).toContain("bolle");
  expect(nomeCompito("altro_compito")).toBe("altro compito");
});

it("unisce uso interno e attività senza azienda in una riga senza scalato", async () => {
  apri({ admin_consumi_riepilogo: riepilogo(
    [{ ...zero, company_id: null, azienda: "Senza azienda", ai_costo: 1, email: 4 }],
    { richieste: 7, errori: 2, costo: 2, costo_prima: 1, ultima: "2026-12-20T10:00:00Z" },
  ) });
  const t = await tabella();
  const valori = celle(t, "Uso interno e senza azienda");
  expect(valori[0]).toBe("—");
  expect(valori[1]).toMatch(/^3,00/);
  expect(valori.slice(3, 7)).toEqual(["—", "—", "7", "4"]);
  expect(valori[9]).toBe("2");
});

it("un errore non viene presentato come assenza di attività", async () => {
  apri({});
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare");
  expect(screen.queryByText(/Nessuna attività registrata/)).not.toBeInTheDocument();
});

it("senza attività propone 30 giorni", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([]) }, "/admin/consumi?giorni=1");
  fireEvent.click(await screen.findByRole("button", { name: "Guarda gli ultimi 30 giorni" }));
  expect(screen.getByTestId("url").textContent).toBe("");
});

it("se l'aggiornamento fallisce tiene i dati già letti", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa]) });
  await tabella();
  risposte.admin_consumi_riepilogo = { data: null, error: { message: "giù" } };
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("ultimi dati letti");
  expect(screen.getByRole("table", { name: "Consumi per azienda" })).toBeInTheDocument();
});

it("carica il dettaglio solo quando si apre la riga", async () => {
  apri({
    admin_consumi_riepilogo: riepilogo([alfa]),
    admin_consumi_dettaglio: {
      compiti: [{ compito: "email_triage", etichetta: null, richieste: 4, errori: 0, costo: 1, prezzo: 2, omaggio: 0 }],
      problemi: [{ fonte: "api", dove: "GET /prova", motivo: "Risposta 500", volte: 2, ultimo: "2026-12-20T10:00:00Z" }],
    },
  });
  await tabella();
  expect(rpc).not.toHaveBeenCalledWith("admin_consumi_dettaglio", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "Dettagli: Alfa" }));
  expect(await screen.findByText("Smistamento delle email")).toBeInTheDocument();
  expect(screen.getByText("Errore nostro (500)")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /^Apri / })).toHaveAttribute("href", "/admin/aziende/a");
  expect(rpc).toHaveBeenCalledWith("admin_consumi_dettaglio", { p_azienda: "a", p_giorni: 30 });
});

it("un errore nel dettaglio permette di riprovare", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa]) });
  await tabella();
  fireEvent.click(screen.getByRole("button", { name: "Dettagli: Alfa" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere il dettaglio");
  risposte.admin_consumi_dettaglio = { data: { compiti: [], problemi: [] }, error: null };
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText(/nessun problema in questo periodo/)).toBeInTheDocument();
});

it("segnala spazio quasi pieno e backup mancanti, con filtri nell'indirizzo", async () => {
  apri({ admin_monitoraggio_spazio: {
    rilevato: new Date().toISOString(), serie: [{ giorno: "2026-12-10", db: 100, file: 1090 }],
    aziende: [
      { id: "a", azienda: "Piena", quota: 100, spazio: 90, backup: 1000, simili: 0, moduli: [{ nome: "Foto", byte: 90, numero: 1, simili: 0 }] },
      { id: "b", azienda: "Libera", quota: 100, spazio: 10, backup: 0, simili: 0, moduli: [] },
    ],
    tabelle: [], mancanti: [{ azienda: "Senza copia" }], lente: null, senza_peso: 0, json_grandi: 0,
  } }, "/admin/consumi?vista=spazio");
  const avviso = await screen.findByRole("alert");
  expect(avviso).toHaveTextContent("Piena");
  expect(avviso).toHaveTextContent("Senza copia");
  expect(avviso).not.toHaveTextContent("36 ore");
  expect(screen.queryByRole("table", { name: "Tabelle più grandi" })).not.toBeInTheDocument();
  scegli("Spazio usato", "piene");
  scegli("Modulo", "Foto");
  expect(nomi(screen.getByRole("table", { name: "File per azienda" }))).toEqual(["Piena"]);
  expect(screen.getByTestId("url")).toHaveTextContent("mostra=piene&modulo=Foto");
  fireEvent.click(screen.getByRole("button", { name: "Dettagli: Piena" }));
  expect(screen.getByText(/1 file/)).toBeInTheDocument();
  scegli("Cerca azienda", "altro");
  expect(screen.getByText(/Nessuna azienda corrisponde/)).toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalledWith("admin_consumi_riepilogo", expect.anything());
});

it("non inventa crescita o previsioni con giorni mancanti", () => {
  const serie = Array.from({ length: 8 }, (_, i) => ({ giorno: "2026-12-0" + (i + 1), file: 100 + i, db: 100 - i }));
  expect(andamento(serie.slice(0, 1), "db")).toEqual([null, null, null, null]);
  expect(andamento(serie, "file")).toEqual([1, null, 290, 472]);
  expect(andamento(serie, "db")).toEqual([-1, null, 0, 0]);
});

it("non conta la piattaforma tra i clienti", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([beta, { ...alfa, azienda: "Noi", piattaforma: true }]) });
  const t = await tabella();
  expect(celle(t, "Noi (piattaforma)")[3]).toBe("—");
  expect(celle(t, "Totale")[3]).toMatch(/^1,00/);
});

it("spiega i motivi in parole semplici e unisce quelli uguali", () => {
  const p = (fonte: string, dove: string, motivo: string, volte: number) => ({ fonte, dove, motivo, volte, ultimo: "2026-12-20T10:00:00Z" });
  const righe = problemiChiari({ compiti: [], problemi: [
    p("ai", "email_triage", "precheck_failed: insufficient_balance — Saldo € … insufficiente", 3),
    p("ai", "email_triage", "precheck_failed: insufficient_balance", 2),
    p("email", "elastic_email", '{"Error":"Your plan expired. Renew your account"}', 1),
  ] });
  expect(righe).toHaveLength(2);
  expect(righe[0]).toMatchObject({ volte: 5, motivo: "Credito AI dell’azienda esaurito" });
  expect(righe[1].motivo).not.toMatch(/plan expired|Error/);
});

it("con un modulo scelto mostra e ordina solo il suo spazio", async () => {
  const a = (id: string, spazio: number, foto: number) => ({ id, azienda: id, quota: null as number | null, spazio, backup: 0, simili: 0, moduli: [{ nome: "Foto", byte: foto, numero: 1, simili: 0 }] });
  apri({ admin_monitoraggio_spazio: {
    rilevato: new Date().toISOString(), serie: [{ giorno: "2026-12-10", db: 1, file: 1 }], aziende: [a("Grande", 900, 5), a("Piccola", 100, 50)],
    tabelle: [], mancanti: [], lente: null, senza_peso: 0, json_grandi: 0,
  } }, "/admin/consumi?vista=spazio&modulo=Foto");
  const t = await tabella("File per azienda");
  expect(nomi(t)).toEqual(["Piccola", "Grande"]);
  expect(celle(t, "Piccola")[0]).toBe("50 B");
});

it("dice credito finito solo se l'AI è ferma adesso", () => {
  const poco = { ...cred, portafoglio: 0.1, omaggio: 0, bloccate: 3 };
  expect(creditoFinito({ ...poco, bloccate_ancora: true })).toBe(true);
  expect(creditoFinito(poco)).toBe(false);
  // Ricaricata, ma non ha ancora riprovato.
  expect(creditoFinito({ ...poco, portafoglio: 20, bloccate_ancora: true })).toBe(false);
  expect(creditoFinito({ ...poco, portafoglio: 0 })).toBe(true);
  // Zero credito senza usare l'AI non ferma niente.
  expect(creditoFinito({ ...poco, portafoglio: 0, usata: false })).toBe(false);
});

it("avvisa di credito, spesa e servizi email fermi, prima i più gravi", () => {
  const guasto = (min: number, stream = "marketing") => ({ provider: "elastic_email", stream, sent_at: new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString(), company_id: "a", error_message: "Your plan has expired" });
  const dati = (righe: unknown[], posta: unknown[], crediti: unknown[]) => schemaRiepilogo.parse(riepilogo(righe, undefined, posta, crediti));
  const lista = avvisi(dati([
    { ...alfa, azienda: "Spesa", company_id: "s", ai_costo: 4, ai_costo_prima: 2 },
    { ...alfa, azienda: "Poca spesa", company_id: "p", ai_costo: 0.4, ai_costo_prima: 0.1 },
  ], [guasto(0), guasto(5, "transactional")], [
    { ...cred, azienda: "Bassa", company_id: "k", portafoglio: 1, omaggio: 1 },
    // Senza una riga nel periodo: l'avviso c'è lo stesso.
    { ...cred, azienda: "Ferma", company_id: "f", portafoglio: 0, omaggio: 0, bloccate: 67, debito: 2 },
    cred,
  ]));
  expect(lista.map((a) => a.chi)).toEqual(["Email · Elastic", "Ferma", "Bassa", "Spesa"]);
  expect(lista[1].testo).toMatch(/^Credito AI finito: almeno 67 lavori non partiti in 30 giorni\. Da saldare 2,00/);
  expect(lista[1]).toMatchObject({ dove: "/admin/aziende/f?tab=billing", grave: true });
  expect(lista[3].dove).toBe("/admin/aziende/s?tab=economia");
  expect(avvisi(dati([alfa, beta], [], [cred]))).toEqual([]);
});

it("mostra gli avvisi e ordina dal credito più basso", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([beta, alfa, { ...beta, company_id: "d", azienda: "Demo" }], undefined, [],
    [{ ...cred, portafoglio: 0, omaggio: 0, bloccate: 1 }, { ...cred, company_id: "b", azienda: "Beta" }]) }, "/admin/consumi?ordine=credito");
  const t = await tabella();
  expect(nomi(t)).toEqual(["Alfa", "Beta", "Demo", "Totale"]);
  expect(celle(t, "Beta")[0]).toMatch(/^25,00/);
  expect(celle(t, "Demo")[0]).toBe("—");
  expect(screen.getByRole("link", { name: /Alfa.*1 lavoro non partito/ })).toHaveAttribute("href", "/admin/aziende/a?tab=billing");
});

it("ordinando per perdita mostra quanto resta a noi", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa, beta]) }, "/admin/consumi?ordine=resta");
  const t = await tabella();
  expect(nomi(t)).toEqual(["Beta", "Alfa", "Totale"]);
  expect(within(t).getByRole("columnheader", { name: "Resta a noi" })).toBeInTheDocument();
  expect(celle(t, "Beta")[5]).toMatch(/^-4,00/);
  expect(resta({ ...schemaRiepilogo.parse(riepilogo([alfa])).righe[0], ai_portafoglio: 5 })).toBe(3);
});

it("l'avviso sull'uso interno tiene periodo e ordine", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([], { richieste: 1, errori: 0, costo: 5, costo_prima: 1, ultima: null }) }, "/admin/consumi?giorni=7&ordine=nome");
  fireEvent.click(await screen.findByRole("link", { name: /Costo salito/ }));
  expect(screen.getByTestId("url").textContent).toBe("?giorni=7&ordine=nome&cerca=Uso+interno");
});

const giorniAndamento = { dal: "2026-12-20T09:00:00Z", al: "2026-12-22T09:00:00Z", momenti: ["2026-12-19T23:00:00+00:00", "2026-12-20T23:00:00+00:00", "2026-12-21T23:00:00+00:00"], valori: [
  { company_id: "a", momento: "2026-12-19T23:00:00+00:00", costo: 2, portafoglio: 1, omaggio: 2, render: 0, email: 0 },
  { company_id: "b", momento: "2026-12-21T23:00:00+00:00", costo: 5, portafoglio: 1, omaggio: 0, render: 0, email: 0 },
  { company_id: null, momento: "2026-12-21T23:00:00+00:00", costo: 1, portafoglio: 9, omaggio: 9, render: 0, email: 0 },
] };

it("l'andamento riempie i giorni vuoti e non dà ai clienti l'uso interno", () => {
  const { righe } = schemaRiepilogo.parse(riepilogo([alfa, beta, { ...zero, company_id: null, azienda: "Interno" }]));
  const serie = serieAndamento(schemaAndamento.parse(giorniAndamento), righe);
  expect(serie.map((s) => s.costo)).toEqual([2, 0, 6]);
  expect(serie.map((s) => s.portafoglio)).toEqual([1, 0, 1]);
  expect(serieAndamento(schemaAndamento.parse(giorniAndamento), [righe[0]]).map((s) => s.costo)).toEqual([2, 0, 0]);
});

it("il grafico segue la ricerca e mostra i valori in tabella", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa, beta]), admin_consumi_andamento: giorniAndamento });
  fireEvent.click(await screen.findByRole("button", { name: "Mostra i dati" }));
  const nome = "Costo giorno per giorno";
  const giorni = nomi(await tabella(nome));
  expect(giorni[0]).toMatch(/^22 dic, fino alle 10:00/);
  expect(giorni[2]).toMatch(/^20 dic, dalle 10:00/);
  expect(screen.getByText(/Il più alto: 22 dic/)).toHaveTextContent("5,00");
  scegli("Cerca azienda", "alf");
  expect(screen.getByText(/Il più alto: 20 dic/)).toHaveTextContent("2,00");
});

it("se l'andamento non si legge la tabella resta", async () => {
  apri({ admin_consumi_riepilogo: riepilogo([alfa]), admin_consumi_andamento: null });
  expect(await screen.findByText(/Non riesco a leggere l’andamento/)).toBeInTheDocument();
  expect(nomi(await tabella())).toEqual(["Alfa", "Totale"]);
});

it("il costo comprende render ed email, ma non cambia quanto resta dell'AI", async () => {
  const gamma = { ...alfa, ai_costo: 0.5, render_costo: 6, email_costo: 0.5, render_costo_prima: 1 };
  const dati = riepilogo([gamma, beta]);
  apri({ admin_consumi_riepilogo: dati, admin_consumi_andamento: { ...giorniAndamento, valori: [
    { company_id: "a", momento: "2026-12-19T23:00:00+00:00", costo: 0.5, portafoglio: 0, omaggio: 0, render: 6, email: 0.5 },
  ] }, admin_consumi_dettaglio: { compiti: [], problemi: [] } });
  const t = await tabella();
  expect(nomi(t)).toEqual(["Alfa", "Beta", "Totale"]);
  expect(celle(t, "Alfa")[1]).toMatch(/^7,00/);
  expect(celle(t, "Alfa")[2]).toMatch(/^1,00/);
  expect(celle(t, "Totale")[1]).toMatch(/^12,00/);
  for (const voce of [/^AI 0,50/, /^Render, stima 6,00/, /^Email, stima 0,50/]) expect(await screen.findByText(voce)).toBeInTheDocument();
  expect(resta(schemaRiepilogo.parse(dati).righe[0])).toBe(0.5);
  expect(avvisi(schemaRiepilogo.parse(dati))[0].testo).toMatch(/^Costo salito da 1,00.* a 7,00/);
  fireEvent.click(screen.getByRole("button", { name: "Dettagli: Alfa" }));
  expect(screen.getByText("Costo render, stima").parentElement).toHaveTextContent("6,00");
});

const distyra = (extra = {}) => ({ quota: 10000, usati: 8093, prima: 8081, azzera: "2027-01-01T00:00:00+00:00", banche: [
  { id: "1", company_id: "a", azienda: "Alfa", banca: "Banca Uno", collegata: true, ultima: "2026-12-24T17:01:00Z", errore: null as string | null, usati: 12, giri: 2, falliti: 1, scaricati: 90, nuovi: 12, ultimi: [
    { id: "g1", quando: "2026-12-24T17:00:00Z", automatico: true, stato: "success", scaricati: 90, nuovi: 12, arricchiti: 12, errore: null as string | null },
    { id: "g2", quando: "2026-12-23T17:00:00Z", automatico: false, stato: "error", scaricati: null, nuovi: null, arricchiti: null, errore: "La banca non risponde" },
  ] },
  { id: "2", company_id: "b", azienda: "Beta", banca: "Banca Due", collegata: false, ultima: null, errore: null, usati: 0, giri: 0, falliti: 0, scaricati: null, nuovi: null, ultimi: [] },
], ...extra });

it("mostra la quota Distyra e il consumo di ogni banca, senza leggere le altre schede", async () => {
  apri({ admin_consumo_distyra: distyra() }, "/admin/consumi?vista=banche");
  const quota = await screen.findByRole("region", { name: "Quota Distyra" });
  expect(quota).toHaveTextContent("8.093 su 10.000 gratuiti · 80%");
  expect(quota).toHaveTextContent("Ne restano 1.907. Si azzera il 1 gennaio. 8.081 sono stati letti nel portale");
  expect(within(quota).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "80");
  const t = await tabella("Banche collegate");
  expect(celle(t, "Alfa").slice(0, 6)).toEqual(["Banca Uno", "12", "90", "12", "2", "1"]);
  expect(celle(t, "Beta").slice(0, 3)).toEqual(["Banca Due (scollegata)", "0", "—"]);
  fireEvent.click(screen.getByRole("button", { name: "Dettagli: Alfa, Banca Uno" }));
  expect(screen.getByText("90 scaricati · 12 nuovi · 12 arricchiti")).toBeInTheDocument();
  expect(screen.getByText("La banca non risponde")).toBeInTheDocument();
  scegli("Cerca azienda", "due");
  expect(nomi(t)).toEqual(["Beta"]);
  expect(screen.getByTestId("url")).toHaveTextContent("?vista=banche&cerca=due");
  expect(rpc.mock.calls.every(([nome]) => nome === "admin_consumo_distyra")).toBe(true);
});

it("a quota finita lo dice, e un errore non diventa zero consumo", async () => {
  apri({ admin_consumo_distyra: distyra({ usati: 10000, prima: 0, banche: [] }) }, "/admin/consumi?vista=banche");
  expect(await screen.findByRole("region", { name: "Quota Distyra" })).toHaveTextContent("Quota finita");
  expect(screen.getByText("Nessuna banca collegata.")).toBeInTheDocument();
  cleanup();
  apri({}, "/admin/consumi?vista=banche");
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile leggere il consumo Distyra.");
});

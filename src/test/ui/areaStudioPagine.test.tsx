import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountantClients from "@/pages/accountant/AccountantClients";
import AccountantDashboard from "@/pages/accountant/AccountantDashboard";
import AccountantClient from "@/pages/accountant/AccountantClient";
import AccountantClosings from "@/pages/accountant/AccountantClosings";
import AccountantDeadlines from "@/pages/accountant/AccountantDeadlines";
import AccountantOverview from "@/pages/accountant/AccountantOverview";
import { giornoIso } from "@/lib/periodoReport";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/hooks/useSEO", () => ({ useSEO: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantChangeRequests", () => ({ useMyChangeRequests: () => ({ data: [{ id: "r", company_id: "a", status: "pending", created_at: "2026-12-01T10:00:00Z" }, { id: "q", company_id: "b", status: "pending", created_at: "2026-12-02T10:00:00Z" }], isError: false, isPending: false }) }));
const deleghe = vi.hoisted(() => [{ company_id: "a", id: "d-a", status: "active", access_mode: "approval_required", company: { name: "Impresa Alfa", vat_number: "01", legal_city: "Forlì" } }, { company_id: "b", id: "d-b", status: "active", access_mode: "read_only", company: { name: "Impresa Beta" } }]);
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio" } }),
  useAccountantNotifications: () => ({ data: [] as { is_read: boolean }[], isError: false }),
  useAccountantCompanies: () => ({ data: deleghe, isPending: false, isError: false, refetch: vi.fn() }),
}));

const oggi = giornoIso(new Date());
const quadro = (company_id: string, scartate = 0) => ({ company_id, emesse: 1, emesse_imponibile: 100, emesse_iva: 22, emesse_imponibile_prec: 0, ricevute: 0, ricevute_imponibile: 0, ricevute_iva: 0, bozze: 0, scartate, da_contabilizzare: 0, possibili_doppioni: 0, incassi_scaduti: 0, pagamenti_scaduti: 0, iva_periodicita: "mensile", iva_regime: "ordinario" });
const chiusura = (company_id: string, c = {}): Record<string, unknown> => ({ company_id, emesse: 1, ricevute: 1, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0, iva_periodicita: null, iva_regime: null, lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0, stato: "aperta", controlli: [], nota: null, fotografia: null, chiusa_da: null, chiusa_il: null, revisione: 3, ...c });
const colleghi = (ruolo: string) => [{ user_id: "io", nome: "Anna", ruolo, sono_io: true }, { user_id: "luca", nome: "Luca", ruolo: "collaborator", sono_io: false }];
const chiamate = (nome: string) => finto.rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1]);

function apri(percorso: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[percorso]}><Routes>
    <Route path="/commercialista" element={<AccountantDashboard />} /><Route path="/commercialista/clienti" element={<AccountantClients />} /><Route path="/commercialista/quadro" element={<AccountantOverview />} /><Route path="/commercialista/clienti/:companyId" element={<AccountantClient />} />
    <Route path="/commercialista/scadenzario" element={<AccountantDeadlines />} /><Route path="/commercialista/chiusure" element={<AccountantClosings />} />
  </Routes></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  finto.risposte = {
    studio_colleghi: colleghi("owner"), studio_quadro_clienti: [quadro("a", 1), quadro("b")],
    studio_elenco_clienti: [{ company_id: "a", responsabile: "io", nota: "Nota interna", iva_periodicita: null, iva_regime: null }, { company_id: "b", responsabile: null, nota: null, iva_periodicita: null, iva_regime: null }],
    studio_scadenze: ["a", "b"].map((company_id): Record<string, unknown> => ({ origine: "studio", id: `s-${company_id}`, company_id, chiave: null, titolo: "Estratti conto", scadenza: oggi, stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null })),
    studio_chiusura_periodo: [chiusura("a", { bozze: 2 }), chiusura("b")], studio_cliente_scaduti: [{ id: "x", verso: "entrata", descrizione: "Fattura 41", scadenza: "2026-01-10", residuo: 50, quante: 80, totale: 4000 }], studio_cliente_andamento: [],
    studio_movimenti_da_riconciliare: [{ company_id: "b", da_lavorare: 4, con_proposta: 1, importo: 900, piu_vecchio: "2026-11-02" }],
    studio_revisione_controlli: [], studio_perimetro_clienti: [], studio_messaggi_cliente: [], studio_messaggi_da_leggere: [], studio_richieste_collegamento: [], studio_prese_in_carico: [],
  };
  finto.rpc.mockImplementation(async (nome: string) => { const r = finto.risposte[nome]; return r instanceof Error ? { data: null, error: r } : { data: r ?? 1, error: null }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("si segnano insieme solo le scadenze scelte e ancora visibili", async () => {
  apri("/commercialista/scadenzario");
  fireEvent.click(await screen.findByLabelText(/^Scegli tutti i clienti/));
  expect(screen.getByText("2 scelte")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Chi se ne occupa"), { target: { value: "io" } });
  expect(screen.getByText("1 scelta")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Segna fatte" }));
  await waitFor(() => expect(chiamate("studio_segna_scadenze")).toEqual([{ p_studio: "studio", p_voci: [{ id: "s-a" }], p_cambi: { stato: "fatto" } }]));
});

it("un lettore consulta lo scadenzario ma non trova comandi per cambiarlo", async () => {
  finto.risposte.studio_colleghi = colleghi("viewer");
  apri("/commercialista/scadenzario");
  expect(((await screen.findByLabelText("Stato: Estratti conto, Impresa Alfa")) as HTMLSelectElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Nuova attività" })).toBeNull();
  expect(screen.queryByLabelText(/^Scegli/)).toBeNull();
});

it("un'attività nuova si crea per più clienti e ripetuta", async () => {
  apri("/commercialista/scadenzario");
  await screen.findByRole("link", { name: "Impresa Alfa" });
  fireEvent.click(await screen.findByRole("button", { name: "Nuova attività" }));
  const finestra = within(await screen.findByRole("dialog"));
  fireEvent.change(finestra.getByLabelText("Cosa fare"), { target: { value: "Inventario" } });
  fireEvent.change(finestra.getByLabelText("Quante volte"), { target: { value: "3" } });
  fireEvent.click(finestra.getByRole("button", { name: "Scegli tutti" }));
  fireEvent.click(finestra.getByRole("button", { name: "Aggiungi 6 attività" }));
  await waitFor(() => expect(chiamate("studio_crea_attivita")[0]).toMatchObject({ p_aziende: ["a", "b"], p_titolo: "Inventario", p_volte: 3, p_ogni_mesi: 1, p_assegnata_a: null }));
});

it("con cose aperte la revisione si chiude solo scrivendo il motivo", async () => {
  apri("/commercialista/chiusure?periodo=2026-11");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  fireEvent.click(alfa.getByRole("button", { name: "Dettaglio di Impresa Alfa" }));
  const chiudi = (await alfa.findByRole("button", { name: "Chiudi la revisione" })) as HTMLButtonElement;
  expect(chiudi.disabled).toBe(true);
  expect(alfa.getAllByRole("link", { name: "2 fatture in bozza" })[0].getAttribute("href")).toContain("/azienda/documenti?stato=bozza&");
  fireEvent.change(alfa.getByLabelText(/Nota della revisione/), { target: { value: "Bozze di prova" } });
  expect(chiudi.disabled).toBe(false);
  fireEvent.click(chiudi);
  await waitFor(() => expect(chiamate("studio_salva_chiusura")[0]).toMatchObject({ p_azienda: "a", p_dal: "2026-11-01", p_al: "2026-11-30", p_stato: "chiusa", p_revisione: 3, p_nota: "Bozze di prova" }));
});

it("revisione: chi segue il cliente verifica un controllo; lo stato, la persona e la versione vanno al server", async () => {
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  fireEvent.change(await alfa.findByLabelText("Stato di Banca per Impresa Alfa"), { target: { value: "verificato" } });
  fireEvent.change(alfa.getByLabelText("Chi segue Banca per Impresa Alfa"), { target: { value: "io" } });
  fireEvent.click(alfa.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamate("studio_salva_controllo")[0]).toEqual({ p_studio: "studio", p_azienda: "a", p_dal: "2026-11-01", p_al: "2026-11-30", p_controllo: "banca", p_stato: "verificato", p_assegnato: "io", p_motivo: "", p_revisione: 0 }));
});

it("revisione: un collaboratore che non segue il cliente non verifica, e «da verificare» va a chi lo segue", async () => {
  finto.risposte.studio_colleghi = colleghi("collaborator");
  (finto.risposte.studio_elenco_clienti as Record<string, unknown>[])[0].responsabile = "luca";
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  const stato = await alfa.findByLabelText("Stato di Documenti del periodo per Impresa Alfa");
  expect((within(stato).getByRole("option", { name: /^Verificato/ }) as HTMLOptionElement).disabled).toBe(true);
  fireEvent.change(stato, { target: { value: "da_verificare" } });
  expect(alfa.getByText("Lo verifica Luca.")).toBeTruthy();
  fireEvent.click(alfa.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamate("studio_salva_controllo")[0]).toMatchObject({ p_controllo: "documenti_ricevuti", p_stato: "da_verificare", p_assegnato: "luca" }));
});

it("revisione: un controllo verificato che cambia dopo si riapre con la causa e si ritrova col filtro", async () => {
  finto.risposte.studio_revisione_controlli = [{ company_id: "a", controllo: "documenti_ricevuti", stato: "verificato", assegnato_a: null, motivo: null, verificato_da: "Anna", verificato_il: "2026-12-03T10:00:00Z",
    fonti: { emesse: 0, ricevute: 1, scartate: 0, bozze: 2, senza_importi: 0, possibili_doppioni: 0 }, sollecitato_il: null, revisione: 2, aggiornato_da: "Anna", aggiornato_il: "2026-12-03T10:00:00Z" }];
  apri("/commercialista/chiusure?periodo=2026-11");
  await screen.findByRole("heading", { name: "Impresa Alfa" });
  fireEvent.change(screen.getByLabelText("Controlli"), { target: { value: "riaperti" } });
  expect(screen.queryByRole("heading", { name: "Impresa Beta" })).toBeNull();
  const alfa = within(screen.getByRole("heading", { name: "Impresa Alfa" }).closest("li")!);
  expect(alfa.getByRole("button", { name: "Documenti del periodo: riaperto" })).toBeTruthy();
  fireEvent.click(alfa.getByRole("button", { name: "Dettaglio di Impresa Alfa" }));
  expect(alfa.getByText("Cambiato dopo la verifica del 03/12/2026: fatture emesse 0 → 1")).toBeTruthy();
});

it("revisione: un solo sollecito per impresa con ciò che si aspetta, segnato quando lo studio lo manda", async () => {
  const attesa = (controllo: string, motivo: string | null): Record<string, unknown> => ({ company_id: "a", controllo, stato: "attesa_impresa", assegnato_a: null, motivo, verificato_da: null, verificato_il: null, fonti: null, sollecitato_il: null, revisione: 1, aggiornato_da: null, aggiornato_il: null });
  finto.risposte.studio_revisione_controlli = [attesa("documenti_ricevuti", null), attesa("f24", "Manca la delega F24 firmata")];
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  fireEvent.click(await alfa.findByRole("button", { name: "Sollecito all’impresa" }));
  expect((alfa.getByLabelText("Sollecito per Impresa Alfa") as HTMLTextAreaElement).value).toBe([
    "Buongiorno, per completare la revisione di novembre 2026 di Impresa Alfa ci servono ancora:",
    "- Documenti del periodo: 2 fatture in bozza", "- Scadenze e F24: Manca la delega F24 firmata", "", "Grazie."].join("\n"));
  fireEvent.click(alfa.getByRole("button", { name: "Segna come inviato" }));
  await waitFor(() => expect(chiamate("studio_revisione_sollecitata")).toEqual([{ p_studio: "studio", p_azienda: "a", p_dal: "2026-11-01", p_al: "2026-11-30" }]));
});

it("revisione: il sollecito parte come messaggio all'impresa, e lo stesso testo non letto non si rimanda", async () => {
  const attesa: Record<string, unknown> = { company_id: "a", controllo: "f24", stato: "attesa_impresa", assegnato_a: null, motivo: "Manca la delega F24 firmata", verificato_da: null, verificato_il: null, fonti: null, sollecitato_il: null, revisione: 1, aggiornato_da: null, aggiornato_il: null };
  finto.risposte.studio_revisione_controlli = [attesa];
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  fireEvent.click(await alfa.findByRole("button", { name: "Sollecito all’impresa" }));
  const testo = (alfa.getByLabelText("Sollecito per Impresa Alfa") as HTMLTextAreaElement).value;
  fireEvent.click(await alfa.findByRole("button", { name: "Manda all’impresa" }));
  await waitFor(() => expect(chiamate("studio_revisione_sollecitata")).toHaveLength(1));
  expect(chiamate("studio_scrivi_messaggio")).toEqual([{ p_studio: "studio", p_azienda: "a", p_testo: testo }]);
  cleanup();
  finto.risposte.studio_messaggi_cliente = [{ id: "m9", da_studio: true, autore: "Anna", mio: true, testo, creato_il: "2026-12-10T09:00:00Z", letto_il: null }];
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const ancora = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  fireEvent.click(await ancora.findByRole("button", { name: "Sollecito all’impresa" }));
  expect(((await ancora.findByRole("button", { name: "Manda all’impresa" })) as HTMLButtonElement).disabled).toBe(true);
  expect(ancora.getByText("Già mandato il 10/12/2026 e non ancora letto: non lo rimando.")).toBeTruthy();
});

it("perimetro: il titolare toglie un controllo dall'incarico col motivo, e la revisione lo conta come non applicabile", async () => {
  apri("/commercialista/clienti/a");
  const incarico = within(await screen.findByRole("list", { name: "Controlli dell’incarico" }));
  fireEvent.click(incarico.getByRole("checkbox", { name: /Banca/ }));
  const togli = incarico.getByRole("button", { name: "Togli" }) as HTMLButtonElement;
  expect(togli.disabled).toBe(true);
  fireEvent.change(incarico.getByLabelText("Perché Banca non fa parte dell’incarico"), { target: { value: "Nessun conto aziendale" } });
  fireEvent.click(togli);
  await waitFor(() => expect(chiamate("studio_perimetro_cliente")).toEqual([{ p_studio: "studio", p_azienda: "a", p_controllo: "banca", p_escluso: true, p_motivo: "Nessun conto aziendale" }]));
  cleanup();

  finto.risposte.studio_perimetro_clienti = [{ company_id: "a", controllo: "banca", motivo: "Nessun conto aziendale", deciso_da: "Anna", deciso_il: "2026-12-01T10:00:00Z" }];
  apri("/commercialista/chiusure?periodo=2026-11&cliente=a");
  const alfa = within((await screen.findByRole("heading", { name: "Impresa Alfa" })).closest("li")!);
  expect(await alfa.findByText(/Fuori incarico: Nessun conto aziendale · deciso da Anna il 01\/12\/2026/)).toBeTruthy();
  expect((alfa.getByLabelText("Stato di Banca per Impresa Alfa") as HTMLSelectElement).value).toBe("non_applicabile");
});

it("perimetro: chi non è titolare né amministratore lo legge ma non lo cambia", async () => {
  finto.risposte.studio_colleghi = colleghi("collaborator");
  finto.risposte.studio_perimetro_clienti = [{ company_id: "a", controllo: "f24", motivo: "Niente dipendenti", deciso_da: "Anna", deciso_il: null }];
  apri("/commercialista/clienti/a");
  const incarico = within(await screen.findByRole("list", { name: "Controlli dell’incarico" }));
  expect((incarico.getByRole("checkbox", { name: /Scadenze e F24/ }) as HTMLInputElement)).toMatchObject({ checked: false, disabled: true });
  expect(incarico.getByText("Fuori incarico: Niente dipendenti")).toBeTruthy();
});

it("chiusure: chi è pronto si chiude dalla riga, i gruppi filtrano e le frecce cambiano periodo", async () => {
  finto.risposte.studio_chiusura_periodo = [chiusura("a", { bozze: 2 }), chiusura("b", { controlli: ["documenti_ricevuti", "banca", "registri_iva", "prima_nota", "f24"] })];
  apri("/commercialista/chiusure?periodo=2026-10");
  await screen.findByRole("heading", { name: "Impresa Alfa" });
  fireEvent.click(screen.getByRole("button", { name: "Pronte 1" }));
  expect(screen.queryByRole("heading", { name: "Impresa Alfa" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: /^Chiudi / }));
  await waitFor(() => expect(chiamate("studio_salva_chiusura")[0]).toMatchObject({ p_azienda: "b", p_dal: "2026-10-01", p_stato: "chiusa" }));
  fireEvent.click(screen.getByRole("button", { name: "Vai a Settembre 2026" }));
  await waitFor(() => expect(chiamate("studio_chiusura_periodo").at(-1)).toMatchObject({ p_dal: "2026-09-01", p_al: "2026-09-30" }));
});

it("la scheda mostra solo le cose di quel cliente e dice quando l'elenco è tagliato", async () => {
  apri("/commercialista/clienti/a");
  expect(await screen.findByRole("heading", { level: 1, name: "Impresa Alfa" })).toBeTruthy();
  expect(await screen.findByText(/^1 in attesa/)).toBeTruthy();
  expect(await screen.findByText(/più vecchi. su 80/)).toBeTruthy();
  expect(await screen.findByRole("link", { name: /fattura scartata dallo SdI/ })).toBeTruthy();
  expect(((await screen.findByRole("textbox", { name: "Nota interna dello studio" })) as HTMLTextAreaElement).value).toBe("Nota interna");
});

it("senza delega attiva la scheda non chiede i dati dell'azienda", async () => {
  apri("/commercialista/clienti/estranea");
  expect(await screen.findByText(/non ha una delega attiva/)).toBeTruthy();
  expect(chiamate("studio_cliente_andamento")).toEqual([]);
  expect(chiamate("studio_cliente_scaduti")).toEqual([]);
});

it("l'elenco clienti assegna in blocco solo quelli che si vedono", async () => {
  apri("/commercialista/clienti?chi=nessuno");
  expect(((await screen.findByLabelText(/^Chi segue /)) as HTMLSelectElement).value).toBe("");
  expect(screen.queryByRole("heading", { name: "Impresa Alfa" })).toBeNull();
  fireEvent.click(screen.getByLabelText("Scegli tutti"));
  fireEvent.change(screen.getByLabelText("Assegna i clienti scelti"), { target: { value: "luca" } });
  await waitFor(() => expect(chiamate("studio_assegna_clienti")).toEqual([{ p_studio: "studio", p_aziende: ["b"], p_responsabile: "luca" }]));
});

it("numeri ed elenco reggono se le assegnazioni non ci sono", async () => {
  for (const k of ["studio_colleghi", "studio_elenco_clienti"]) finto.risposte[k] = Object.assign(new Error("x"), { code: "42501" });
  apri("/commercialista/quadro?chi=nessuno");
  expect(await screen.findByRole("link", { name: "Impresa Alfa" })).toBeTruthy();
  expect(screen.queryByLabelText("Chi se ne occupa")).toBeNull();
  cleanup();
  apri("/commercialista/clienti?chi=nessuno");
  expect(await screen.findByRole("heading", { name: "Impresa Alfa" })).toBeTruthy();
  expect(screen.queryByLabelText("Scegli tutti")).toBeNull();
});

it("il cruscotto mostra un trattino, non zero, quando una lettura non risponde", async () => {
  finto.risposte.studio_quadro_clienti = Object.assign(new Error("x"), { code: "42501" });
  apri("/commercialista");
  // «Oggi»: le scadenze si leggono, i documenti no. Il loro numero è un trattino e l'elenco lo dice.
  expect(await screen.findByRole("button", { name: /^— ?aziende ?Documenti da verificare · non letto$/ })).toBeTruthy();
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere «Documenti da verificare»: l’elenco qui sotto è senza.");
  expect(screen.getByRole("button", { name: /^\d+ ?aziend[ae] ?Attività scadute/ })).toBeTruthy();
});

it("dall'elenco si cambia chi segue un solo cliente, senza toccare gli altri", async () => {
  apri("/commercialista/clienti");
  const chi = (await screen.findByLabelText("Chi segue Impresa Alfa")) as HTMLSelectElement;
  expect(chi.value).toBe("io");
  fireEvent.change(chi, { target: { value: "luca" } });
  await waitFor(() => expect(chiamate("studio_assegna_clienti")).toEqual([{ p_studio: "studio", p_aziende: ["a"], p_responsabile: "luca" }]));
});

it("lo scadenzario separa il ritardo da ciò che arriva e i gruppi filtrano", async () => {
  const ieri = new Date(); ieri.setDate(ieri.getDate() - 1);
  (finto.risposte.studio_scadenze as Record<string, unknown>[])[0].scadenza = giornoIso(ieri);
  apri("/commercialista/scadenzario");
  expect(await screen.findByRole("heading", { level: 2, name: "In ritardo" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "Oggi" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "In ritardo 1" }));
  expect(screen.queryByRole("heading", { level: 2, name: "Oggi" })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Impresa Alfa" })).toHaveLength(1);
});

it("portafoglio: le viste filtrano, gli importi sono a richiesta, una lettura mancata dice «—»", async () => {
  apri("/commercialista/clienti?vista=mie");
  expect(await screen.findByRole("button", { name: "In carico a me 1", pressed: true })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Impresa Alfa" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Impresa Beta" })).toBeNull();
  // Alfa: bozze nel mese, una scadenza oggi, una scartata nei documenti.
  expect(await screen.findByRole("link", { name: /^Da lavorare/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /fattura scartata dallo SdI/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Estratti conto/ }).getAttribute("href")).toBe("/commercialista/scadenzario?cliente=a");
  expect(screen.queryByText("Vendite anno")).toBeNull();
  cleanup();

  finto.risposte.studio_chiusura_periodo = Object.assign(new Error("x"), { code: "42501" });
  apri("/commercialista/clienti?importi=1");
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere «chiusura del mese»");
  expect(screen.getByRole("button", { name: "Pronte per il controllo —" })).toBeTruthy();
  expect(screen.getAllByText("Vendite anno").length).toBeGreaterThan(0);
  expect(await screen.findAllByText(/^100\s€$/)).toHaveLength(2);
});

it("«Oggi»: i movimenti bancari da lavorare aprono la riconciliazione; senza la funzione la categoria non c'è", async () => {
  apri("/commercialista");
  const bottone = await screen.findByRole("button", { name: /^1 ?azienda ?Movimenti da riconciliare · 4 operazioni$/ });
  fireEvent.click(bottone);
  const azione = await screen.findAllByRole("link", { name: "Controlla le proposte" });
  expect(new URL(azione[0].getAttribute("href")!, "http://x").searchParams.get("commercialistaCompany")).toBe("b");
  expect(azione[0].getAttribute("href")).toContain("/azienda/tesoreria?tab=riconciliazione");
  expect(screen.getAllByText("4 movimenti da riconciliare (1 con una proposta pronta) · il più vecchio del 02/11/2026").length).toBeGreaterThan(0);
  cleanup();

  finto.risposte.studio_movimenti_da_riconciliare = Object.assign(new Error("x"), { code: "PGRST202" });
  apri("/commercialista");
  expect(await screen.findByRole("button", { name: /Attività scadute/ })).toBeTruthy();
  // La lettura si ritenta una volta, poi la categoria sparisce: nessun «—» fisso, nessun allarme.
  await waitFor(() => expect(screen.queryByRole("button", { name: /Movimenti da riconciliare/ })).toBeNull(), { timeout: 4000 });
  expect(screen.queryByRole("alert")).toBeNull();
});

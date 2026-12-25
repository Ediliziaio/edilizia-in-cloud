import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
const state = vi.hoisted(() => ({ readOnly: true, canViewCosts: false, canViewOrders: false, canViewBilling: true, data: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-test" }, effectiveCompany: { id: "company-test" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: state.readOnly, canViewManutenzione: true, canEditTickets: true, canViewCosts: state.canViewCosts, canViewOrders: state.canViewOrders, canViewBilling: state.canViewBilling, onlyAssigned: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: state.data[String(queryKey[0])] ?? [] as unknown[], isLoading: false, isError: false }), useQueryClient: () => ({ invalidateQueries: vi.fn() }), useMutation: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/components/manutenzione/NuovoImpiantoWizard", () => ({ NuovoImpiantoWizard: (): null => null }));
vi.mock("@/components/interventi/NuovoInterventoDialog", () => ({ NuovoInterventoDialog: (): null => null }));
vi.mock("@/components/contacts/QuickContactSendDialog", () => ({ QuickContactSendDialog: (): null => null }));
vi.mock("@/components/tickets/RapportiniIntervento", () => ({ RapportiniIntervento: (): null => null }));
vi.mock("@/components/tickets/CreaFatturaAssistenzaDialog", () => ({ CreaFatturaAssistenzaDialog: (): null => null }));
vi.mock("@/components/tickets/ArticoliAssistenza", () => ({ ArticoliAssistenza: ({ ticketId }: { ticketId: string }) => <div>Articoli {ticketId}</div> }));
vi.mock("@/components/tickets/BolleAssistenza", () => ({ BolleAssistenza: ({ ticketId }: { ticketId: string }) => <div>DDT {ticketId}</div> }));
vi.mock("@/components/tickets/FattureCanoneManutenzione", () => ({ FattureCanoneManutenzione: () => <div>Fatture canone collegate</div> }));
vi.mock("@/pages/azienda/TicketDetail", () => ({ SchedaTicket: ({ id, onTorna }: { id: string; onTorna: () => void }) => <div><span>Operatività {id}</span><span data-testid="url-intervento">{useLocation().search}</span><button onClick={onTorna}>Indietro scheda</button></div> }));
import ManutenzioneList from "@/pages/azienda/ManutenzioneList";
import ImpiantoDetail from "@/pages/azienda/ImpiantoDetail";
import { ManutenzionePipeline, type ImpiantoStato } from "@/components/manutenzione/ManutenzionePipeline";
beforeEach(() => {
  state.readOnly = true;
  state.canViewCosts = false;
  state.canViewOrders = false;
  state.canViewBilling = true;
  state.data = {
    "commesse-generali-impostazioni": { modelli: [], commessaCliente: true, configurata: false },
    impianto: { id: "impianto-test", tipo_impianto: "infissi", marca: "Marca test", modello: "Modello test", attivo: true, data_installazione: "2025-01-01", customer: { id: "cliente-test", first_name: "Cliente", last_name: "test" } },
    "contratto-impianto": { comune: null, suo: { id: "contratto-test", nome_contratto: "Contratto test", stato: "attivo", importo_canone: 100, tipo_fatturazione: "annuale", data_inizio: "2025-01-01", rinnovo_automatico: false } },
    "piani-impianto": [{ id: "piano-test", titolo: "Piano test", frequenza_tipo: "annuale", prossima_scadenza: "2030-01-01" }],
  };
});
afterEach(cleanup);
it("la sola lettura disabilita la creazione dalla lista senza bloccare i filtri", () => {
  render(<MemoryRouter><ManutenzioneList /></MemoryRouter>);
  expect(screen.getByRole("button", { name: /^Nuov/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Manutenzioni/ })).toBeEnabled();
});
it("chi può scrivere mantiene il comando nuovo impianto", () => {
  state.readOnly = false;
  render(<MemoryRouter><ManutenzioneList /></MemoryRouter>);
  expect(screen.getByRole("button", { name: /^Nuov/ })).toBeEnabled();
});
it("in scheda blocca modifica, archiviazione, fatturazione e visite", () => {
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  // Panoramica (la scheda che si apre per prima)
  for (const name of ["Modifica manutenzione", "Archivia manutenzione", "Fattura canone", "Segna la visita fatta", "Esegui"]) {
    expect(screen.getByRole("button", { name })).toBeDisabled();
  }
  // Lavoro: i comandi degli interventi stanno nella loro scheda
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Lavoro" }), { button: 0, ctrlKey: false });
  expect(screen.getByRole("button", { name: "Nuovo intervento" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Torna alle manutenzioni" })).toBeEnabled();
});
it("il Kanban in sola lettura conserva l’apertura ma blocca Pianifica e Completa", () => {
  const item: ImpiantoStato = { id: "i1", tipo_impianto: "infissi", marca: null, modello: null, garanzia_scadenza: null, data_installazione: null, customer: null, stato: "in_regola", codice: "MAN-0001", prossimaScadenza: "2030-01-01", prossimoPianoId: "p1", contrattoNome: null, tecnicoId: null, tecnicoNome: null, priorita: "bassa" };
  const open = vi.fn();
  render(<ManutenzionePipeline impianti={[item]} onOpen={open} onPianifica={vi.fn()} onCompleta={vi.fn()} solaLettura />);
  expect(screen.getByRole("button", { name: "Pianifica" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Completa" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /infissi/ }));
  expect(open).toHaveBeenCalledExactlyOnceWith("i1");
});

it("fuori dalla sola lettura mantiene i comandi della scheda manutenzione", () => {
  state.readOnly = false;
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  for (const name of ["Modifica manutenzione", "Archivia manutenzione", "Fattura canone", "Segna la visita fatta", "Esegui"]) {
    expect(screen.getByRole("button", { name })).toBeEnabled();
  }
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Lavoro" }), { button: 0, ctrlKey: false });
  expect(screen.getByRole("button", { name: "Nuovo intervento" })).toBeEnabled();
});

it("separa interventi, visite e rapportini nella stessa navigazione del lavoro", () => {
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=lavoro"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByText("Nessun intervento registrato.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Visite" }));
  expect(screen.getByText("Nessuna visita registrata.")).toBeVisible();
  expect(screen.getByText("Nessun intervento registrato.")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Rapportini" }));
  expect(screen.getByRole("button", { name: "Rapportini" })).toHaveAttribute("aria-pressed", "true");
});

it("apre la scheda operativa dell'intervento collegato e torna alla manutenzione", async () => {
  state.data["interventi-impianto"] = [{ id: "intervento-test", subject: "Visita impianto", status: "aperto", created_at: "2026-11-30T10:00:00Z" }];
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=lavoro"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /Visita impianto/ }));
  expect(await screen.findByText("Operatività intervento-test")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Torna alla manutenzione" }));
  expect(screen.getByRole("button", { name: /Visita impianto/ })).toBeVisible();
});

it("non apre un intervento non collegato alla manutenzione", () => {
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?intervento_manutenzione=altro"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByText(/Intervento non disponibile/)).toBeVisible();
});

it("mostra le attività ancora aperte degli interventi e le apre nel contesto corretto", async () => {
  state.data["interventi-impianto"] = [{ id: "intervento-test", subject: "Visita impianto", status: "aperto", created_at: "2026-11-30T10:00:00Z" }];
  state.data["attivita-manutenzione"] = [{ id: "task-1", ticket_id: "intervento-test", title: "Ordinare ricambio", status: "da_fare" }, { id: "task-2", ticket_id: "intervento-test", title: "Controllo fatto", status: "completata" }];
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByRole("button", { name: /Attività da fare/ })).toHaveTextContent("1");
  fireEvent.click(screen.getByRole("button", { name: /Attività da fare/ }));
  fireEvent.click(screen.getByRole("button", { name: /Ordinare ricambio/ }));
  expect(await screen.findByText("Operatività intervento-test")).toBeVisible();
});

it("separa i costi dall'economia e non presenta il canone come incassato", () => {
  state.canViewCosts = true;
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByRole("tab", { name: "Costi" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Economia" })).toBeInTheDocument();
  expect(screen.getByText(/non equivale all'incassato/)).toBeVisible();
});

it("mostra i DDT dell'intervento selezionato nella manutenzione", async () => {
  state.canViewOrders = true;
  state.data["interventi-impianto"] = [{ id: "intervento-test", subject: "Visita impianto", status: "aperto", created_at: "2026-11-30T10:00:00Z" }];
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=materiali"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Bolle e DDT" }));
  expect(await screen.findByText("DDT intervento-test")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Intervento" })).toHaveValue("intervento-test");
  expect(screen.getByRole("button", { name: "Bolle e DDT" })).toHaveAttribute("aria-current", "page");
});

it("non mostra la descrizione sotto le schede dei materiali", () => {
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=materiali"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByRole("button", { name: "Articoli e misure" })).toBeVisible();
  expect(screen.queryByText("Articoli, misure e materiali dichiarati negli interventi.")).not.toBeInTheDocument();
});

it("non attribuisce i materiali a un intervento casuale quando ce ne sono più di uno", async () => {
  state.data["interventi-impianto"] = [
    { id: "i1", subject: "Prima visita", status: "aperto", created_at: "2026-11-30T10:00:00Z" },
    { id: "i2", subject: "Seconda visita", status: "aperto", created_at: "2026-11-30T10:00:00Z" },
  ];
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=materiali"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  const scelta = screen.getByRole("combobox", { name: "Intervento" });
  expect(scelta).toHaveValue("");
  expect(screen.queryByText("Articoli i1")).not.toBeInTheDocument();
  fireEvent.change(scelta, { target: { value: "i2" } });
  expect(await screen.findByText("Articoli i2")).toBeVisible();
  expect(screen.queryByText("Articoli i1")).not.toBeInTheDocument();
});

it("separa le visite programmate da quelle registrate", () => {
  state.data["interventi-impianto"] = [{ id: "intervento-test", subject: "Visita programmata", status: "aperto", created_at: "2026-11-30T10:00:00Z", data_intervento_prevista: "2026-12-10T10:00:00Z" }];
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=lavoro&vista_lavoro=visite"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByRole("button", { name: /Visita programmata/ })).toBeVisible();
  expect(screen.getByText("Nessuna visita registrata.")).toBeVisible();
});

it("mostra il riepilogo dei costi solo in Costi e gli incassi in Economia", () => {
  state.canViewCosts = true;
  render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=costi"]}><Routes><Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} /></Routes></MemoryRouter>);
  expect(screen.getByText("Costi indicati per intervento")).toBeVisible();
  expect(screen.queryByText("Segnato come incassato")).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Economia" }), { button: 0, ctrlKey: false });
  expect(screen.getByText("Segnato come incassato")).toBeVisible();
  expect(screen.queryByText("Costi indicati per intervento")).not.toBeInTheDocument();
});

it("una manutenzione che sta nelle commesse si apre lì, e chi non vede le commesse resta sulla scheda", () => {
  const pagina = () => render(<MemoryRouter initialEntries={["/azienda/manutenzione/impianto/impianto-test?scheda=lavoro"]}><Routes>
    <Route path="/azienda/manutenzione/impianto/:id" element={<ImpiantoDetail />} />
    <Route path="/azienda/ordini/:id" element={<p>Sottocommessa aperta</p>} />
  </Routes></MemoryRouter>);
  state.canViewOrders = true;
  Object.assign(state.data.impianto as object, { commessa_manutenzione_id: "sotto" });
  state.data["scheda-della-commessa"] = "sotto";
  pagina();
  expect(screen.getByText("Sottocommessa aperta")).toBeInTheDocument();
  cleanup();
  // Nel cestino, o senza il permesso di vederla: la lettura torna vuota e la scheda resta.
  state.data["scheda-della-commessa"] = "";
  pagina();
  expect(screen.queryByText("Sottocommessa aperta")).toBeNull();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("infissi");
});

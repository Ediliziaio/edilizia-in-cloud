import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ScegliLavoroDocumento } from "@/components/orders/ScegliLavoroDocumento";
import { ScriviRendicontoScegliCommessa } from "@/components/orders/ScriviRendicontoScegliCommessa";
import { ScriviRapportiniScegliCommessa } from "@/components/orders/ScriviRapportiniScegliCommessa";

const m = vi.hoisted(() => ({
  rpc: vi.fn(), continua: vi.fn(), chiudi: vi.fn(), errore: vi.fn(),
  limiti: { canCreateOrder: true, isLoading: false },
  permessi: { canEditOrders: true, canEditCustomers: true, canViewTickets: true, canEditTickets: true, canViewCosts: true, canViewManutenzione: true },
  creaIntervento: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => m.limiti }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: [{ id: "cliente1", first_name: "Mario", last_name: "Rossi" }] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => m.rpc(...args) } }));
vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => m.errore(...args), success: vi.fn() } }));
vi.mock("@/components/orders/CommessaCombobox", () => ({ CommessaCombobox: ({ onChange }: { onChange: (id: string) => void }) => <button onClick={() => onChange("commessa1")}>Scegli commessa1</button> }));
vi.mock("@/components/orders/ClienteCombobox", () => ({ ClienteCombobox: ({ clienti, value, onChange }: { clienti: { id: string; first_name: string }[]; value: string; onChange: (id: string) => void }) => <select aria-label="Committente" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Scegli</option>{clienti.map((c) => <option key={c.id} value={c.id}>{c.first_name}</option>)}</select> }));
vi.mock("@/components/orders/CreateCustomerDialog", () => ({ CreateCustomerDialog: ({ onCustomerCreated, defaultCreatePortalAccount }: { onCustomerCreated: (id: string, nome: string) => void; defaultCreatePortalAccount: boolean }) => <div role="dialog" aria-label="Nuovo cliente"><span>{defaultCreatePortalAccount ? "con portale" : "solo anagrafica"}</span><button onClick={() => onCustomerCreated("nuovo1", "Nuovo committente")}>Salva cliente</button></div> }));
vi.mock("@/components/orders/AssistenzaCombobox", () => ({ AssistenzaCombobox: ({ onChange, impiantoId }: { onChange: (a: object) => void; impiantoId?: string }) => impiantoId
  ? <button onClick={() => onChange({ id: "ticket-manutenzione", subject: "Visita periodica", order_id: null, impianto_id: impiantoId })}>Intervento di {impiantoId}</button>
  : <><button onClick={() => onChange({ id: "ticket1", subject: "Guasto", order_id: null })}>Scegli assistenza autonoma</button><button onClick={() => onChange({ id: "ticket2", subject: "Manutenzione", order_id: "commessa2" })}>Scegli assistenza collegata</button></> }));
vi.mock("@/components/orders/ManutenzioneCombobox", () => ({ ManutenzioneCombobox: ({ onChange }: { onChange: (a: object) => void }) => <>{["im1", "im2"].map((id) => <button key={id} onClick={() => onChange({ id, customer_id: "cliente1", attivo: true })}>Manutenzione {id}</button>)}</> }));
vi.mock("@/lib/orders/interventoDocumento", async (originale) => ({ ...await originale<object>(), creaInterventoDocumento: (...args: unknown[]) => m.creaIntervento(...args) }));
vi.mock("@/components/orders/RendicontoGiornalieroEditor", () => ({ RendicontoGiornalieroEditor: ({ orderId }: { orderId: string }) => <div>Editor rendiconto {orderId}</div> }));
vi.mock("@/components/orders/RapportiniUfficio", () => ({ RapportiniUfficio: (): null => null }));
vi.mock("@/components/tickets/RendicontoAssistenza", () => ({ RendicontoAssistenza: ({ ticketId, giornoIniziale, onPendingChange }: { ticketId: string; giornoIniziale: string; onPendingChange?: (v: boolean) => void }) => <><div>Editor assistenza {ticketId} {giornoIniziale}</div><button onClick={() => onPendingChange?.(true)}>Avvia salvataggio simulato</button><button onClick={() => onPendingChange?.(false)}>Completa salvataggio simulato</button></> }));

beforeEach(() => {
  vi.clearAllMocks(); m.continua.mockResolvedValue(undefined);
  m.rpc.mockResolvedValue({ data: { id: "nuova-commessa" }, error: null });
  m.limiti.canCreateOrder = true; m.permessi.canEditCustomers = true; m.permessi.canEditTickets = true;
  m.permessi.canViewManutenzione = true;
  m.creaIntervento.mockResolvedValue({ id: "ticket-nuovo", subject: "Visita periodica", order_id: null, impianto_id: "im1" });
});
afterEach(cleanup);
const draw = (child: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{child}</QueryClientProvider></MemoryRouter>);
const scelta = (trasporti = false) => draw(<ScegliLavoroDocumento open titolo="Scrivi documento" onOpenChange={m.chiudi} onContinua={m.continua} trasporti={trasporti} rendiconto><span>Tipo documento</span></ScegliLavoroDocumento>);
const nuovo = () => {
  fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro" }));
  fireEvent.change(screen.getByLabelText("Committente"), { target: { value: "cliente1" } });
  fireEvent.change(screen.getByLabelText("Lavoro da eseguire o eseguito"), { target: { value: "Riparazione urgente" } });
  fireEvent.change(screen.getByLabelText("Giorno"), { target: { value: "2026-12-03" } });
};

it("apre una commessa esistente senza crearne un'altra", async () => {
  scelta(); expect(screen.getByRole("button", { name: "Continua" })).toBeDisabled();
  fireEvent.click(screen.getByText("Scegli commessa1")); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledWith(expect.objectContaining({ tipo: "commessa", orderId: "commessa1" })));
  expect(m.rpc).not.toHaveBeenCalled();
});
it("crea il lavoro del cliente scelto e apre il documento sullo stesso id", async () => {
  scelta(); nuovo(); fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledWith({ tipo: "commessa", orderId: "nuova-commessa", giorno: "2026-12-03" }));
  expect(m.rpc).toHaveBeenCalledWith("create_order_atomic", expect.objectContaining({ p_order_data: expect.objectContaining({ company_id: "azienda1", customer_id: "cliente1", description: "Riparazione urgente", work_start_date: "2026-12-03", creation_request_id: expect.any(String) }), p_items: [], p_installments: [] }));
});
it("crea il cliente inline e lo mantiene selezionato anche prima del refetch", async () => {
  scelta(); fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro" })); fireEvent.click(screen.getByRole("button", { name: "Nuovo cliente" }));
  expect(screen.getByText("solo anagrafica")).toBeVisible(); fireEvent.click(screen.getByText("Salva cliente"));
  expect(screen.getByLabelText("Committente")).toHaveValue("nuovo1");
  fireEvent.change(screen.getByLabelText("Lavoro da eseguire o eseguito"), { target: { value: "Sopralluogo urgente" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("create_order_atomic", expect.objectContaining({ p_order_data: expect.objectContaining({ customer_id: "nuovo1" }) })));
});
it("dopo una risposta persa ripete lo stesso tentativo senza cambiare dati o id", async () => {
  m.rpc.mockRejectedValueOnce(new Error("Risposta persa")); scelta(); nuovo();
  fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await screen.findByText(/Riprova l’apertura con gli stessi dati/);
  expect(screen.getByLabelText("Lavoro da eseguire o eseguito")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledTimes(1));
  expect(m.rpc).toHaveBeenCalledTimes(2); expect(m.rpc.mock.calls[0]).toEqual(m.rpc.mock.calls[1]);
});
it("se fallisce l'editor, il retry usa la commessa appena creata", async () => {
  m.continua.mockRejectedValueOnce(new Error("Rendiconto non aperto")); scelta(); nuovo(); fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await screen.findByText(/Riprova l’apertura con gli stessi dati/); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledTimes(2)); expect(m.rpc).toHaveBeenCalledTimes(1);
});
it("un rifiuto esplicito del database lascia correggere i dati del lavoro", async () => {
  m.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "Dati del lavoro non validi" } });
  scelta(); nuovo(); fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await waitFor(() => expect(m.errore).toHaveBeenCalled());
  expect(screen.getByLabelText("Lavoro da eseguire o eseguito")).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Lavoro da eseguire o eseguito"), { target: { value: "Lavoro corretto" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea commessa e continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledTimes(1));
  expect(m.rpc.mock.calls[1][1].p_order_data.description).toBe("Lavoro corretto");
});
it("non crea commesse annullando né con dati incompleti o piano esaurito", () => {
  m.limiti.canCreateOrder = false; scelta(); nuovo(); expect(screen.getByRole("button", { name: "Crea commessa e continua" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("limite di commesse"); fireEvent.click(screen.getByRole("button", { name: "Annulla" })); expect(m.rpc).not.toHaveBeenCalled();
});
it("non invia dati incompleti e blocca un secondo clic mentre salva", async () => {
  let completa!: (v: unknown) => void;
  m.rpc.mockReturnValue(new Promise((resolve) => { completa = resolve; }));
  scelta(); fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro" }));
  expect(screen.getByRole("button", { name: "Crea commessa e continua" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Committente"), { target: { value: "cliente1" } });
  expect(screen.getByRole("button", { name: "Crea commessa e continua" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Lavoro da eseguire o eseguito"), { target: { value: "Intervento urgente" } });
  const invia = screen.getByRole("button", { name: "Crea commessa e continua" });
  fireEvent.click(invia);
  await waitFor(() => expect(invia).toBeDisabled());
  expect(screen.getByRole("button", { name: "Annulla" })).toBeDisabled();
  await act(async () => { completa({ data: { id: "nuova1" }, error: null }); });
  await waitFor(() => expect(m.chiudi).toHaveBeenCalledWith(false)); expect(m.rpc).toHaveBeenCalledTimes(1);
});
it("rispetta i permessi di clienti e assistenze e non associa trasporti a un ticket", () => {
  m.permessi.canEditCustomers = false; m.permessi.canEditTickets = false; scelta();
  expect(screen.queryByRole("button", { name: "Assistenza" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro" })); expect(screen.queryByRole("button", { name: "Nuovo cliente" })).toBeNull();
  cleanup(); m.permessi.canEditTickets = true; scelta(true); expect(screen.getByRole("button", { name: "Assistenza" })).toBeDisabled();
});
it("apre il rendiconto autonomo dell'assistenza con il giorno scelto", async () => {
  draw(<ScriviRendicontoScegliCommessa daRapportini={false} onDaRapportiniChange={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rendiconto" })); fireEvent.click(screen.getByRole("button", { name: "Assistenza" })); fireEvent.click(screen.getByText("Scegli assistenza autonoma"));
  fireEvent.change(screen.getByLabelText("Giorno"), { target: { value: "2026-12-02" } }); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  expect(await screen.findByText("Editor assistenza ticket1 2026-12-02")).toBeVisible(); expect(m.rpc).not.toHaveBeenCalled();
});
it("sull'assistenza con commessa apre il rendiconto della commessa collegata", async () => {
  m.rpc.mockResolvedValue({ data: { id: "r1", aggiunti: 0 }, error: null });
  draw(<ScriviRendicontoScegliCommessa daRapportini={false} onDaRapportiniChange={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rendiconto" })); fireEvent.click(screen.getByRole("button", { name: "Assistenza" })); fireEvent.click(screen.getByText("Scegli assistenza collegata")); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  expect(await screen.findByText("Editor rendiconto commessa2")).toBeVisible(); expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_del_giorno", expect.objectContaining({ p_order_id: "commessa2" }));
});
it("per un rapportino di assistenza apre il modulo dell'intervento senza creare una commessa", async () => {
  const Destinazione = () => <output>{useLocation().pathname}</output>;
  draw(<><ScriviRapportiniScegliCommessa /><Destinazione /></>);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
  fireEvent.click(screen.getByRole("button", { name: "Assistenza" }));
  fireEvent.click(screen.getByText("Scegli assistenza autonoma"));
  expect(screen.queryByLabelText("Giorno")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  expect(await screen.findByText("/azienda/assistenza/ticket1/chiudi")).toBeVisible(); expect(m.rpc).not.toHaveBeenCalled();
});
it("apre il rendiconto della manutenzione sull'intervento scelto, senza creare una commessa", async () => {
  draw(<ScriviRendicontoScegliCommessa contestoIniziale="manutenzione" daRapportini={false} onDaRapportiniChange={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rendiconto" }));
  expect(screen.getByRole("button", { name: "Manutenzione" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByText("Manutenzione im1")); fireEvent.click(screen.getByText("Intervento di im1"));
  fireEvent.change(screen.getByLabelText("Giorno"), { target: { value: "2026-12-01" } }); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  expect(await screen.findByText("Editor assistenza ticket-manutenzione 2026-12-01")).toBeVisible();
  expect(m.rpc).not.toHaveBeenCalled(); expect(m.creaIntervento).not.toHaveBeenCalled();
});
it("cambiando manutenzione richiede di scegliere un intervento della nuova scheda", () => {
  scelta(); fireEvent.click(screen.getByRole("button", { name: "Manutenzione" }));
  fireEvent.click(screen.getByText("Manutenzione im1")); fireEvent.click(screen.getByText("Intervento di im1"));
  expect(screen.getByRole("button", { name: "Continua" })).toBeEnabled();
  fireEvent.click(screen.getByText("Manutenzione im2")); expect(screen.getByRole("button", { name: "Continua" })).toBeDisabled();
});
it("crea un intervento inline e conserva lo stesso identificativo dopo una risposta persa", async () => {
  m.creaIntervento.mockRejectedValueOnce(new Error("Risposta persa")); scelta();
  fireEvent.click(screen.getByRole("button", { name: "Manutenzione" })); fireEvent.click(screen.getByText("Manutenzione im1"));
  fireEvent.click(screen.getByRole("button", { name: "Nuovo intervento" }));
  fireEvent.change(screen.getByLabelText("Lavoro da eseguire o eseguito"), { target: { value: "Controllo annuale" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea intervento e continua" }));
  await screen.findByText(/recupero l’intervento del tentativo precedente/);
  expect(screen.getByLabelText("Lavoro da eseguire o eseguito")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  await waitFor(() => expect(m.continua).toHaveBeenCalledWith(expect.objectContaining({ tipo: "assistenza", assistenza: expect.objectContaining({ id: "ticket-nuovo", impianto_id: "im1" }) })));
  expect(m.creaIntervento.mock.calls[0]).toEqual(m.creaIntervento.mock.calls[1]); expect(m.rpc).not.toHaveBeenCalled();
});
it("offre manutenzione solo con il permesso e per documenti lavori", () => {
  m.permessi.canViewManutenzione = false; scelta(); expect(screen.queryByRole("button", { name: "Manutenzione" })).toBeNull();
  cleanup(); m.permessi.canViewManutenzione = true; scelta(true); expect(screen.getByRole("button", { name: "Manutenzione" })).toBeDisabled();
});
it("il rendiconto aperto dal selettore rimane aperto durante il salvataggio", async () => {
  draw(<ScriviRendicontoScegliCommessa daRapportini={false} onDaRapportiniChange={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rendiconto" })); fireEvent.click(screen.getByRole("button", { name: "Assistenza" })); fireEvent.click(screen.getByText("Scegli assistenza autonoma")); fireEvent.click(screen.getByRole("button", { name: "Continua" }));
  await screen.findByText(/Editor assistenza ticket1/);
  fireEvent.click(screen.getByText("Avvia salvataggio simulato")); fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
  expect(screen.getByText(/Editor assistenza ticket1/)).toBeVisible();
  fireEvent.click(screen.getByText("Completa salvataggio simulato")); fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
  await waitFor(() => expect(screen.queryByText(/Editor assistenza ticket1/)).toBeNull());
});

it("passando da assistenza a trasporti seleziona la commessa e ripristina assistenza al ritorno", () => {
  draw(<ScriviRapportiniScegliCommessa />);
  fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
  const assistenza = screen.getByRole("button", { name: "Assistenza" });
  fireEvent.click(assistenza);
  fireEvent.click(screen.getByRole("radio", { name: "Rapportino trasporti" }));
  expect(assistenza).toBeDisabled();
  expect(screen.getByRole("button", { name: "Commessa esistente" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("radio", { name: "Rapportino lavori" }));
  expect(assistenza).toHaveAttribute("aria-pressed", "true");
});

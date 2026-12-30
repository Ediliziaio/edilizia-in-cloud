import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const permessi = vi.hoisted(() => ({ canEditTickets: true, canViewCosts: true, canViewBilling: true, canViewOrders: true, canManagePurchasing: true, solaLettura: false }));
const statoTicket = vi.hoisted(() => ({ bloccaChiusura: false, orderId: null as string | null }));
const chat = vi.hoisted(() => ({ righe: [] as Array<{ id: string; sender_id: string; message: string }>, errore: false, refetch: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" } }) }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({
  useActionPermissions: () => ({ loading: false, decide: (id: string, legacy: boolean) => ({
    allowed: legacy && !(statoTicket.bloccaChiusura && id === "can_view_tickets.5"),
  }) }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/hooks/useUnreadTicketCounts", () => ({ useUnreadTicketCounts: () => ({ markTicketAsRead: vi.fn() }) }));
vi.mock("@/hooks/useTicketMessages", () => ({ useTicketMessages: () => ({ messages: chat.righe, olderMessages: false, isError: chat.errore, refetch: chat.refetch }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: queryKey[0] === "admin-ticket" ? {
    id: "t1", customer_id: "cliente", subject: "Finestra da riparare", descrizione: "Spiffero", status: "in_lavorazione", priority: "normale", tipo: "intervento", created_at: "2026-11-25T10:00:00Z", customer: null as null, order_id: statoTicket.orderId,
  } : [] as never[], isLoading: false, isError: false }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/components/tickets/TicketPagamentoCard", () => ({ TicketPagamentoCard: () => <div>Pagamento test</div> }));
vi.mock("@/components/tickets/TicketCostiCard", () => ({ TicketCostiCard: () => <div>Costi test</div> }));
vi.mock("@/components/tickets/TicketMerceCard", () => ({ TicketMerceCard: () => <div>Materiali test</div> }));
vi.mock("@/components/tickets/TicketFattureFornitori", () => ({ TicketFattureFornitori: () => <div>Fatture fornitore test</div> }));
vi.mock("@/components/tickets/CostiFattureIntervento", () => ({ CostiFattureIntervento: () => <div>Quote fatture test</div>, ContoEconomicoConFatture: () => <div>Conto economico test</div> }));
vi.mock("@/components/tickets/ArticoliAssistenza", () => ({ ArticoliAssistenza: () => <div>Articoli assistenza test</div> }));
vi.mock("@/components/tickets/RichiesteOffertaAssistenza", () => ({ RichiesteOffertaAssistenza: () => <div>Richieste assistenza test</div> }));
vi.mock("@/components/tickets/TicketRichiamiCard", () => ({ TicketRichiamiCard: () => <div>Richiami test</div> }));
vi.mock("@/components/tickets/TicketChat", () => ({ TicketChat: () => <div>Conversazione test</div> }));
vi.mock("@/components/tickets/TicketAIConversation", () => ({ TicketAIConversation: (): null => null }));
vi.mock("@/components/tickets/TicketAIActivity", () => ({ TicketAIActivity: (): null => null }));
vi.mock("@/components/tickets/TicketAttachments", () => ({ TicketAttachments: () => <div>Allegati test</div> }));
vi.mock("@/components/tickets/RapportiniIntervento", () => ({ RapportiniIntervento: () => <div>Rapportini test</div> }));
vi.mock("@/components/tickets/RendicontoAssistenza", () => ({ RendicontoAssistenza: () => <div>Rendiconto test</div> }));
vi.mock("@/components/orders/materiali/MaterialiPerFase", () => ({ MaterialiPerFase: ({ orderId }: { orderId: string }) => <div>Articoli commessa {orderId}</div> }));
vi.mock("@/components/tasks/LinkedTasks", () => ({ LinkedTasks: () => <div>Attività test</div> }));
vi.mock("@/components/orders/PlaybookEditorDialog", () => ({ PlaybookEditorDialog: (): null => null }));
vi.mock("@/components/appointments/AppointmentDialog", () => ({ AppointmentDialog: (): null => null }));
vi.mock("@/components/contacts/QuickContactSendDialog", () => ({ QuickContactSendDialog: (): null => null }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} /> }));
import TicketDetail from "@/pages/azienda/TicketDetail";

afterEach(() => { cleanup(); statoTicket.bloccaChiusura = false; statoTicket.orderId = null; permessi.canEditTickets = true; permessi.canViewCosts = true; permessi.canViewBilling = true; permessi.canViewOrders = true; permessi.canManagePurchasing = true; permessi.solaLettura = false; chat.righe = []; chat.errore = false; chat.refetch.mockReset(); });
function apri(url = "/azienda/assistenza/t1") {
  render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/azienda/assistenza/:id" element={<TicketDetail />} /></Routes></MemoryRouter>);
}

describe("scheda assistenza", () => {
  it("organizza le funzioni per area e conserva le modifiche non salvate cambiando sezione", () => {
    apri();
    expect(screen.queryByText("Conversazione test")).not.toBeInTheDocument();
    expect(screen.getByText("Attività test")).toBeVisible();
    expect(screen.getByText("Materiali test")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Lavoro" }));
    fireEvent.click(screen.getByRole("button", { name: "Rapportini" }));
    expect(screen.getByText("Rapportini test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Panoramica" }));
    const note = screen.getByPlaceholderText("Istruzioni, materiali, accessi…");
    fireEvent.change(note, { target: { value: "Portare la guarnizione" } });
    fireEvent.click(screen.getByRole("button", { name: "Materiali" }));
    expect(screen.getByText("Nessun materiale indicato nei rapportini.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ordini d’acquisto" }));
    expect(screen.getByText("Materiali test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Costi" }));
    fireEvent.click(screen.getByText("Stima manuale di manodopera e materiali"));
    expect(screen.getByText("Costi test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Economia" }));
    fireEvent.click(screen.getByRole("button", { name: "Fatture e Incassi" }));
    expect(screen.getByText("Pagamento test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Panoramica" }));
    expect(note).toHaveValue("Portare la guarnizione");
    fireEvent.click(screen.getByRole("button", { name: "Lavoro" }));
    fireEvent.click(screen.getByRole("button", { name: "Documenti e foto" }));
    expect(screen.getByText("Allegati test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Attività" }));
    expect(screen.getByText("Attività test")).toBeVisible();
  });
  it("non mostra costi e blocca le modifiche in sola lettura", () => {
    permessi.canViewCosts = false;
    permessi.canEditTickets = false;
    permessi.solaLettura = true;
    apri("/azienda/assistenza/t1?scheda=economia");
    expect(screen.queryByRole("button", { name: "Costi" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Economia" })).toBeNull();
    expect(screen.queryByText("Costi test")).toBeNull();
    expect(screen.getByRole("button", { name: "Chiudi" })).toBeDisabled();
    expect(screen.queryByText("Conversazione test")).not.toBeInTheDocument();
    expect(screen.getByText("Attività test")).toBeVisible();
  });
  it("blocca la chiusura anche con modifica ticket consentita", () => {
    statoTicket.bloccaChiusura = true;
    apri();
    const chiudi = screen.getByRole("button", { name: "Chiudi" });
    expect(chiudi).toBeDisabled();
    fireEvent.click(chiudi);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("chiede se compilare il rapportino prima della chiusura", () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(screen.getByRole("button", { name: "Compila rapportino" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Chiudi senza rapportino" })).toBeVisible();
  });
  it("mantiene operativa la scheda se la conversazione non si carica", () => {
    chat.errore = true;
    apri();
    expect(screen.getByRole("heading", { name: "Finestra da riparare" })).toBeVisible();
    expect(screen.queryByText("Conversazione test")).not.toBeInTheDocument();
    expect(screen.getByText("Attività test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Lavoro" }));
    fireEvent.click(screen.getByRole("button", { name: "Panoramica" }));
    expect(screen.getByText("Dettagli Intervento")).toBeVisible();
  });
  it("raggruppa rapportini e rendiconti nel diario dell'intervento", async () => {
    apri("/azienda/assistenza/t1?scheda=lavoro&vista_lavoro=rapportini");
    expect(screen.getByText("Rapportini test")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Rendiconti al committente" }));
    expect(await screen.findByText("Rendiconto test")).toBeVisible();
    expect(screen.getByText("Rapportini test")).not.toBeVisible();
  });
  it("riapre direttamente l'area indicata nel collegamento", () => {
    apri("/azienda/assistenza/t1?scheda=materiali&vista_materiali=merce");
    expect(screen.getByText("Materiali test")).toBeVisible();
    expect(screen.getByRole("button", { name: "Materiali" })).toHaveAttribute("aria-pressed", "true");
  });
  it("mostra le fatture solo agli utenti autorizzati", () => {
    apri("/azienda/assistenza/t1?scheda=costi&vista_costi=fornitori");
    expect(screen.getByText("Fatture fornitore test")).toBeVisible();
    cleanup();
    permessi.canViewBilling = false;
    apri("/azienda/assistenza/t1?scheda=costi&vista_costi=fornitori");
    expect(screen.queryByRole("button", { name: "Fornitori" })).not.toBeInTheDocument();
    expect(screen.queryByText("Fatture fornitore test")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Stima manuale di manodopera e materiali"));
    expect(screen.getByText("Costi test")).toBeVisible();
  });
  it("apre la vista articoli della commessa dichiarandone l'ambito", async () => {
    statoTicket.orderId = "commessa1";
    apri("/azienda/assistenza/t1?scheda=materiali");
    expect(screen.getByText(/comprende tutta la commessa/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Articoli e misure della commessa collegata"));
    expect(await screen.findByText("Articoli commessa commessa1")).toBeVisible();
  });
  it("apre le lavorazioni dal riepilogo operativo", () => {
    apri();
    expect(screen.getByRole("region", { name: "Riepilogo intervento" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Apri fasi e assegnazioni/ }));
    expect(screen.getByRole("button", { name: "Lavoro" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Lavorazioni" })).toHaveAttribute("aria-current", "page");
  });
});

it("mostra nella richiesta solo i messaggi del cliente senza ripetere la descrizione", () => {
  chat.righe = [
    { id: "1", sender_id: "cliente", message: "Spiffero" },
    { id: "2", sender_id: "cliente", message: "Dalla finestra della cucina" },
    { id: "3", sender_id: "ufficio", message: "Promemoria ufficio" },
  ];
  apri();
  expect(screen.getByText("Dalla finestra della cucina")).toBeVisible();
  expect(screen.getAllByText("Spiffero")).toHaveLength(1);
  expect(screen.queryByText("Promemoria ufficio")).not.toBeInTheDocument();
});

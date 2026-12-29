import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SettingsWebhooks from "@/pages/azienda/settings/SettingsWebhooks";
import { ETICHETTE_EVENTI_WEBHOOK, WEBHOOK_EVENTS, type WebhookDelivery } from "@/types/webhooks";
import { controllaIndirizzoWebhook } from "@/lib/webhookIndirizzo";

const state = vi.hoisted(() => ({ error: false, loading: false, logsError: false, refetch: vi.fn(), mutate: vi.fn(), toast: vi.fn(), manage: true, invoke: vi.fn(), webhook: {} as Record<string, unknown>, invii: [] as unknown[], ripeti: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: state.invoke } } }));
// The incoming-webhook card has its own integration suite and query provider.
vi.mock("@/components/settings/InboundAutomationWebhooks", () => ({InboundAutomationWebhooks: (): null => null}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, role: "employee" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditSettingsIntegrations: state.manage }) }));
vi.mock("@/hooks/useWebhooks", () => ({
  useWebhooks: () => ({ data: [{ id: "w1", name: "CRM locale", url: "https://example.com/webhook", is_active: true, events: ["contact.created"], created_at: "2026-10-08", consecutive_failures: 0, ...state.webhook }], isLoading: state.loading, isError: state.error, refetch: state.refetch }),
  useWebhookDeliveries: () => ({ data: state.invii as WebhookDelivery[], isLoading: false, isError: state.logsError, isSuccess: !state.logsError, refetch: state.refetch }),
  useCreateWebhook: () => ({ isPending: false, mutateAsync: state.mutate }), useUpdateWebhook: () => ({ isPending: false, mutateAsync: state.mutate }),
  useDeleteWebhook: () => ({ isPending: false, mutateAsync: state.mutate }), useRetryDelivery: () => ({ isPending: false, mutateAsync: state.mutate }),
  useRetryFailedDeliveries: () => ({ isPending: false, mutateAsync: state.ripeti }),
}));
beforeEach(() => { state.error = false; state.loading = false; state.logsError = false; state.manage = true; state.webhook = {}; state.invii = []; state.ripeti.mockReset(); state.invoke.mockReset(); state.refetch.mockClear(); state.mutate.mockClear(); state.toast.mockClear(); });
afterEach(cleanup);
describe("Webhook: informazioni affidabili", () => {
  it("un errore non viene mostrato come elenco vuoto", () => {
    state.error = true; render(<SettingsWebhooks />);
    expect(screen.getByText(/Impossibile caricare i webhook/)).toBeInTheDocument();
    expect(screen.queryByText("Nessun webhook configurato")).toBeNull();
    expect(screen.getByRole("button", { name: "Crea Webhook" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });
  it("non considera il segreto non esposto come prova di firma assente", () => {
    // I riquadri di conteggio non ci sono più (09/10/2026): resta la regola, che la lista non dica mai «senza firma»
    // quando il segreto non arriva al browser. Il badge «Con firma» compare solo se il dato c'è.
    render(<SettingsWebhooks />);
    expect(screen.queryByText("Firmati")).toBeNull();
    expect(screen.queryByText(/senza firma|non firmato/i)).toBeNull();
    expect(screen.queryByText("Con firma")).toBeNull();
  });
  it("caricamento e sola lettura bloccano la creazione", () => {
    state.loading = true; state.manage = false; render(<SettingsWebhooks />);
    expect(screen.getByRole("button", { name: "Crea Webhook" })).toBeDisabled();
  });
  it("un errore degli invii non equivale a nessun invio", async () => {
    state.logsError = true; render(<SettingsWebhooks />);
    // «Log delivery» è diventato «Invii» (gergo): il pulsante dell'icona si chiama «Invii di <nome>».
    fireEvent.click(screen.getByRole("button", { name: "Invii di CRM locale" }));
    expect(await screen.findByText("Invii non disponibili.")).toBeInTheDocument();
    expect(screen.queryByText("Nessun invio ancora")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova invii" }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });
  it("chiudere una bozza chiede conferma, senza creare webhook", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Crea Webhook" }));
    fireEvent.change(await screen.findByPlaceholderText("Es. Notifica CRM"), { target: { value: "Bozza webhook" } });
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(state.mutate).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
  it("dice una cosa sola: gli eventi partono da soli, nella pagina e nel modulo", async () => {
    render(<SettingsWebhooks />);
    expect(screen.getByText(/il gestionale lo comunica da solo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Crea Webhook" }));
    expect(await screen.findByText(/l'avviso parte da solo/)).toBeInTheDocument();
    // Fino al 22/12/2026 il modulo diceva il contrario della pagina, e del server.
    expect(screen.queryByText(/nessuno di questi eventi/)).toBeNull();
  });
  it("in modifica, un indirizzo cambiato si prova così com'è scritto e non quello salvato", async () => {
    state.invoke.mockResolvedValue({ data: { status: "success", http_status: 200, duration_ms: 12 }, error: null });
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Modifica CRM locale" }));
    fireEvent.click(await screen.findByRole("button", { name: "Prova" }));
    await screen.findByText(/ha risposto 200 in 12 ms/);
    expect(state.invoke).toHaveBeenLastCalledWith("send-webhook", { body: expect.objectContaining({ webhook_id: "w1", test_url: undefined }) });
    fireEvent.change(screen.getByLabelText("Indirizzo a cui mandare l'avviso *"), { target: { value: "https://nuovo.example/avviso" } });
    expect(screen.queryByText(/ha risposto 200/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Prova" }));
    await screen.findByText("Prova senza firma.");
    expect(state.invoke).toHaveBeenLastCalledWith("send-webhook", { body: expect.objectContaining({ webhook_id: null, company_id: "c1", test_url: "https://nuovo.example/avviso" }) });
  });
  it("una prova rifiutata dal server dice il motivo", async () => {
    state.invoke.mockResolvedValue({ data: null, error: { message: "non-2xx", context: { status: 403, json: async () => ({ error: "Serve Integrazioni in modifica" }) } } });
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Modifica CRM locale" }));
    fireEvent.click(await screen.findByRole("button", { name: "Prova" }));
    expect(await screen.findByText(/Serve Integrazioni in modifica/)).toBeInTheDocument();
  });
  it("un webhook fermato dal server lo dice e si può riattivare", () => {
    state.webhook = { is_active: false, paused_reason: "too_many_failures", consecutive_failures: 20 };
    render(<SettingsWebhooks />);
    expect(screen.getByText(/Fermato da solo dopo 20 tentativi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riattiva" }));
    expect(state.mutate).toHaveBeenCalledWith({ id: "w1", is_active: true });
  });
  it("ogni evento ha un nome in italiano", () => {
    for (const evento of Object.values(WEBHOOK_EVENTS).flat()) expect(ETICHETTE_EVENTI_WEBHOOK[evento], evento).toBeTruthy();
  });
  it("rifiuta gli indirizzi che il server non raggiungerebbe mai, localhost compreso", () => {
    for (const no of ["", "ciao", "http://example.com", "http://localhost:3000", "https://localhost", "https://192.168.1.5", "https://10.0.0.1", "https://nas.local", "https://utente:chiave@example.com"]) {
      expect(controllaIndirizzoWebhook(no).ok, no).toBe(false);
    }
    expect(controllaIndirizzoWebhook(" https://example.com/avvisi ")).toEqual({ ok: true, url: "https://example.com/avvisi" });
  });

  it("non offre controlli che nessun codice legge: attesa massima e IP consentiti", async () => {
    // Attesa massima e IP consentiti non sono più comandi di questa pagina.
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Crea Webhook" }));
    await screen.findByPlaceholderText("Es. Notifica CRM");
    expect(screen.queryByText(/Sicurezza avanzata/)).toBeNull();
    expect(screen.queryByText(/Timeout|Attesa massima/)).toBeNull();
    expect(screen.queryByText(/IP\/CIDR|IP consentiti|whitelist/i)).toBeNull();
  });

  it("salva solo quello che il webhook usa davvero, e le colonne non toccate restano", async () => {
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Crea Webhook" }));
    fireEvent.change(await screen.findByPlaceholderText("Es. Notifica CRM"), { target: { value: "Gestionale esterno" } });
    fireEvent.change(screen.getByLabelText("Indirizzo a cui mandare l'avviso *"), { target: { value: "https://esempio.it/avviso" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Contatto creato" }));
    fireEvent.click(screen.getByRole("button", { name: "Crea webhook" }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledOnce());
    const inviato = state.mutate.mock.calls[0][0] as Record<string, unknown>;
    expect(inviato).toMatchObject({ name: "Gestionale esterno", url: "https://esempio.it/avviso", events: ["contact.created"] });
    expect(inviato).not.toHaveProperty("timeout_seconds");
    expect(inviato).not.toHaveProperty("allowed_ips");
  });

  it("un indirizzo sbagliato lo dice in italiano", async () => {
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Crea Webhook" }));
    fireEvent.change(await screen.findByPlaceholderText("Es. Notifica CRM"), { target: { value: "Gestionale esterno" } });
    fireEvent.change(screen.getByLabelText("Indirizzo a cui mandare l'avviso *"), { target: { value: "http://esempio.it/avviso" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Contatto creato" }));
    fireEvent.click(screen.getByRole("button", { name: "Crea webhook" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledOnce());
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Indirizzo non valido", description: expect.stringMatching(/deve cominciare con https:\/\//) }),
    );
    expect(state.mutate).not.toHaveBeenCalled();
  });
  const invio = (id: string, status: string) => ({ id, webhook_id: "w1", event_type: "contact.created", payload: { id }, status, http_status: 500, response_body: null as string | null, duration_ms: 1, attempt_count: 4, created_at: "2026-12-22T10:00:00Z" });
  it("non riattiva il filtro quando compare un nuovo fallito dopo una lettura senza errori di consegna", async () => {
    state.invii = [invio("d1", "success"), invio("d2", "failed")];
    const { rerender } = render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Invii di CRM locale" }));
    fireEvent.click(await screen.findByLabelText("Mostra solo i falliti (1)"));
    expect(screen.queryByText("Consegnato")).toBeNull();

    state.invii = [invio("d1", "success"), invio("d2", "retrying")];
    rerender(<SettingsWebhooks />);
    expect(screen.queryByLabelText(/Mostra solo i falliti/)).toBeNull();
    expect(screen.getByText("Consegnato")).toBeInTheDocument();

    state.invii = [invio("d3", "failed"), ...state.invii];
    rerender(<SettingsWebhooks />);
    expect(screen.getByLabelText("Mostra solo i falliti (1)")).not.toBeChecked();
    expect(screen.getByText("Consegnato")).toBeInTheDocument();
    expect(screen.getByText("Fallito")).toBeInTheDocument();
    expect(state.ripeti).not.toHaveBeenCalled();
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it("mantiene il filtro se la lettura fallisce e poi tornano invii falliti", async () => {
    state.invii = [invio("d1", "failed")];
    const { rerender } = render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Invii di CRM locale" }));
    fireEvent.click(await screen.findByLabelText("Mostra solo i falliti (1)"));

    state.logsError = true;
    state.invii = [];
    rerender(<SettingsWebhooks />);
    expect(screen.getByText("Invii non disponibili.")).toBeInTheDocument();

    state.logsError = false;
    state.invii = [invio("d1", "failed"), invio("d2", "success")];
    rerender(<SettingsWebhooks />);
    expect(screen.getByLabelText("Mostra solo i falliti (1)")).toBeChecked();
    expect(screen.queryByText("Consegnato")).toBeNull();
  });

  it("ripete tutti i falliti dal più vecchio e dice quanti sono tornati in coda", async () => {
    state.invii = [invio("d3", "failed"), invio("d2", "success"), invio("d1", "failed")];
    state.ripeti.mockResolvedValue({ inCoda: 1, totale: 2 });
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Invii di CRM locale" }));
    fireEvent.click(await screen.findByLabelText("Mostra solo i falliti (2)"));
    expect(screen.queryByText("Consegnato")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ripeti tutti i falliti" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Rimessi in coda 1 invii su 2. Riprova gli altri tra poco." })));
    expect(state.ripeti).toHaveBeenCalledWith(["d1", "d3"]);
  });
  it("da fermo non si ripete niente, e lo spiega", async () => {
    state.webhook = { is_active: false }; state.invii = [invio("d1", "failed")];
    render(<SettingsWebhooks />);
    fireEvent.click(screen.getByRole("button", { name: "Invii di CRM locale" }));
    expect(await screen.findByRole("button", { name: "Ripeti tutti i falliti" })).toBeDisabled();
    expect(screen.getByText("Per ripetere gli invii riattiva prima il webhook.")).toBeInTheDocument();
  });
  it("l'esempio cambia con l'evento scelto", () => {
    render(<SettingsWebhooks />);
    fireEvent.change(screen.getByLabelText("Esempio per l'evento"), { target: { value: "order.completed" } });
    expect(screen.getByText(/"order_code": "2026-014"/)).toBeInTheDocument();
  });
});

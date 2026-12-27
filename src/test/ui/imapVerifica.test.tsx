import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ImapCustomDialog, type CasellaDaRicollegare } from "@/components/integrations/ImapCustomDialog";

const api = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), success: vi.fn(), chiudi: vi.fn(), company: "a" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: api.invoke }, rpc: api.rpc },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: api.company } }) }));
vi.mock("@/hooks/useNativeEmailAction", () => ({ useNativeEmailAction: () => true }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/messaggioErrore", () => ({ messaggioErrore: (e: Error) => e.message }));
vi.mock("@/lib/commercial/visibility", () => ({
  CommercialPortalConcealment: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("sonner", () => ({ toast: { success: api.success, error: vi.fn() } }));

const casella = {
  id: "c", email_address: "test@example.invalid", imap_username: "utente",
  imap_host: "imap.example.invalid", smtp_host: "smtp.example.invalid",
};
const completo = { data: { ok: true, imap_ok: true, smtp_ok: true }, error: null as null };
const prova = () => screen.getByRole("button", { name: "Test connessione" });
const salva = () => screen.getByRole("button", { name: "Salva account" });
const cambia = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } });
const password = () => screen.getByLabelText("Password della casella");
const smtp = () => screen.getByPlaceholderText("smtp.dominio.it");

function apri(esistente?: CasellaDaRicollegare) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const vista = (open: boolean) => (
    <QueryClientProvider client={client}>
      <ImapCustomDialog open={open} onOpenChange={api.chiudi} daRicollegare={esistente} />
    </QueryClientProvider>
  );
  const { rerender } = render(vista(true));
  cambia(password(), "valore-fittizio");
  return (open: boolean) => rerender(vista(open));
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Rete disabilitata"); }));
  api.company = "a";
  api.invoke.mockResolvedValue(completo);
  api.rpc.mockResolvedValue({ data: "c", error: null as null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("Verifica della configurazione IMAP e SMTP", () => {
  it("distingue la sola ricezione e richiede un nuovo test prima di creare la casella", async () => {
    api.invoke.mockResolvedValueOnce({ data: { ok: true, imap_ok: true, smtp_ok: false }, error: null as null });
    apri();
    const email = screen.getByLabelText("Indirizzo email");
    cambia(email, "t");
    cambia(email, casella.email_address);
    cambia(screen.getByPlaceholderText("imap.dominio.it"), casella.imap_host);
    fireEvent.click(prova());
    expect(await screen.findByText(/Solo la ricezione/)).toBeVisible();
    expect(api.success).not.toHaveBeenCalled();
    cambia(smtp(), casella.smtp_host);
    expect(salva()).toBeDisabled();
    fireEvent.click(prova());
    await waitFor(() => expect(salva()).toBeEnabled());
    expect(api.invoke).toHaveBeenLastCalledWith("email-imap-test", {
      body: expect.objectContaining({ imap_username: casella.email_address, smtp_host: casella.smtp_host }),
    });
    fireEvent.click(salva());
    await waitFor(() => expect(api.rpc).toHaveBeenCalledWith("email_imap_upsert_connection",
      expect.objectContaining({ p_existing_id: null, p_imap_username: casella.email_address })));
  });

  it("ricollega la stessa casella con username personalizzato solo dopo la verifica dei nuovi valori", async () => {
    apri(casella);
    for (const modifica of [
      () => cambia(password(), "altro-valore"),
      () => cambia(smtp(), "altro.invalid"),
      () => fireEvent.click(screen.getAllByRole("switch")[0]),
      () => cambia(screen.getAllByRole("spinbutton")[1], "465"),
    ]) {
      fireEvent.click(prova());
      await waitFor(() => expect(salva()).toBeEnabled());
      modifica();
      expect(salva()).toBeDisabled();
    }
    fireEvent.click(prova());
    await waitFor(() => expect(salva()).toBeEnabled());
    fireEvent.click(salva());
    await waitFor(() => expect(api.rpc).toHaveBeenCalledWith("email_imap_upsert_connection",
      expect.objectContaining({ p_existing_id: "c", p_imap_username: "utente", p_smtp_port: 465 })));
  });

  it.each(["modifica", "riapertura", "azienda"])("ignora un successo tardivo dopo %s", async (evento) => {
    let termina!: (risposta: typeof completo) => void;
    api.invoke.mockReturnValueOnce(new Promise(resolve => { termina = resolve; }));
    const mostra = apri(casella);
    fireEvent.click(prova());
    await waitFor(() => expect(api.invoke).toHaveBeenCalledOnce());
    if (evento === "modifica") {
      cambia(smtp(), "altro.invalid");
      cambia(smtp(), casella.smtp_host);
    } else if (evento === "riapertura") {
      mostra(false);
      mostra(true);
      cambia(password(), "nuovo-valore");
    } else {
      api.company = "b";
      mostra(true);
    }
    termina(completo);
    await waitFor(() => expect(prova()).toBeEnabled());
    expect(api.success).not.toHaveBeenCalled();
    expect(salva()).toBeDisabled();
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it("un salvataggio tardivo non chiude il modulo riaperto", async () => {
    let termina!: () => void;
    api.rpc.mockReturnValueOnce(new Promise<void>(resolve => { termina = resolve; }).then(() => ({ data: "c", error: null as null })));
    const mostra = apri(casella);
    fireEvent.click(prova());
    await waitFor(() => expect(salva()).toBeEnabled());
    fireEvent.click(salva());
    await waitFor(() => expect(api.rpc).toHaveBeenCalledOnce());
    mostra(false);
    mostra(true);
    cambia(password(), "nuovo-valore");
    termina();
    await waitFor(() => expect(prova()).toBeEnabled());
    expect(api.success).toHaveBeenCalledOnce();
    expect(api.chiudi).not.toHaveBeenCalled();
    expect(salva()).toBeDisabled();
  });

  it("un secondo test invalida il primo anche con una risposta incompleta", async () => {
    apri(casella);
    fireEvent.click(prova());
    await waitFor(() => expect(salva()).toBeEnabled());
    api.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null as null });
    fireEvent.click(prova());
    expect(salva()).toBeDisabled();
    await waitFor(() => expect(api.invoke).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(prova()).toBeEnabled());
    expect(salva()).toBeDisabled();
    expect(api.success).toHaveBeenCalledOnce();
  });
});

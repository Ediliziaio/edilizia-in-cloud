import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompanyQuickActions } from "@/components/admin/company/CompanyQuickActions";
import type { SuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { CompanyDeleteDialog } from "@/components/admin/company/CompanyDeleteDialog";
import { queryKeys } from "@/lib/queryKeys";
import { requestCompanyDeletion, refreshAfterCompanyDeletion } from "@/lib/admin/companyDeletion";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => ({ abortSignal: () => Promise.resolve({ data: { record_totali: 12, tabelle_coinvolte: 3, dettaglio: [] }, error: null }) }) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "synthetic-admin" } }) }));
afterEach(cleanup);
function show(onDelete: () => Promise<void>, companyName = "Impresa sintetica") {
  const close = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><CompanyDeleteDialog companyId="synthetic-company" companyName={companyName} open onOpenChange={close} onDelete={onDelete} /></QueryClientProvider>);
  return { close, client };
}
function confirm() { fireEvent.change(screen.getByRole("textbox", { name: "Nome azienda per confermare la cancellazione" }), { target: { value: "Impresa sintetica" } }); }

describe("Cancellazione: conferma asincrona e recupero", () => {
  it("senza il nome esatto non invia, e non basta una parte del nome", () => {
    const remove = vi.fn(async () => {}); show(remove);
    expect(screen.getByRole("button", { name: "Sposta nel cestino" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Impresa" } });
    fireEvent.click(screen.getByRole("button", { name: "Sposta nel cestino" }));
    expect(remove).not.toHaveBeenCalled();
  });
  it("mantiene il dialogo aperto durante la richiesta e impedisce doppio invio o Escape", async () => {
    let complete!: () => void;
    const remove = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
    const { close } = show(remove); confirm();
    fireEvent.click(screen.getByRole("button", { name: "Sposta nel cestino" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    expect(screen.getByText("Backup e spostamento nel cestino in corso…")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Operazione in corso" }));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(remove).toHaveBeenCalledOnce(); expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Annulla" })).toBeDisabled();
    await act(async () => { complete(); });
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  });
  it("un errore non chiude il dialogo, conserva il nome e consente un solo nuovo tentativo esplicito", async () => {
    const remove = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("Export pre-cancellazione fallito: azienda NON toccata")).mockResolvedValueOnce(undefined);
    const { close } = show(remove); confirm();
    fireEvent.click(screen.getByRole("button", { name: "Sposta nel cestino" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Export pre-cancellazione fallito");
    expect(close).not.toHaveBeenCalled(); expect(screen.getByRole("textbox")).toHaveValue("Impresa sintetica");
    fireEvent.click(screen.getByRole("button", { name: "Sposta nel cestino" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false)); expect(remove).toHaveBeenCalledTimes(2);
  });
  it("un nome vuoto non consente una conferma vuota", () => {
    show(vi.fn(async () => {}), " ");
    expect(screen.getByRole("button", { name: "Sposta nel cestino" })).toBeDisabled();
  });
});

describe("Cancellazione: risposta verificata e cache", () => {
  it("estrae la causa del server invece di mostrare solo l’errore HTTP generico", async () => {
    const invoke = vi.fn(async () => ({ data: null, error: { context: { json: async () => ({ error: "Backup non completo, azienda non toccata" }) } } }));
    await expect(requestCompanyDeletion("synthetic", invoke)).rejects.toThrow("Backup non completo, azienda non toccata");
    expect(invoke).toHaveBeenCalledOnce();
  });
  it.each([null, {}, { success: false }, { success: "true" }])("un esito non confermato non è un successo: %j", async data => {
    await expect(requestCompanyDeletion("synthetic", async () => ({ data, error: null }))).rejects.toThrow("Il server non ha confermato");
  });
  it("l’errore applicativo prevale su un eventuale success=true", async () => {
    await expect(requestCompanyDeletion("synthetic", async () => ({ data: { success: true, error: "Azienda già cancellata" }, error: null }))).rejects.toThrow("Azienda già cancellata");
  });
  it.each([{ success: true, error: {} }, { success: true, ok: false }])("un esito contraddittorio non svuota la cache: %j", async data => {
    await expect(requestCompanyDeletion("synthetic", async () => ({ data, error: null }))).rejects.toThrow();
  });
  it("senza azienda non chiama il server", async () => {
    const invoke = vi.fn(async () => ({ data: { success: true }, error: null }));
    await expect(requestCompanyDeletion(" ", invoke)).rejects.toThrow("Azienda non disponibile"); expect(invoke).not.toHaveBeenCalled();
  });
  it("solo dopo successo rimuove le liste obsolete e conserva cache estranee", async () => {
    const client = new QueryClient();
    const list = ["admin-companies-full", "actor", "scope"];
    const picker = ["admin-company-quick-enter", "actor", null, ""];
    client.setQueryData(list, { companies: [{ id: "synthetic" }], total: 1 });
    client.setQueryData(picker, [{ id: "synthetic" }]);
    client.setQueryData(["admin-home-aziende", "actor"], [{ id: "synthetic" }]);
    client.setQueryData(["other-module"], { keep: true });
    client.setQueryData(queryKeys.companyDetail.detail("synthetic"), { company: { id: "synthetic" } });
    client.setQueryData(queryKeys.companyDetail.detail("other-company"), { keep: true });
    await requestCompanyDeletion("synthetic", async () => ({ data: { success: true, ok: true }, error: null }));
    await refreshAfterCompanyDeletion(client, "synthetic");
    expect(client.getQueryData(list)).toBeUndefined(); expect(client.getQueryData(picker)).toBeUndefined();
    expect(client.getQueryData(["admin-home-aziende", "actor"])).toBeUndefined();
    expect(client.getQueryData(queryKeys.companyDetail.detail("synthetic"))).toBeNull();
    expect(client.getQueryData(queryKeys.companyDetail.detail("other-company"))).toEqual({ keep: true });
    expect(client.getQueryData(["other-module"])).toEqual({ keep: true }); client.clear();
  });
  it("una vecchia lettura in ritardo non ripopola l’elenco dopo il reset", async () => {
    const client = new QueryClient(); let complete!: (value: string[]) => void;
    const key = ["admin-companies-full", "actor"];
    const reading = client.fetchQuery({ queryKey: key, queryFn: () => new Promise<string[]>(resolve => { complete = resolve; }) }).catch((): undefined => undefined);
    await refreshAfterCompanyDeletion(client, "synthetic");
    complete(["synthetic-deleted"]); await reading;
    expect(client.getQueryData(key)).toBeUndefined(); client.clear();
  });
});

describe("Comando nell’elenco aziende", () => {
  it.each([false, true])("cancellazione disponibile soltanto al superadmin: %s", async superAdmin => {
    const client = new QueryClient(); const request = vi.fn();
    const permissions = { super_admin: superAdmin, bulk_actions: false, billing_write: false } as SuperAdminPermissions;
    render(<QueryClientProvider client={client}><CompanyQuickActions company={{ id: "synthetic", name: "Impresa sintetica", email: "test@example.test", status: "active", trial_ends_at: null }} permissions={permissions} onDelete={request} /></QueryClientProvider>);
    fireEvent.keyDown(screen.getByRole("button", { name: "Azioni per Impresa sintetica" }), { key: "Enter" });
    await screen.findByRole("menuitem", { name: "Invia email" });
    if (superAdmin) { fireEvent.click(screen.getByRole("menuitem", { name: "Sposta nel cestino" })); expect(request).toHaveBeenCalledOnce(); }
    else { expect(screen.queryByRole("menuitem", { name: "Sposta nel cestino" })).not.toBeInTheDocument(); expect(request).not.toHaveBeenCalled(); }
    client.clear();
  });
});

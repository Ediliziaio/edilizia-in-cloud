import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WarehouseAssignmentsDialog } from "@/components/warehouse/WarehouseAssignmentsDialog";

const db = vi.hoisted(() => ({
  assignments: vi.fn(), profiles: vi.fn(), write: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "company" }, user: { id: "admin" } }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string) => text }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select() { return this; },
      eq() { return this; },
      order: table === "profiles" ? db.profiles : db.assignments,
      upsert: db.write, update: db.write,
    }),
  },
}));

const profile = { id: "persona", first_name: "Utente", last_name: "Prova", email: "" };
const active = { id: "a", user_id: profile.id, active: true, profile };
const failure = { data: null as null, error: new Error("dettaglio tecnico") };
const empty = /Nessun utente assegnato/;
const select = () => screen.getByRole("combobox");
const key = ["warehouse-assignments", "mag", "company"];

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WarehouseAssignmentsDialog open warehouseId="mag" warehouseName="Magazzino" onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.profiles.mockResolvedValue({ data: [profile] });
  db.assignments.mockResolvedValue({ data: [] });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  expect(db.write).not.toHaveBeenCalled();
});

describe("Assegnazioni del magazzino", () => {
  it("dopo un errore evita il falso elenco vuoto e rilegge solo le assegnazioni", async () => {
    db.assignments.mockResolvedValueOnce(failure).mockResolvedValue({ data: [active] });
    const client = mount();
    await waitFor(() => expect(client.getQueryState(key)?.status).toBe("error"));
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(select()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/assegnazioni/i);
    expect(screen.queryByText(/dettaglio tecnico/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("Utente Prova")).toBeInTheDocument();
    expect(select()).toBeEnabled();
    expect(db.assignments).toHaveBeenCalledTimes(2);
    expect(db.profiles).toHaveBeenCalledTimes(1);
  });

  it("indica l’assenza di assegnazioni solo dopo una risposta valida", async () => {
    mount();
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(select()).toBeEnabled();
  });

  it("attende le assegnazioni anche se i profili sono già arrivati", async () => {
    db.assignments.mockReturnValue(new Promise(() => {}));
    const client = mount();
    await waitFor(() => expect(client.getQueryState(["company-profiles", "company"])?.status).toBe("success"));
    expect(select()).toBeDisabled();
    expect(screen.getByText(/Caricamento assegnazioni/)).toBeInTheDocument();
  });

  it("distingue la lettura sospesa dall’elenco vuoto", () => {
    onlineManager.setOnline(false);
    mount();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/connessione/i);
    expect(select()).toBeDisabled();
  });

  it("non permette di modificare righe precedenti dopo un aggiornamento fallito", async () => {
    db.assignments.mockResolvedValueOnce({ data: [active] }).mockResolvedValue(failure);
    const client = mount();
    await screen.findByText("Utente Prova");
    await act(async () => { await client.invalidateQueries({ queryKey: key }); });
    expect(await screen.findByRole("alert")).toHaveTextContent(/assegnazioni/i);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(select()).toBeDisabled();
  });

  it("mantiene la revoca disponibile solo mentre la riga è verificata", async () => {
    db.assignments.mockResolvedValueOnce({ data: [active] }).mockResolvedValue(failure);
    const client = mount();
    const revoke = await screen.findByRole("button", { name: /Revoca / });
    expect(revoke).toBeEnabled();
    fireEvent.click(revoke);
    const confirm = await screen.findByRole("button", { name: "Revoca" });
    expect(confirm).toBeEnabled();
    await act(async () => { await client.invalidateQueries({ queryKey: key }); });
    await waitFor(() => expect(confirm).toBeDisabled());
    fireEvent.click(confirm);
  });

  it("un errore dei profili blocca solo le nuove assegnazioni", async () => {
    db.profiles.mockResolvedValueOnce(failure);
    db.assignments.mockResolvedValue({ data: [active] });
    mount();
    await screen.findByText("Utente Prova");
    expect(select()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/profili/i);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(select()).toBeEnabled());
    expect(db.assignments).toHaveBeenCalledTimes(1);
  });
});

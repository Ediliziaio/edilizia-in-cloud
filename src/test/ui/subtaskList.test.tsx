import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setupRadixMenus } from "@/test/helpers/radixMenus";
import { SubtaskList } from "@/components/attivita/SubtaskList";
import { conflict } from "@/lib/attivita/editSubtask";
import type { MailRow } from "@/lib/attivita/collaboration";

const db = vi.hoisted(() => ({
  admin: true, company: "demo", save: vi.fn(), error: vi.fn(), success: vi.fn(),
  update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  or: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => {
    if (table !== "tasks") throw Error(table);
    return { ...db, maybeSingle: db.save };
  } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" }, effectiveCompany: { id: db.company } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: db.admin }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [
  { id: "me", first_name: "Mario", roles: ["company_admin"] },
  { id: "staff", first_name: "Anna", last_name: "Rossi", roles: ["company_staff"] },
  { id: "external", first_name: "Esterno", roles: ["subcontractor"] },
] }) }));
vi.mock("@/hooks/useTaskStatuses", async () => {
  const { DEFAULT_TASK_STATUS_DEFINITIONS } = await import("@/lib/taskStatuses");
  return { useTaskStatuses: () => ({ statuses: [
    ...DEFAULT_TASK_STATUS_DEFINITIONS, { value: "verificata", stage: "done", label: "Verificata" },
  ] }) };
});
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, dateFnsCampo: (): undefined => undefined }));
vi.mock("sonner", () => ({ toast: { success: db.success, error: db.error } }));
setupRadixMenus();
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  db.company = "demo";
  db.admin = true;
  db.save.mockReset().mockResolvedValue({ data: { id: "child" }, error: null });
});

function mount(values: Partial<MailRow> = {}, readOnly = false) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const task = { id: "child", title: "Posa", status: "da_fare", priority: "alta",
    due_date: null, assigned_to: "me", stage: "todo", ...values } as MailRow;
  const submit = vi.fn();
  render(<MemoryRouter><QueryClientProvider client={client}>
    <form onSubmit={e => { e.preventDefault(); submit(); }}>
      <SubtaskList company="demo" rows={[{ task }]} readOnly={readOnly} />
    </form>
  </QueryClientProvider></MemoryRouter>);
  return { submit, invalidate };
}
const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const field = (name: string) => click("Cambia " + name + " · Posa");

it("cerca un assegnatario interno e aggiorna solo il figlio visibile, senza inviare il modulo", async () => {
  const { submit, invalidate } = mount();
  await field("assegnatario");
  expect(screen.queryByText("Esterno")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "rossi" } });
  await click("Anna Rossi");
  await waitFor(() => expect(db.success).toHaveBeenCalledOnce());
  expect(db.update).toHaveBeenCalledExactlyOnceWith({ assigned_to: "staff" });
  expect(db.eq.mock.calls).toEqual([["company_id","demo"],["id","child"],["status","da_fare"],["priority","alta"],["assigned_to","me"]]);
  expect(db.is).toHaveBeenCalledWith("due_date", null);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["task-children"] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["task-mail", "demo"] });
  expect(submit).not.toHaveBeenCalled();
});
it.each([["Verificata","verificata",true],["In corso","in_corso",false]] as const)(
  "sincronizza completed_at per %s", async (label, status, done) => {
    mount(done ? {} : { status: "completata", stage: "done" });
    await field("stato");
    expect(screen.queryByRole("button", { name: "In attesa" })).toBeNull();
    await click(label);
    await waitFor(() => expect(db.update).toHaveBeenCalledWith({ status, completed_at: done ? expect.any(String) : null }));
  });
it("modifica la priorità se assegnata allo staff, ma impedisce la riassegnazione", async () => {
  db.admin = false;
  mount();
  expect(screen.queryByLabelText(/Cambia assegnatario/)).toBeNull();
  await field("priorità");
  await click("Urgente");
  await waitFor(() => expect(db.update).toHaveBeenCalledWith({ priority: "urgente" }));
  expect(db.or).toHaveBeenCalledWith("ufficio_id.is.null,created_by.eq.me");
});
it("non aggiorna se si riseleziona la stessa priorità", async () => {
  mount();
  await field("priorità");
  await click("Alta");
  expect(db.update).not.toHaveBeenCalled();
});
it("applica la data scelta solo dopo Salva", async () => {
  mount();
  await field("scadenza");
  fireEvent.change(screen.getByLabelText("Scadenza"), { target: { value: "2027-01-02" } });
  expect(db.update).not.toHaveBeenCalled();
  await click("Salva");
  await waitFor(() => expect(db.update).toHaveBeenCalledWith({ due_date: "2027-01-02" }));
});
it("propone le date vicine senza ripeterle e segna quella scelta", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 20, 12)); // domenica: «Domani» e «Lunedì prossimo» sono lo stesso giorno
  try {
    mount({ due_date: "2026-12-21" });
    await field("scadenza");
    expect(screen.getByRole("button", { name: /^Domani/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^Lunedì prossimo/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Tra una settimana/ }));
    await waitFor(() => expect(db.update).toHaveBeenCalledWith({ due_date: "2026-12-27" }));
  } finally { vi.useRealTimers(); }
});
it("rimuove la data controllando la scadenza precedente", async () => {
  mount({ due_date: "2027-01-02" });
  await field("scadenza");
  await click("Rimuovi data");
  await waitFor(() => expect(db.update).toHaveBeenCalledWith({ due_date: null }));
  expect(db.eq).toHaveBeenCalledWith("due_date", "2027-01-02");
});
it("mantiene il blocco dello stato in attesa", () => {
  mount({ status: "in_attesa", stage: "blocked" });
  expect(screen.queryByLabelText(/Cambia stato/)).toBeNull();
});
it.each(["altra azienda", "altro assegnatario", "sola lettura"])("non espone comandi per %s", mode => {
  if (mode === "altra azienda") db.company = "other";
  if (mode === "altro assegnatario") db.admin = false;
  mount({ assigned_to: "staff" }, mode === "sola lettura");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("link")).toHaveTextContent("Posa");
});
it.each([
  [null, conflict],
  [{ code: "PT409", message: "Approvazione necessaria" }, "Approvazione necessaria"],
] as const)("segnala il conflitto o la dipendenza e aggiorna le righe", async (error, message) => {
  db.save.mockResolvedValueOnce({ data: null, error });
  const { invalidate } = mount();
  await field("stato");
  await click("Fatta");
  await waitFor(() => expect(db.error).toHaveBeenCalledWith(message));
  expect(db.success).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["task-children"] });
});
it("il cerchio completa l'incarico in un clic e lo riapre", async () => {
  mount();
  await click("Segna come fatta · Posa");
  await waitFor(() => expect(db.update).toHaveBeenCalledWith({ status: "completata", completed_at: expect.any(String) }));
  cleanup();
  mount({ status: "completata", stage: "done" });
  await click("Riapri · Posa");
  await waitFor(() => expect(db.update).toHaveBeenLastCalledWith({ status: "da_fare", completed_at: null }));
});

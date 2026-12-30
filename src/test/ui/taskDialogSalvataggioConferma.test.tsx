import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TaskDialog } from "@/components/tasks/TaskDialog";
const state = vi.hoisted(() => ({ update: vi.fn(), insert: vi.fn(), remove: vi.fn(), eq: vi.fn(), result: null as Promise<unknown> | null, error: vi.fn(), log: vi.fn(), mobile: false, readOnly: false, onlyAssigned: false, uffici: [] as object[], canEditOrders: true }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company-demo" }, user: { id: "me" }, profile: { first_name: "Demo", last_name: "Utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ onlyAssigned: state.onlyAssigned, solaLettura: state.readOnly, canViewOrders: true, canEditOrders: state.canEditOrders }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/hooks/useUffici", () => ({ useUfficiAttivi: () => ({ data: state.uffici, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useTaskStatuses", async () => { const { DEFAULT_TASK_STATUS_DEFINITIONS } = await import("@/lib/taskStatuses"); return { useTaskStatuses: () => ({ statuses: DEFAULT_TASK_STATUS_DEFINITIONS }) }; });
vi.mock("@/components/tasks/TaskTemplatePicker", () => ({ TaskTemplatePicker: (): null => null }));
vi.mock("@/components/shared/EntityCustomFieldsSection", () => ({ EntityCustomFieldsSection: (): null => null }));
vi.mock("@/lib/taskActivityLog", () => ({ logTaskActivity: state.log, describeTaskChanges: () => "modificata" }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({
    data: queryKey[0] === "scarico-cantiere-orders-v2"
      ? [{ id: "order-demo", order_code: "DEMO-01", customer_name: "Cliente Demo" }]
      : queryKey[0] === "scarico-order-lookup" ? null : [],
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { error: state.error, success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  q.insert = (payload: unknown) => { state.insert(payload); return q; };
  q.delete = () => { state.remove(); return q; };
  q.update = (payload: unknown) => { state.update(payload); return q; };
  q.eq = (...args: unknown[]) => { state.eq(...args); return q; };
  q.select = () => q;
  q.maybeSingle = () => state.result;
  q.single = () => state.result;
  q.then = (ok: (value: unknown) => unknown) => state.result!.then(ok);
  return q;
} } }));
const task: NonNullable<ComponentProps<typeof TaskDialog>["task"]> = { id: "task-demo", title: "Task dimostrativo", notes: "", status: "da_fare", priority: "normale", due_date: null, assigned_to: null, order_id: null, stock_item_id: null, cost_id: null, contact_id: null, opportunity_id: null, ticket_id: null, category: "generale" };
beforeEach(() => {
  state.update.mockClear(); state.insert.mockClear(); state.remove.mockClear(); state.eq.mockClear(); state.error.mockClear(); state.log.mockReset().mockResolvedValue(undefined);
  state.readOnly = false; state.onlyAssigned = false; state.uffici = [];
  state.mobile = false;
  state.canEditOrders = true;
  state.result = Promise.resolve({ data: { id: "task-demo", title: "Task dimostrativo" }, error: null });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(editing = false) {
  const close = vi.fn(), saved = vi.fn();
  render(<MemoryRouter><TaskDialog open onOpenChange={close} onSaved={saved} task={editing ? task : undefined} defaultOrderId="order-demo" defaultCategory="ordini" /></MemoryRouter>);
  return { close, saved };
}
it("nomina i selettori e protegge il salvataggio e il collegamento alla commessa", async () => {
  let finish!: (value: unknown) => void;
  state.result = new Promise(resolve => { finish = resolve; });
  const { close, saved } = setup();
  expect(screen.getByRole("button", { name: "Crea attività" })).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "Assegna a" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Priorità" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Task dimostrativo" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledTimes(1));
  expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ company_id: "company-demo", order_id: "order-demo" }));
  expect(screen.getByLabelText("Titolo *")).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Salvataggio..." }));
  expect(close).not.toHaveBeenCalled();
  expect(state.insert).toHaveBeenCalledTimes(1);
  finish({ data: { id: "task-demo", title: "Task dimostrativo" }, error: null });
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(close).toHaveBeenCalledWith(false);
});
it("l'eliminazione richiede conferma e Annulla non scrive dati", async () => {
  setup(true);
  const remove = screen.getByRole("button", { name: "Elimina" });
  remove.focus(); fireEvent.click(remove);
  const confirm = await screen.findByRole("alertdialog");
  expect(state.remove).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  await waitFor(() => expect(remove).toHaveFocus());
  expect(state.remove).not.toHaveBeenCalled();
  fireEvent.click(remove);
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Elimina definitivamente" }));
  await waitFor(() => expect(state.remove).toHaveBeenCalledTimes(1));
  expect(state.eq).toHaveBeenCalledWith("company_id", "company-demo");
  expect(state.eq).toHaveBeenCalledWith("id", "task-demo");
});
it("un errore conserva la bozza e permette di riprovare", async () => {
  state.result = Promise.resolve({ data: null, error: { message: "offline" } });
  const { close, saved } = setup();
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Da conservare" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Titolo *")).toHaveValue("Da conservare");
  expect(screen.getByRole("button", { name: "Crea attività" })).toBeEnabled();
  expect(close).not.toHaveBeenCalled(); expect(saved).not.toHaveBeenCalled();
});

it("checklist e ripetizione restano modificabili nella sola bozza con controlli nominati", () => {
  setup();
  fireEvent.click(screen.getByRole("button", { name: "Collegamenti e opzioni" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Testo del nuovo elemento checklist" }), { target: { value: "Controlla misure" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi elemento alla checklist" }));
  expect(screen.getByRole("textbox", { name: "Elemento checklist 1" })).toHaveValue("Controlla misure");
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi elemento checklist 1" }));
  expect(screen.queryByRole("textbox", { name: "Elemento checklist 1" })).toBeNull();
  const advanced = screen.getByRole("button", { name: "Collegamenti e opzioni" });
  if (advanced.getAttribute("aria-expanded") === "false") fireEvent.click(advanced);
  fireEvent.click(screen.getByRole("switch", { name: "Ripetizione" }));
  expect(screen.getByRole("combobox", { name: "Ogni" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Termina il (opz.)" })).toBeInTheDocument();
  expect(state.insert).not.toHaveBeenCalled();
});

it.each([false, true])("collega una commessa con categoria Generale, vista mobile %s", async (mobile) => {
  state.mobile = mobile;
  render(<MemoryRouter><TaskDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const advanced = screen.getByRole("button", { name: "Collegamenti e opzioni" });
  if (advanced.getAttribute("aria-expanded") === "true") fireEvent.click(advanced);
  const orderPicker = screen.getByRole("combobox", { name: "Commessa" });
  fireEvent.click(orderPicker);
  fireEvent.click(await screen.findByRole("option", { name: /DEMO-01/i }));
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Compito di commessa" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
    category: "generale",
    order_id: "order-demo",
    activity_scope: "ufficio",
  })));
});

it("mostra la commessa in sola lettura a chi può consultarla", () => {
  state.canEditOrders = false;
  render(<MemoryRouter><TaskDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  expect(screen.getByRole("combobox", { name: "Commessa" })).toBeDisabled();
});

it.each([false, true])("mantiene i dettagli chiusi e salva da tastiera anche su mobile (%s)", async mobile => {
  state.mobile = mobile;
  const { saved } = setup();
  const title = screen.getByLabelText("Titolo *");
  expect(screen.queryByLabelText("Note")).toBeNull();
  fireEvent.change(title, { target: { value: "Consegna" } });
  const toggle = screen.getByRole("button", { name: "Collegamenti e opzioni" });
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Verificare il DDT" } });
  fireEvent.change(screen.getByLabelText(/Stima ore/), { target: { value: "1.5" } });
  expect(screen.getByLabelText("Testo del nuovo elemento checklist")).toBeTruthy();
  fireEvent.click(toggle);
  fireEvent.keyDown(title, { key: "Enter", isComposing: true });
  expect(state.insert).not.toHaveBeenCalled();
  fireEvent.keyDown(title, { key: "Enter" });
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
    title: "Consegna", notes: "Verificare il DDT", estimated_hours: 1.5, order_id: "order-demo",
  }));
});

it.each(["modifica", "eliminazione"])("nessun evento o successo se la %s non interessa righe", async operation => {
  state.result = Promise.resolve({ data: null, error: null });
  const saved = vi.fn(), close = vi.fn();
  const version = "2026-10-10T12:00:00Z";
  render(<MemoryRouter><TaskDialog open task={{ ...task, updated_at: version }} onSaved={saved} onOpenChange={close} /></MemoryRouter>);
  if (operation === "modifica") {
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  } else {
    fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Elimina definitivamente" }));
  }
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  expect(state.eq).toHaveBeenCalledWith("updated_at", version);
  expect(state.log).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("correggere il titolo di una attività chiusa conserva la data di chiusura", async () => {
  const saved = vi.fn();
  render(<MemoryRouter><TaskDialog open task={{ ...task, status: "completata", completed_at: "2026-01-02T00:00:00Z" }} onSaved={saved} onOpenChange={vi.fn()} /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Controllo" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(state.update.mock.calls[0][0]).not.toHaveProperty("completed_at");
});

it("un aggiornamento esterno non sovrascrive la bozza né la versione originale", async () => {
  const editor = (version: string) => <MemoryRouter><TaskDialog open task={{ ...task, updated_at: version }} onSaved={vi.fn()} onOpenChange={vi.fn()} /></MemoryRouter>;
  const view = render(editor("2026-01-01T10:00:00Z"));
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Bozza locale" } });
  view.rerender(editor("2026-01-02T10:00:00Z"));
  expect(screen.getByLabelText("Titolo *")).toHaveValue("Bozza locale");
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(state.eq).toHaveBeenCalledWith("updated_at", "2026-01-01T10:00:00Z"));
});

it("in sola lettura impedisce scritture anche da tastiera", () => {
  state.readOnly = true;
  setup(true);
  expect(screen.queryByRole("button", { name: "Elimina" })).toBeNull();
  expect(screen.getByRole("button", { name: "Salva modifiche" })).toBeDisabled();
  expect(screen.getByLabelText("Titolo *")).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText("Titolo *"), { key: "Enter" });
  expect(state.update).not.toHaveBeenCalled();
});

it("in creazione da contatto il vincolo personale prevale sul suggerimento iniziale", async () => {
  state.onlyAssigned = true;
  render(<MemoryRouter><TaskDialog open defaultContactId="contact" defaultAssignedTo="other" onSaved={vi.fn()} onOpenChange={vi.fn()} /></MemoryRouter>);
  expect(screen.getByRole("combobox", { name: "Assegna a" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Richiamare" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ assigned_to: "me", contact_id: "contact" })));
});

it("dalle schede crea con la finestra leggera: chi, quando e commessa in vista, senza aprire sezioni", async () => {
  render(<MemoryRouter><TaskDialog workspace open defaultAssignedTo="me" onSaved={vi.fn()} onOpenChange={vi.fn()} /></MemoryRouter>);
  expect(screen.getByRole("dialog")).toHaveClass("task-create-dialog");
  expect(screen.queryByRole("button", { name: "Per me" })).toBeNull();
  for (const nome of ["Assegna a", "Commessa", "Priorità", "Categoria", "Ripetizione"])
    expect(screen.getByRole("combobox", { name: nome }), nome).toBeInTheDocument();
  // Niente esempio al posto del titolo: era enorme e sembrava un testo già scritto.
  expect(screen.getByLabelText("Titolo *")).not.toHaveAttribute("placeholder");
  // Senza aree lo si dice, con la strada per crearle, solo a chi apre il campo.
  expect(screen.queryByRole("combobox", { name: "Area / Ufficio" })).toBeNull();
  expect(screen.queryByText(/Nessuna area attiva disponibile/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Area / Ufficio" }));
  expect(await screen.findByText(/Nessuna area attiva disponibile/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Area / Ufficio" }));
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Controllo" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ title: "Controllo", assigned_to: "me" })));
});

it("dalla commessa la nomina sotto il titolo e salva area, scadenza e voce della lista rimasta nel campo", async () => {
  state.uffici = [{ id: "tecnico", nome: "Ufficio tecnico", attivo: true, membri: ["me"] }];
  render(<MemoryRouter><TaskDialog workspace open contesto="DEMO-01 · Cliente Demo" defaultOrderId="order-demo" defaultAssignedTo="altro" onSaved={vi.fn()} onOpenChange={vi.fn()} /></MemoryRouter>);
  // Sotto il titolo e nel campo «Commessa»: già scelta, in vista, e non si cambia per sbaglio.
  expect(screen.getAllByText("DEMO-01 · Cliente Demo")).toHaveLength(2);
  expect(screen.queryByRole("combobox", { name: "Commessa" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Area / Ufficio" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Ufficio tecnico" }));
  fireEvent.click(screen.getByRole("button", { name: "Oggi" }));
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Ordinare il gres" } });
  fireEvent.change(screen.getByPlaceholderText("Aggiungi elemento checklist..."), { target: { value: "Chiedere i campioni" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  // Chi non fa parte dell'area non resta assegnato: il database rifiuterebbe.
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
    title: "Ordinare il gres", order_id: "order-demo", ufficio_id: "tecnico", assigned_to: null, due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  })));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith([expect.objectContaining({ title: "Chiedere i campioni" })]));
});

it("«Crea e aggiungi un’altra» salva, svuota il titolo e resta aperta con la stessa commessa", async () => {
  const close = vi.fn(), saved = vi.fn();
  render(<MemoryRouter><TaskDialog workspace open defaultOrderId="order-demo" defaultAssignedTo="me" onSaved={saved} onOpenChange={close} /></MemoryRouter>);
  const titolo = screen.getByLabelText("Titolo *");
  fireEvent.change(titolo, { target: { value: "Prima" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea e aggiungi un’altra" }));
  await waitFor(() => expect(titolo).toHaveValue(""));
  await waitFor(() => expect(titolo).toHaveFocus());
  expect(saved).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  fireEvent.change(titolo, { target: { value: "Seconda" } });
  fireEvent.keyDown(titolo, { key: "Enter" });
  await waitFor(() => expect(state.insert).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Seconda", order_id: "order-demo" })));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
});

it("chiudere con un titolo scritto chiede conferma; da vuota si chiude subito", async () => {
  // Fuori dall'app non c'è la finestra di conferma: useConfirm ripiega su window.confirm.
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { close } = setup();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(ask).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Da non perdere" } });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  expect(close).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Titolo *")).toHaveValue("Da non perdere");
  ask.mockReturnValue(true);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
  ask.mockRestore();
});

it("salva la verifica immobiliare con responsabile, commessa e scadenza", async () => {
  render(<MemoryRouter><TaskDialog workspace open defaultOrderId="order-demo" defaultAssignedTo="me"
    anomaliaCommessa={{ titolo:"A3 · verificare saldo rogito", scadenza:"2027-01-02" }}
    onSaved={vi.fn()} onOpenChange={vi.fn()} /></MemoryRouter>);
  expect(screen.getByLabelText("Titolo *")).toHaveValue("A3 · verificare saldo rogito");
  fireEvent.click(screen.getByRole("button", { name:"Crea attività" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
    title:"A3 · verificare saldo rogito", order_id:"order-demo", assigned_to:"me", due_date:"2027-01-02",
  })));
});

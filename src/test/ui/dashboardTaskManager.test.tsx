import "@testing-library/jest-dom/vitest";
import { setupRadixMenus, scegliNelMenu } from "@/test/helpers/radixMenus";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, useNavigate } from "react-router-dom";
import AttivitaStaff, { MieAttivita, TeamTaskPulse, TabAttivita } from "@/pages/azienda/AttivitaStaff";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

setupRadixMenus();
const state = vi.hoisted(() => ({
  tasks: [] as import("@/lib/attivita/dashboardTasks").DashboardTask[], role: "company_admin", readonly: false, teamPermission: true, mailCount: 0, reportPermission: false, permissionsLoading: false,
  mobile: false, fail: false, calls: [] as { method: string; args: unknown[] }[],
  success: vi.fn(), error: vi.fn(), extraStatuses: [] as import("@/lib/taskStatuses").TaskStatusDefinition[],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" }, effectiveCompany: { id: "company" }, role: state.role }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: state.role === "company_admin", canViewTeamTasks: state.teamPermission, canViewAllTeamCalendar: true, isLoading: state.permissionsLoading, canViewOrders: true, solaLettura: state.readonly, canViewMarketingContacts: false, canViewMarketingOpportunities: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [{ id: "anna", first_name: "Anna", last_name: "Rossi" }, { id: "outsider", first_name: "Persona", last_name: "Esterna" }] }) }));
vi.mock("@/hooks/useUffici", () => ({ useUfficiAttivi: () => ({ data: [{ id: "office", nome: "Tecnica", membri: ["me", "anna"] }], isError: false }) }));
vi.mock("@/hooks/useDashboardTasks", () => ({ useDashboardTasks: () => ({ data: state.tasks, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: [...DEFAULT_TASK_STATUS_DEFINITIONS, ...state.extraStatuses] }) }));
vi.mock("sonner", () => ({ toast: { success: state.success, error: state.error } }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: ({ value, onChange, disabled, id }: { id?: string; value?: string; disabled?: boolean; onChange: (id: string) => void }) => <button type="button" id={id} role="combobox" aria-label="Commessa" disabled={disabled} onClick={() => onChange("order-demo")}>{value || "Scegli commessa"}</button> }));
vi.mock("@/components/tasks/CollegaAttivitaPicker", () => ({ CollegaAttivitaPicker: () => <div>Collegamento attività</div>, etichettaCollegamento: (t: {contatto?: {first_name:string;last_name:string}}) => t.contatto ? {testo: t.contatto.first_name+" "+t.contatto.last_name,icona:"contatto"} : null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => { state.calls.push({method: "rpc",args}); return Promise.resolve(state.fail ? {error:{message:"Già in carico"}} : {data:args[0] === "registro_accesso" ? state.reportPermission : args[0] === "attivita_posta" && state.mailCount ? [{total:state.mailCount}] : args[0] === "attivita_posta" || args[0] === "operazioni_eccezioni_elenco" ? [] : "task",error:null}); }, from: () => {
  const builder: Record<string, unknown> = {};
  for (const method of ["insert", "update", "delete", "eq", "in", "select"]) builder[method] = (...args: unknown[]) => { state.calls.push({ method, args }); return builder; };
  const reply = () => state.fail ? { data: null as null, error: { message: "Salvataggio rifiutato" } } : { data: { id: "task" }, error: null as null };
  builder.single = () => Promise.resolve(reply());
  builder.maybeSingle = builder.single;
  builder.then = (ok: (value: unknown) => unknown) => Promise.resolve(reply()).then(ok);
  return builder;
} } }));

Object.assign(Element.prototype, { hasPointerCapture: () => false, releasePointerCapture: () => {}, setPointerCapture: () => {}, scrollIntoView: () => {} });
function task(id: string, extra: Partial<DashboardTask> = {}): DashboardTask {
  return { id, title: `Attività ${id}`, notes: null, category: "altro", status: "da_fare", priority: "normale", assigned_to: "me", due_date: "2026-10-14", created_by: "me", order_id: null, stock_item_id: null, contact_id: null, opportunity_id: null, completed_at: null, order: null, stock_item: null, contatto: null, opportunita: null, assignee: null, ...extra };
}
function Page({ date = null, request = null, filter }: { date?: string | null; request?: { id: string; requestId: number } | null; filter?: import("@/lib/attivita/dashboardTasks").DashboardTaskFilter }) {
  const [selected, setSelected] = useState(date);
  return <MieAttivita filter={filter} calendarDate={selected} onCalendarDateClear={() => setSelected(null)} openTaskRequest={request} />;
}
function page(props = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={client}><Page {...props} /></QueryClientProvider></MemoryRouter>);
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 9, 14, 12));
  state.tasks = [task("today"), task("old", { due_date: "2026-10-13" }), task("other", { assigned_to: "other" })];
  state.role = "company_admin"; state.readonly = false; state.teamPermission = true; state.mailCount = 0; state.reportPermission = false; state.permissionsLoading = false; state.mobile = false; state.fail = false; state.calls = []; state.extraStatuses = []; state.success.mockClear(); state.error.mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Task manager della Dashboard", () => {
  it("apre le eccezioni operative dell’azienda dalla pagina Attività", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter initialEntries={["/azienda/attivita?tab=eccezioni"]}><QueryClientProvider client={client}><AttivitaStaff /></QueryClientProvider></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Report" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Regia" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Eccezioni" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Nessuna attività aperta.")).toBeVisible();
    expect(state.calls).toContainEqual({ method: "rpc", args: ["operazioni_eccezioni_elenco", {
      p_company: "company", p_tipo: null, p_chiuse: false, p_commessa: null, p_offset: 0,
    }] });
  });
  it("il riepilogo esterno applica il filtro e riparte dalla prima pagina", () => {
    state.tasks = [...Array.from({ length: 25 }, (_, i) => task(`old-${i}`, { due_date: "2026-10-13" })), task("today")];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (filter: import("@/lib/attivita/dashboardTasks").DashboardTaskFilter) => <MemoryRouter><QueryClientProvider client={client}><Page filter={filter} /></QueryClientProvider></MemoryRouter>;
    const { rerender } = render(view("tutte"));
    fireEvent.click(screen.getByRole("button", { name: "Successive" }));
    rerender(view("oggi"));
    expect(screen.getByRole("button", { name: /^Oggi/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("1–1 di 1 attività")).toBeNull();
    expect(screen.queryByRole("button", { name: "Attività old-0" })).toBeNull();
    rerender(view("scadute"));
    expect(screen.getByText("1–20 di 25 attività")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attività today" })).toBeNull();
  });
  it("il modulo espone il nome dei selettori e l'aggiunta rapida è etichettata", () => {
    page();
    expect(screen.getByRole("textbox", { name: "Titolo della nuova attività rapida" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Attività today" }));
    for (const name of ["Assegna a", "Priorità", "Categoria", "Stato"]) expect(screen.getByRole("combobox", { name })).toBeTruthy();
  });

  it("Oggi non comprende le scadute e la vista iniziale resta Aperte", () => {
    page(); expect(screen.getByRole("button", { name: /^Aperte/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Oggi/ }));
    expect(screen.getByRole("button", { name: "Attività today" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attività old" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Attività other" })).toBeNull();
  });
  it("la data scelta non scavalca assegnatario e ricerca", () => {
    page({ date: "2026-10-14" });
    expect(screen.queryByRole("button", { name: "Attività other" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca attività" }), { target: { value: "other" } });
    expect(screen.queryByRole("button", { name: "Attività today" })).toBeNull();
  });
  it("cambiare un filtro temporale rimuove la selezione del calendario", () => {
    page({ date: "2026-10-14" }); fireEvent.click(screen.getByRole("button", { name: /^Scadute/ }));
    expect(screen.getByRole("button", { name: "Attività old" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attività today" })).toBeNull();
  });
  it("la lista è paginata senza falsificare il totale", () => {
    state.tasks = Array.from({ length: 25 }, (_, i) => task(`${i}`)); page();
    expect(screen.getByText("1–20 di 25 attività")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Attività \d+$/ })).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Successive" }));
    expect(screen.getByText("21–25 di 25 attività")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Attività \d+$/ })).toHaveLength(5);
  });
  it("una nuova ricerca riparte dalla prima pagina", () => {
    state.tasks = Array.from({ length: 25 }, (_, i) => task(`${i}`)); page();
    fireEvent.click(screen.getByRole("button", { name: "Successive" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca attività" }), { target: { value: "Attività" } });
    expect(screen.getByText("1–20 di 25 attività")).toBeTruthy();
  });
  it("sul telefono la riga dice solo quello che serve", () => {
    state.mobile = true;
    state.tasks = [task("old", { due_date: "2026-10-13", order_id: "order", order: { order_code: "ORD-1" } }), task("urgente", { priority: "urgente", status: "in_corso" })]; page();
    const riga = (nome: string) => screen.getByRole("button", { name: nome }).parentElement!;
    expect(riga("Attività old")).toHaveTextContent("13 ott −1 gg");
    expect(within(riga("Attività old")).getByRole("link", { name: "ORD-1" })).toHaveAttribute("href", "/azienda/ordini/order");
    expect(within(riga("Attività old")).queryByText("Da fare")).toBeNull();
    expect(within(riga("Attività old")).queryByText("Normale")).toBeNull();
    expect(within(riga("Attività urgente")).getByText("Urgente")).toBeVisible();
    expect(within(riga("Attività urgente")).getByText("In corso")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Azioni attività" })).toHaveLength(2);
  });
  it("sul telefono l'attività di un'area si può prendere in carico dalla riga", () => {
    state.mobile = true; state.tasks = [task("area", { ufficio_id: "office", assigned_to: null, area_mia: true })]; page();
    fireEvent.click(screen.getByRole("button", { name: "Me ne occupo io" }));
    expect(state.calls.some(c => c.method === "rpc")).toBe(true);
  });
  it("la riga apre il dettaglio corretto e le commesse hanno identificativi reali", () => {
    state.tasks = [task("linked", { order_id: "order", order: { order_code: "ORD-1" } })]; page();
    expect(screen.getByRole("link", { name: /ORD-1/ }).getAttribute("href")).toBe("/azienda/ordini/order");
    fireEvent.click(screen.getByRole("button", { name: "Attività linked" }));
    expect((within(screen.getByRole("dialog")).getByLabelText("Titolo *") as HTMLInputElement).value).toBe("Attività linked");
    fireEvent.pointerDown(within(screen.getByRole("dialog")).getByRole("button", { name: "Altre azioni" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(screen.getByRole("menuitem", { name: "Apri Attività del team" }).getAttribute("href")).toBe("/azienda/attivita?tab=regia&attivita=linked");
  });
  it("un evento dell'agenda apre la stessa attività nel modulo", async () => {
    page({ request: { id: "today", requestId: 1 } });
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    expect((screen.getByLabelText("Titolo *") as HTMLInputElement).value).toBe("Attività today");
  });
  it.each(["company_admin", "company_staff"])("la lista personale di %s esclude le attività altrui anche con permesso team", role => {
    state.role = role; page();
    expect(screen.queryByRole("button", { name: "Attività other" })).toBeNull();
    expect(screen.getByRole("heading", { name: /^Le mie attività/ })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Di chi" })).toBeNull();
  });
  it("un collegamento ad attività altrui non apre il modulo personale", async () => {
    page({ request: { id: "other", requestId: 1 } });
    await Promise.resolve();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("la sola lettura disabilita la creazione e l’avanzamento degli stati", () => {
    state.readonly = true; page();
    expect(screen.getAllByRole("button", { name: "Nuova attività" }).every(b => (b as HTMLButtonElement).disabled)).toBe(true);
    expect((screen.getByRole("button", { name: /Passa a .*: Attività today/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("rispetta il passaggio di revisione della Regia e conferma la riga salvata", async () => {
    state.tasks = [{ ...task("today"), updated_at: "2026-10-10T10:00:00Z" } as DashboardTask];
    page(); fireEvent.click(screen.getByRole("button", { name: /Passa a .*: Attività today/ }));
    await waitFor(() => expect(state.success).toHaveBeenCalledWith("In revisione: Attività today", expect.objectContaining({ action: expect.objectContaining({ label: "Annulla" }) })));
    expect(state.calls.find(c => c.method === "update")?.args[0]).toEqual({ status: "in_revisione", completed_at: null });
    expect(state.calls).toContainEqual({ method: "eq", args: ["company_id", "company"] });
    expect(state.calls).toContainEqual({ method: "eq", args: ["updated_at", "2026-10-10T10:00:00Z"] });
    // Prima dalla riga non restava traccia: ora finisce nella cronologia della scheda, come dalla pagina del team.
    expect(state.calls.find(c => c.args[0] === "log_activity")?.args[1]).toMatchObject({ p_target_id: "today", p_event_type: expect.any(String) });
  });
  it("le attività in attesa non si avanzano manualmente e non diventano scadute", () => {
    state.tasks = [task("waiting", { status: "in_attesa", due_date: "2026-10-01" })]; page();
    expect((screen.getByRole("button", { name: "Attività in attesa: Attività waiting" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Scadute/ }));
    expect(screen.queryByRole("button", { name: "Attività waiting" })).toBeNull();
  });
  it("un errore di salvataggio conserva modulo e titolo senza una falsa conferma", async () => {
    state.fail = true; page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
    fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Bozza da conservare" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
    await waitFor(() => expect(state.error).toHaveBeenCalled());
    expect((screen.getByLabelText("Titolo *") as HTMLInputElement).value).toBe("Bozza da conservare");
    expect(state.success).not.toHaveBeenCalled();
  });
  it("l'aggiunta rapida usa la data del calendario e conserva il testo in caso di errore", async () => {
    state.fail = true; page({ date: "2026-10-15" });
    fireEvent.change(screen.getByPlaceholderText("Aggiungi attività…"), { target: { value: "Consegna" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi attività rapida" }));
    await waitFor(() => expect(state.error).toHaveBeenCalled());
    expect(state.calls.find(c => c.method === "insert")?.args[0]).toMatchObject({ due_date: "2026-10-15", assigned_to: "me", company_id: "company" });
    expect((screen.getByPlaceholderText("Aggiungi attività…") as HTMLInputElement).value).toBe("Consegna");
  });
  it("l’admin crea una nuova attività per la persona selezionata", async () => {
    page({ date: "2026-10-15" });
    fireEvent.change(screen.getByPlaceholderText("Aggiungi attività…"), { target: { value: "Consegna squadra" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi attività rapida" }));
    await waitFor(() => expect(state.success).toHaveBeenCalled());
    expect(state.calls.find(c => c.method === "insert")?.args[0]).toMatchObject({ assigned_to: "me", due_date: "2026-10-15", company_id: "company" });
  });
  it("un non-admin aggiorna solo la propria attività nella propria azienda", async () => {
    state.role = "company_staff"; page(); fireEvent.click(screen.getByRole("button", { name: /Passa a .*: Attività today/ }));
    await waitFor(() => expect(state.success).toHaveBeenCalled());
    expect(state.calls).toContainEqual({ method: "eq", args: ["company_id", "company"] });
    expect(state.calls).toContainEqual({ method: "eq", args: ["assigned_to", "me"] });
  });
});

describe("Priorità team e visibilità", () => {
  it.each([false, true])("lo staff senza permesso team non vede dati cached (caricamento permessi: %s)", loading => {
    state.role = "company_staff"; state.teamPermission = false; state.permissionsLoading = loading;
    render(<MemoryRouter><TeamTaskPulse compact /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "Priorità del team" })).toBeNull();
    expect(screen.queryByText("Attività other")).toBeNull();
  });
  it("il permesso calendario team non concede le priorità del team", () => {
    state.role = "company_staff"; state.teamPermission = false;
    render(<MemoryRouter><TeamTaskPulse compact /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Apri Attività del team" })).toBeNull();
  });
  it("lo staff col permesso dedicato vede il riepilogo team separato", () => {
    state.role = "company_staff"; state.teamPermission = true;
    render(<MemoryRouter><TeamTaskPulse compact /></MemoryRouter>);
    expect(screen.getByRole("region", { name: "Priorità del team" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Apri Attività del team" }).getAttribute("href")).toBe("/azienda/attivita?tab=regia");
    expect(screen.queryByRole("button", { name: /Passa a/ })).toBeNull();
  });
});

describe("Attività condivise dell’area", () => {
 it("mostra la coda di area insieme alle proprie e prende in carico con RPC personale", async () => {
  state.role="company_staff"; state.teamPermission=false;
  state.tasks=[task("shared",{assigned_to:null,ufficio_id:"office",area_mia:true}),task("outside",{assigned_to:"other",area_mia:false})];
  page(); expect(screen.getByRole("button",{name:"Attività shared"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Attività outside"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Me ne occupo io"}));
  await waitFor(()=>expect(state.calls.some(c=>c.method==="rpc" && c.args[0]==="attivita_prendi_in_carico" && JSON.stringify(c.args[1])===JSON.stringify({p_task:"shared",p_rilascia:false}))).toBe(true));
 });
 it("non propone sottrazione o rilascio di un’attività già presa da un collega", () => {
  state.tasks=[task("claimed",{assigned_to:"other",ufficio_id:"office",area_mia:true})]; page();
  expect(screen.getByRole("button",{name:"Attività claimed"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Me ne occupo io"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Rilascia all’area"})).toBeNull();
 });
 it("in sola lettura si consulta l’area senza poterla prendere in carico", () => {
  state.readonly=true;state.tasks=[task("shared",{assigned_to:null,ufficio_id:"office",area_mia:true})];page();
  expect(screen.getByRole("button",{name:"Attività shared"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Me ne occupo io"})).toBeNull();
 });
});

it("la creazione dalla dashboard conserva area e membro scelto", async () => {
  page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Controllare ordine" } });
  await scegliNelMenu("Area / Ufficio", "Tecnica");
  expect(screen.getByRole("combobox", { name: "Assegna a" })).toHaveTextContent("Da prendere in carico");
  await scegliNelMenu("Assegna a", "Anna Rossi");
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.calls.find(c => c.method === "insert")?.args[0]).toMatchObject({ ufficio_id: "office", assigned_to: "anna" }));
});
it("modificare un’attività d’area senza assegnatario non la prende in carico automaticamente", async () => {
  state.tasks = [task("area", { ufficio_id: "office", assigned_to: null, area_mia: true })];
  page(); fireEvent.click(screen.getByRole("button", { name: "Attività area" }));
  expect(screen.getByRole("combobox", { name: "Assegna a" })).toHaveTextContent("Da prendere in carico");
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(state.calls.some(c => c.method === "update")).toBe(true));
  const patch = state.calls.find(c => c.method === "update")?.args[0];
  expect(patch).not.toHaveProperty("assigned_to");
});

it("un doppio invio del modulo crea una sola attività", async () => {
  page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Una sola attività" } });
  const form = document.getElementById("attivita-modulo")!;
  act(() => { fireEvent.submit(form); fireEvent.submit(form); });
  await waitFor(() => expect(state.calls.filter(c => c.method === "insert")).toHaveLength(1));
});

it("«Crea e aggiungi un’altra» lascia aperta la scheda; Invio preme invece «Crea attività»", async () => {
  page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
  const titolo = screen.getByLabelText("Titolo *");
  fireEvent.change(titolo, { target: { value: "Prima" } });
  const ancora = screen.getByRole("button", { name: "Crea e aggiungi un’altra" });
  // Con un secondo pulsante di invio il tasto Invio sceglierebbe quello, e la scheda non si chiuderebbe mai.
  expect(ancora).toHaveAttribute("type", "button");
  fireEvent.click(ancora);
  await waitFor(() => expect(titolo).toHaveValue(""));
  await waitFor(() => expect(titolo).toHaveFocus());
  expect(state.calls.filter(c => c.method === "insert")).toHaveLength(1);
  fireEvent.change(titolo, { target: { value: "Seconda" } });
  fireEvent.submit(document.getElementById("attivita-modulo")!);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.calls.filter(c => c.method === "insert")).toHaveLength(2);
}, 30000);

it("collega una nuova attività alla commessa e la destina all’Ufficio", async () => {
  page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Controllare conferma materiali" } });
  // In vista accanto a persona e scadenza, senza aprire sezioni.
  fireEvent.click(screen.getByRole("combobox", { name: "Commessa" }));
  expect(screen.queryByRole("link", { name: "Apri ufficio" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.calls.find(c => c.method === "insert")?.args[0]).toMatchObject({ order_id: "order-demo", activity_scope: "ufficio", office_stage: "altro", assigned_to: "me", category: "ordini" }));
  expect(state.calls.filter(c => c.method === "insert")).toHaveLength(1);
});
it("aggiunge la commessa a un’attività esistente mantenendo il collegamento CRM e la sua identità", async () => {
  state.tasks = [task("crm", { contact_id: "contatto", contatto: { id: "contatto", first_name: "Anna", last_name: "Rossi" } })];
  page(); fireEvent.click(screen.getByRole("button", { name: "Attività crm" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Commessa" }));
  expect(screen.getByRole("link", { name: "Apri ufficio" })).toHaveAttribute("href", "/azienda/ordini/order-demo?tab=cantiere&vista_cantiere=ufficio");
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(state.calls.find(c => c.method === "update")?.args[0]).toMatchObject({ order_id: "order-demo", activity_scope: "ufficio", contact_id: "contatto" }));
  expect(state.calls).toContainEqual({ method: "eq", args: ["id", "crm"] });
  expect(state.calls.filter(c => c.method === "insert")).toHaveLength(0);
});
it("rimuovere la commessa dalla bozza mantiene l’attività generale", async () => {
  page(); fireEvent.click(screen.getAllByRole("button", { name: "Nuova attività" })[0]);
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Attività senza commessa" } });
  fireEvent.click(screen.getByRole("combobox", { name: "Commessa" }));
  fireEvent.click(screen.getByRole("button", { name: "Togli il collegamento alla commessa" }));
  fireEvent.click(screen.getByRole("button", { name: "Crea attività" }));
  await waitFor(() => expect(state.calls.find(c => c.method === "insert")?.args[0]).toMatchObject({ order_id: null, activity_scope: "generale" }));
});

it("mostra il carico anche quando tutte le attività sono in attesa", () => {
  state.role = "company_admin";
  state.tasks = [task("blocked", { status: "in_attesa", estimated_hours: 4, assignee: { first_name: "Mara", last_name: "Rossi" } })];
  render(<MemoryRouter><TeamTaskPulse compact /></MemoryRouter>);
  expect(screen.getByText("Carico delle attività aperte")).toBeTruthy();
  expect(screen.getByText("Mara Rossi")).toBeTruthy();
  expect(screen.getByText("Ore previste").nextElementSibling?.textContent).toBe("4");
  expect(screen.getByText("Ore registrate").nextElementSibling?.textContent).toBe("—");
});

it("passa da Progetti a Pipeline mantenendo filtro e attività della squadra", async () => {
  const { VisteLavoro } = await import("@/components/attivita/VisteLavoro");
  state.tasks = [
    task("cantiere", { order_id: "a", order: { order_code: "ALFA" } }),
    task("squadra", { assigned_to: "other", order_id: "b", order: { order_code: "BETA" } }),
    task("interna"),
  ];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["tasks", "internal", "company", "me"], { list: [], byTask: new Map() });
  const open = vi.fn();
  const view = (mode: "progetti" | "pipeline") => <MemoryRouter><QueryClientProvider client={client}>
    <VisteLavoro mode={mode} companyId="company" userId="me" admin team readOnly={false}
      busy={false} canOpenOffice={false} canLink open={open} create={vi.fn()} cambia={vi.fn()} />
  </QueryClientProvider></MemoryRouter>;
  const page = render(view("progetti"));
  for (const row of state.tasks) expect(screen.getByText(row.title)).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "beta" } });
  expect(screen.queryByText("Attività cantiere")).toBeNull();
  page.rerender(view("pipeline"));
  expect(screen.queryByText("Attività interna")).toBeNull();
  fireEvent.click(screen.getByText("Attività squadra"));
  expect(open).toHaveBeenCalledWith(state.tasks[1]);
}, 30000);
it('P0 cambio di area deve disabilitare Fatte per la riga nascosta',async()=>{
 state.tasks=[task('solo'),task('area',{ufficio_id:'office',area_mia:true})]
 page()
 fireEvent.keyDown(screen.getByRole('button',{name:'Filtri'}),{key:'Enter'})
 fireEvent.click(await screen.findByText('Seleziona più attività'))
 await scegliNelMenu('Ambito attività','Senza area')
 fireEvent.click(screen.getByLabelText('Seleziona le attività gestibili di questa pagina'))
 expect(screen.getByText('1 selezionata')).toBeVisible()
 await scegliNelMenu('Ambito attività','Tecnica')
 expect(screen.queryByText('Attività solo')).toBeNull()
 expect(screen.getByText('Attività area')).toBeVisible()
 const btn=screen.getByRole('button',{name:'Fatte'})
 expect(btn).toBeDisabled()
 fireEvent.click(btn)
 expect(state.calls.some(c => c.method === 'in')).toBe(false)
 await scegliNelMenu('Ambito attività','Senza area')
 expect(screen.getByRole('button',{name:'Fatte'})).toBeDisabled()
})

it("dopo un errore il nuovo tentativo rapido riusa lo stesso ID e la stessa area", async () => {
  state.fail = true;
  page();
  await scegliNelMenu("Ambito attività", "Tecnica");
  fireEvent.change(screen.getByPlaceholderText("Aggiungi attività…"), {target:{value:"Rilievo"}});
  const submit = screen.getByRole("button", {name:"Aggiungi attività rapida"});
  fireEvent.click(submit);
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  await waitFor(() => expect(submit).toBeEnabled());
  state.fail = false;
  fireEvent.click(submit);
  await waitFor(() => expect(state.success).toHaveBeenCalled());
  const attempts = state.calls.filter(c=>c.method==="insert").map(c=>c.args[0]);
  expect(attempts[0]).toMatchObject({id:expect.any(String),ufficio_id:"office",assigned_to:"me"});
  expect(attempts[1]).toEqual(attempts[0]);
});
it("Assegnate a me comprende la doppia assegnazione e nasconde la coda libera", async () => {
  state.tasks=[task("mia",{ufficio_id:"office",area_mia:true}),task("libera",{ufficio_id:"office",area_mia:true,assigned_to:null})];
  page();
  await scegliNelMenu("Ambito attività","Assegnate a me");
  expect(screen.getByText("Attività mia")).toBeVisible();
  expect(screen.queryByText("Attività libera")).toBeNull();
});

it("Indietro dalla commessa ripristina la ricerca e la riga di partenza", () => {
  state.tasks = [task("linked", { order_id: "order", order: { order_code: "ORD-1" } })];
  function Back() { const go = useNavigate(); return <button onClick={() => go(-1)}>Torna</button>; }
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><Routes>
    <Route path="/" element={<Page />} />
    <Route path="/azienda/ordini/order" element={<Back />} />
  </Routes></QueryClientProvider></MemoryRouter>);
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca attività" }), {target:{value:"linked"}});
  fireEvent.click(screen.getByRole("link",{name:"ORD-1"}));
  fireEvent.click(screen.getByText("Torna"));
  expect(screen.getByRole("searchbox", { name: "Cerca attività" })).toHaveValue("linked");
  expect(screen.getByRole("button",{name:"Attività linked"})).toHaveFocus();
});

it("incrocia priorità e ricerca prima della paginazione e ripristina l'elenco", () => {
  state.tasks = [...Array.from({ length: 25 }, (_, i) => task(String(i))), task("posa", { priority: "urgente" }),
    task("fuori", { assigned_to: "other", priority: "urgente" })];
  page();
  fireEvent.change(screen.getByRole("combobox", { name: "Filtro priorità" }), { target: { value: "urgente" } });
  expect(screen.getByRole("button", { name: "Attività posa" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Attività fuori" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Attività 1" })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca attività" }), { target: { value: "inesistente" } });
  expect(screen.queryByRole("button", { name: "Attività posa" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
  expect(screen.getByRole("combobox", { name: "Filtro priorità" })).toHaveValue("all");
  expect(screen.getByRole("searchbox", { name: "Cerca attività" })).toHaveValue("");
  expect(screen.getByRole("button", { name: "Attività 1" })).toBeVisible();
});

it("naviga dalla prima attività alla successiva e protegge le modifiche locali",()=>{
 state.tasks=[task("A"),task("B")];page();
 const first=screen.getAllByRole("button",{name:/^Attività [AB]$/})[0];
 const title=first.textContent;
 fireEvent.click(first);
 fireEvent.click(screen.getByRole("button",{name:"Attività successiva"}));
 const field=screen.getByLabelText("Titolo *") as HTMLInputElement;
 expect(field.value).not.toBe(title);
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 try{
 fireEvent.change(field,{target:{value:"Bozza locale"}});
 fireEvent.click(screen.getByRole("button",{name:"Attività precedente"}));
 expect(confirm).toHaveBeenCalled();expect(field.value).toBe("Bozza locale");
 }finally{confirm.mockRestore()}
});

vi.mock("@/hooks/useWeatherForecast",()=>({useWeatherForecast:()=>({data:new Map()})}));
vi.mock("@/components/attivita/DashboardAgenda",()=>({DashboardAgenda:()=> <div data-testid="agenda-panel"/>}));
vi.mock("@/components/campo/DaApprovareCantieri",()=>({DaApprovareChip:(): null => null,DaApprovareCantieri:(): null => null}));
vi.mock("@/components/campo/CantieriTecniciLink",()=>({CantieriTecniciLink:(): null => null}));
vi.mock("@/components/email-ai/DocumentiDaConfermareBox",()=>({DocumentiDaConfermareBox:(): null => null}));
vi.mock("@/components/documentiAzienda/ScadenzeDittaBox",()=>({ScadenzeDittaBox:(): null => null}));
it.each(["","?vista=elenco","?vista=agenda"])("mostra l'agenda personale al primo posto con %s",query=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter initialEntries={["/azienda/attivita"+query]}><QueryClientProvider client={client}><TabAttivita/></QueryClientProvider></MemoryRouter>);
  const nav=within(screen.getByRole("navigation",{name:"Attività"}));
  expect(nav.getAllByRole("button")[0]).toHaveAccessibleName("Le mie attività");
  expect(nav.getAllByRole("button")[0]).toHaveAttribute("aria-pressed","true");
  expect(nav.queryByText("Elenco")).toBeNull();
  expect(nav.queryByText("Squadra")).toBeNull();
  expect(screen.getByTestId("agenda-panel")).toBeVisible();
  expect(screen.getByRole("button",{name:"Attività today"})).toBeVisible();
});

it("sopra l'elenco il calendario nasce chiuso e si apre con un tocco", () => {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter initialEntries={["/azienda/attivita"]}><QueryClientProvider client={client}><TabAttivita/></QueryClientProvider></MemoryRouter>);
  const apri = screen.getAllByRole("button",{name:"Calendario"}).at(-1)!;
  expect(apri).toHaveAttribute("aria-expanded","false");
  fireEvent.click(apri);
  expect(apri).toHaveAttribute("aria-expanded","true");
});

it("apre una sola scheda centrale ed espande senza duplicare la finestra", () => {
  page();
  fireEvent.click(screen.getByRole("button", { name: "Attività today" }));
  expect(screen.getByRole("dialog")).toHaveClass("task-workspace-dialog");
  fireEvent.click(screen.getByRole("button", { name: "Espandi" }));
  expect(screen.getByRole("dialog")).toHaveClass("task-expanded");
  fireEvent.click(screen.getByRole("button", { name: "Riduci" }));
  expect(screen.getByRole("dialog")).not.toHaveClass("task-expanded");
});

it.each([false,true])("mostra l'ambito team solo con il permesso dedicato (%s)", async team => {
  state.role = "company_staff";
  state.teamPermission = team;
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter initialEntries={[team ? "/azienda/attivita" : "/azienda/attivita?tab=regia&vista=squadra"]}>
    <QueryClientProvider client={client}><AttivitaStaff /></QueryClientProvider>
  </MemoryRouter>);
  expect(screen.getByRole("tab",{name:"Attività"})).toHaveAttribute("aria-selected","true");
  expect(screen.queryByRole("tab",{name:"Gestione Team"})).toBeNull();
  expect(screen.queryByRole("combobox",{name:"Ambito"})).toBeNull();
  const nav = within(screen.getByRole("navigation",{name:"Attività"}));
  const teamButton = nav.queryByRole("button",{name:"Attività del team"});
  if (team) {
    expect(nav.getAllByRole("button")[1]).toBe(teamButton);
    expect(teamButton).toHaveAttribute("aria-pressed","false");
  } else expect(teamButton).toBeNull();
  expect(nav.queryByRole("button",{name:"Bacheca"})).toBeNull();
  // Il primo è quello accanto all'elenco (schermo largo): la scelta resta per la prossima volta.
  const calendar = screen.getAllByRole("button",{name:"Calendario"})[0];
  expect(calendar).toHaveAttribute("aria-expanded","true");
  expect(screen.getByRole("separator",{name:"Larghezza calendario"})).toHaveAttribute("aria-valuenow","30");
  fireEvent.click(calendar);
  expect(calendar).toHaveAttribute("aria-expanded","false");
  expect(screen.queryByRole("separator",{name:"Larghezza calendario"})).toBeNull();
  expect(localStorage.getItem("view-choice:v1:me:company:agenda.width")).toBe("0");
  fireEvent.click(nav.getByRole("button",{name:"Progetti"}));
  const progetti = nav.getByRole("button",{name:"Progetti"});
  expect(progetti).toHaveAttribute("aria-pressed","true");
  // «Di chi» è un filtro della barra: chi vede il team parte da tutti, gli altri non ce l'hanno perché vedono solo le proprie.
  const diChi = screen.queryByRole("combobox",{name:"Di chi"});
  expect(!!diChi).toBe(team);
  if (team) {
    expect(diChi).toHaveValue("tutti");
    const viste = () => within(screen.getByRole("group",{name:"Vista"}));
    expect(viste().getByRole("button",{name:"Cronoprogramma"})).toBeVisible();
    fireEvent.click(viste().getByRole("button",{name:"Bacheca"}));
    expect(progetti).toHaveAttribute("aria-pressed","true");
    expect(await screen.findByText("Attività other")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox",{name:"Di chi"}),{target:{value:"mie"}});
    // La vista resta quella scelta, cambia solo di chi sono.
    await waitFor(()=>expect(screen.queryByText("Attività other")).toBeNull());
    expect(viste().getByRole("button",{name:"Bacheca"})).toHaveAttribute("aria-pressed","true");
    // Tornando alle proprie si ritrova l'elenco, non la bacheca dei progetti.
    fireEvent.click(nav.getByRole("button",{name:"Le mie attività"}));
    expect(viste().getByRole("button",{name:"Elenco"})).toHaveAttribute("aria-pressed","true");
    fireEvent.click(progetti);
    await waitFor(()=>expect(screen.getByRole("combobox",{name:"Di chi"})).toHaveValue("tutti"));
    fireEvent.click(nav.getByRole("button",{name:"Le mie attività"}));
  }
  await waitFor(()=>expect(state.calls.some(c=>c.args[0]==="registro_accesso")).toBe(true));
  expect(screen.queryByRole("tab",{name:"Report"})).toBeNull();
  expect(screen.queryByText("Attività other")).toBeNull();
});

it("tiene separati i progetti personali e di area da quelli di altri colleghi", async () => {
  const { VisteLavoro } = await import("@/components/attivita/VisteLavoro");
  state.tasks = [task("mia"), task("area", {assigned_to:"other",area_mia:true}), task("privata", {assigned_to:"other"})];
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter><QueryClientProvider client={client}>
    <VisteLavoro mode="progetti" companyId="company" userId="me" admin team={false} readOnly={false}
      busy={false} canOpenOffice={false} canLink open={vi.fn()} create={vi.fn()} cambia={vi.fn()} />
  </QueryClientProvider></MemoryRouter>);
  expect(screen.getByText("Attività mia")).toBeVisible();
  expect(screen.getByText("Attività area")).toBeVisible();
  expect(screen.queryByText("Attività privata")).toBeNull();
});

it("la delega al report non abilita la gestione delle attività altrui", async () => {
  state.role = "company_staff";
  state.reportPermission = true;
  state.teamPermission = false;
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter><QueryClientProvider client={client}><AttivitaStaff /></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByRole("tab",{name:"Report"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"Attività del team"})).toBeNull();
  expect(screen.queryByRole("combobox",{name:"Ambito"})).toBeNull();
  expect(screen.queryByText("Attività other")).toBeNull();
});

it("la scheda aperta dai progetti mantiene la vista dopo la chiusura", async () => {
  state.tasks = [task("posa")];
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter initialEntries={["/azienda/attivita?vista=progetti"]}>
    <QueryClientProvider client={client}><AttivitaStaff /></QueryClientProvider>
  </MemoryRouter>);
  fireEvent.click(await screen.findByRole("button",{name:"Attività posa"},{timeout:8000}));
  expect(await screen.findByRole("dialog")).toHaveClass("task-workspace-dialog");
  expect(screen.getByDisplayValue("Attività posa")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
  expect(await screen.findByRole("button",{name:"Progetti"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("button",{name:"Attività posa"})).toBeVisible();
});

it("mostra il totale Posta anche fuori dalla scheda e rimuove il badge dopo la lettura",async()=>{
  state.mailCount = 81;
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter><QueryClientProvider client={client}><AttivitaStaff /></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByRole("tab",{name:/Posta.*81.*da leggere/})).toBeVisible();
  state.mailCount = 0;
  await client.invalidateQueries({queryKey:["task-mail"]});
  expect(await screen.findByRole("tab",{name:"Posta"})).toBeVisible();
});

it("Team e Posta usano lo stesso modulo dell'agenda e non inviano modifiche prima del salvataggio", async () => {
  const {TaskDetailPanel} = await import("@/components/attivita/TaskDetailPanel");
  const close=vi.fn();
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const row = {...task("linked"),company_id:"company",updated_at:"2026-10-10T10:00:00Z"};
  render(<MemoryRouter><QueryClientProvider client={client}>
    <TaskDetailPanel task={row} onClose={close}/>
  </QueryClientProvider></MemoryRouter>);
  // La finestra c'è da subito, con la sagoma: poi arriva la scheda.
  expect(await screen.findByText("Pianificazione",{}, {timeout:8000})).toBeVisible();
  const dialog=screen.getByRole("dialog");
  expect(dialog).toHaveClass("task-workspace-dialog");
  expect(within(dialog).getByText("Collegamenti e organizzazione")).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText("Titolo *"),{target:{value:"Rilievo aggiornato"}});
  expect(state.calls.filter(c=>c.method==="update")).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole("button",{name:"Salva modifiche"}));
  await waitFor(()=>expect(close).toHaveBeenCalledTimes(1));
  expect(state.calls.find(c=>c.method==="update")?.args[0]).toMatchObject({title:"Rilievo aggiornato"});
  expect(state.calls).toContainEqual({method:"eq",args:["updated_at",row.updated_at]});
});

it("il modulo condiviso protegge attività di altre aziende e la sola lettura",async()=>{
  const {TaskDetailPanel} = await import("@/components/attivita/TaskDetailPanel");
  state.readonly=true;
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const view=(company_id:string)=><MemoryRouter><QueryClientProvider client={client}>
    <TaskDetailPanel task={{...task("readonly"),company_id}} onClose={vi.fn()}/>
  </QueryClientProvider></MemoryRouter>;
  const {rerender}=render(view("other"));
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(view("company"));
  const dialog=await screen.findByRole("dialog");
  expect(within(dialog).getByLabelText("Titolo *")).toBeDisabled();
  expect(within(dialog).queryByRole("button",{name:"Salva modifiche"})).toBeNull();
});

it("mostra il cliente nella riga compatta e nel riepilogo anche a sezione chiusa", () => {
  state.tasks = [task("crm", { title:"riscontro", contact_id:"persona", contatto:{id:"persona",first_name:"Anna",last_name:"Rossi"} })];
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter><QueryClientProvider client={client}><MieAttivita vista="agenda" /></QueryClientProvider></MemoryRouter>);
  expect(screen.getByText("Anna Rossi")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"riscontro"}));
  expect(screen.getByText("Anna Rossi",{selector:"summary span"})).toBeVisible();
});

it("ricorda la larghezza e il pannello chiuso passando da Attività a Opportunità", () => {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  function Navigation() {
    const navigate = useNavigate();
    return <>
      <button onClick={() => navigate("/opportunita")}>Vai alle opportunità</button>
      <button onClick={() => navigate("/attivita")}>Torna alle attività</button>
      <Routes>
        <Route path="/attivita" element={<AttivitaStaff />} />
        <Route path="/opportunita" element={<div />} />
      </Routes>
    </>;
  }
  render(<MemoryRouter initialEntries={["/attivita"]}><QueryClientProvider client={client}><Navigation /></QueryClientProvider></MemoryRouter>);
  // Il primo è quello dello schermo largo, il secondo apre il calendario sopra l'elenco.
  const toggle = () => screen.getAllByRole("button",{name:"Calendario"})[0];
  const divisorio = () => screen.getByRole("separator",{name:"Larghezza calendario"});
  const visit = () => {
    fireEvent.click(screen.getByText("Vai alle opportunità"));
    fireEvent.click(screen.getByText("Torna alle attività"));
  };
  for (let passo = 0; passo < 10; passo++) fireEvent.keyDown(divisorio(), {key:"ArrowLeft"});
  visit();
  expect(divisorio()).toHaveAttribute("aria-valuenow","40");
  fireEvent.click(toggle());
  visit();
  expect(toggle()).toHaveAttribute("aria-expanded","false");
  fireEvent.click(toggle());
  expect(divisorio()).toHaveAttribute("aria-valuenow","40");
});

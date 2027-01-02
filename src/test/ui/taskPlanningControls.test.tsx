import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { BulkSchedule } from "@/components/tasks/BulkSchedule";
import { CaricoLavoro } from "@/components/attivita/CaricoLavoro";
import { RegolePreventivo } from "@/components/attivita/RegolePreventivo";
import { TaskPackage } from "@/components/attivita/TaskPackage";
import { lavoroSquadra } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import type { ReactNode } from "react";
const db = vi.hoisted(() => ({
  move: vi.fn(),
  rules: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("@/lib/attivita/operazioni", () => ({
  movePlan: db.move,
  rules: db.rules,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ insert: db.insert }) },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isLoading: false, solaLettura: false }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
  intlCampo: () => "it",
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/hooks/useUffici", () => ({ useUfficiAttivi: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({
    data: [
      { id: "me", first_name: "Io" },
      { id: "two", first_name: "Marco" },
    ],
  }),
}));
vi.mock("@/components/tasks/TaskPersonPicker", () => ({
  TaskPersonPicker: ({
    onValueChange,
  }: {
    onValueChange: (id: string) => void;
  }) => <button onClick={() => onValueChange("me")}>Persona iniziale</button>,
}));
function mount(node: ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {node}
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("mostra l’anteprima e salva insieme le versioni solo dopo conferma", async () => {
  const clear = vi.fn();
  db.move.mockResolvedValue(true);
  mount(
    <BulkSchedule
      company="A"
      rows={["x", "y"].map((id) => ({
        id,
        updated_at: "v",
        due_date: "2026-12-31",
      }))}
      clear={clear}
    />,
  );
  fireEvent.click(screen.getByText("Ripianifica"));
  expect(screen.getAllByText(/^31 \w+ 2026$/)).toHaveLength(2);
  expect(screen.getAllByText(/^1 \w+ 2027$/)).toHaveLength(2);
  expect(db.move).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Applica scadenze"));
  await waitFor(() => expect(clear).toHaveBeenCalledOnce());
  expect(db.move).toHaveBeenCalledWith(
    "A",
    ["x", "y"].map((id) => ({
      id,
      version: "v",
      start: null as null,
      end: "2027-01-01",
    })),
  );
});
it("conserva la selezione in caso di conflitto", async () => {
  const clear = vi.fn();
  db.move.mockRejectedValueOnce(Error("conflict"));
  mount(
    <BulkSchedule
      company="A"
      rows={[{ id: "x", updated_at: "v", due_date: "2026-12-31" }]}
      clear={clear}
    />,
  );
  fireEvent.click(screen.getByText("Ripianifica"));
  fireEvent.click(screen.getByText("Applica scadenze"));
  await waitFor(() =>
    expect(screen.queryByText("Applica scadenze")).toBeNull(),
  );
  expect(clear).not.toHaveBeenCalled();
});
it("personalizza persona e intervallo di ogni fase con un solo inserimento", async () => {
  db.insert.mockResolvedValue({ error: null });
  mount(<TaskPackage company="A" id="parent" steps={["Misure", "Posa"]} />);
  fireEvent.click(screen.getByText("Crea incarichi dal modello"));
  fireEvent.click(screen.getByText("Persona iniziale"));
  fireEvent.change(screen.getByLabelText("Prima scadenza"), {
    target: { value: "2026-12-30" },
  });
  fireEvent.change(screen.getByLabelText("Destinatario · Posa"), {
    target: { value: "two" },
  });
  fireEvent.change(screen.getByLabelText("Giorni · Posa"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByText(/Conferma/));
  await waitFor(() =>
    expect(db.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        recipient: "me",
        deadline: "2026-12-30",
        subject: "Misure",
      }),
      expect.objectContaining({
        recipient: "two",
        deadline: "2027-01-03",
        subject: "Posa",
      }),
    ]),
  );
});
const vuote = { steps: [] as never[], created: 0, pending: 0 };
it("il riepilogo per Silvio parte senza nomi, titoli o commesse", () => {
  const capture = vi.fn(), chiudi = vi.fn();
  window.addEventListener("silvio:open-chat", capture);
  try {
    const rows = [{ id: "a", title: "Riservata", status: "da_fare", priority: "urgente", assigned_to: "me", due_date: "2026-12-21" } as DashboardTask];
    mount(
      <CaricoLavoro companyId="A" userId="me" today="2026-12-21" until="2026-12-27" rows={rows} statuses={[]} groups={lavoroSquadra(rows, [], "2026-12-21")}
        persona={() => "Mario"} project={() => "Privato"} ore={{ me: "5" }} setOre={vi.fn()} gestione={false} chiudi={chiudi} />,
    );
    fireEvent.click(screen.getByText("Riepilogo con Silvio"));
    expect(chiudi).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0][0].detail.draft).toMatch(/P1/);
    expect(capture.mock.calls[0][0].detail.draft).not.toMatch(/Mario|Riservata|Privato/);
  } finally {
    window.removeEventListener("silvio:open-chat", capture);
  }
});
it("le regole del preventivo si salvano solo quando lo dici tu", async () => {
  db.rules.mockResolvedValue(vuote);
  mount(<RegolePreventivo company="A" user="me" />);
  fireEvent.click(await screen.findByText("Aggiungi"));
  expect(screen.getAllByLabelText(/^Attività/)).toHaveLength(5);
  expect(db.rules).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Salva regole"));
  await waitFor(() => expect(db.rules).toHaveBeenCalledWith("A", "save", expect.arrayContaining([expect.objectContaining({ owner: "me", days: 0 })])));
});
it("un passaggio senza titolo non si salva, e «Annulla» torna alle regole di prima", async () => {
  db.rules.mockResolvedValue({ ...vuote, steps: [{ owner: "two", title: "Chiamare il cliente", days: 2 }] });
  mount(<RegolePreventivo company="B" user="me" />);
  const titolo = await screen.findByLabelText("Attività 1");
  expect(titolo).toHaveValue("Chiamare il cliente");
  expect(screen.queryByText("Salva regole")).toBeNull();
  fireEvent.change(titolo, { target: { value: " " } });
  expect(screen.getByText("Salva regole")).toBeDisabled();
  fireEvent.click(screen.getByText("Annulla"));
  expect(screen.getByLabelText("Attività 1")).toHaveValue("Chiamare il cliente");
});

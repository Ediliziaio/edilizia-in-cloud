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
import { Direzione } from "@/components/attivita/Direzione";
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
}));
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
  expect(screen.getAllByText(/2027-01-01/)).toHaveLength(2);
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
it("crea una bozza modificabile e apre Silvio senza nomi o titoli solo al secondo clic", async () => {
  const result = { steps: [] as never[], created: 0, pending: 0 };
  db.rules.mockResolvedValue(result);
  const capture = vi.fn();
  window.addEventListener("silvio:open-chat", capture);
  try {
    const groups = lavoroSquadra(
      [
        {
          id: "a",
          title: "Riservata",
          status: "da_fare",
          priority: "urgente",
          assigned_to: "me",
          due_date: "2026-12-21",
        } as DashboardTask,
      ],
      [],
      "2026-12-21",
    );
    const open = vi.fn();
    mount(
      <Direzione
        groups={groups}
        hours={{ me: "5" }}
        project={() => "Privato"}
        person={() => "Mario"}
        open={open}
        admin
        companyId="A"
        userId="me"
        today="2026-12-21"
        until="2026-12-27"
      />,
    );
    fireEvent.click(screen.getByText("Urgenti aperte"));
    fireEvent.click(screen.getByText(/Riservata/));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("Prepara riepilogo con Silvio"));
    expect(capture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Apri bozza in Silvio"));
    expect(capture.mock.calls[0][0].detail.draft).not.toMatch(
      /Mario|Riservata|Privato/,
    );
    fireEvent.click(await screen.findByText(/Preventivo accettato/));
    fireEvent.click(await screen.findByText("Aggiungi alla bozza"));
    expect(db.rules).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Salva regole"));
    await waitFor(() =>
      expect(db.rules).toHaveBeenCalledWith(
        "A",
        "save",
        expect.arrayContaining([
          expect.objectContaining({ owner: "me", days: 0 }),
        ]),
      ),
    );
  } finally {
    window.removeEventListener("silvio:open-chat", capture);
  }
});

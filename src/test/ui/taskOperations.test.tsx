import { setupRadixMenus, scegliNelMenu } from "@/test/helpers/radixMenus";
import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TaskExternal from "@/components/attivita/TaskExternal";
import { TaskCheck } from "@/components/attivita/TaskCheck";
import { TaskPackage } from "@/components/attivita/TaskPackage";
const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
  suppliers: false,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    role: "company_staff",
    user: { id: "user" },
    effectiveCompany: { id: "A" },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    canViewOrders: true,
    canManageSuppliers: db.suppliers,
  }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({ data: [{ id: "luca", first_name: "Luca" }] }),
}));
vi.mock("@/lib/orders/officeWorkspace", () => ({
  invalidateOfficeWorkspace: vi.fn(),
}));
vi.mock("@/components/conversazioni/ConversazioniAziendali", () => ({
  ConversazioniAziendali: ({
    iniziale,
    soloFilo,
  }: {
    iniziale: { tipo: string; id: string };
    soloFilo: boolean;
  }) => <p>{soloFilo && iniziale.tipo + "-" + iniziale.id}</p>,
}));
function show(ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}
setupRadixMenus();
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  db.suppliers = false;
  const rows: Record<string, unknown> = {
    tasks: { order_id: "o" },
    orders: { customer_id: "c" },
    profiles: { id: "c", first_name: "Anna" },
    purchase_orders: [{ supplier_id: "f" }, { supplier_id: "f" }],
    suppliers: [{ id: "f", name: "Legno" }],
  };
  db.from.mockImplementation((table: string) => {
    const result = Promise.resolve({ data: rows[table] });
    const chain = () => builder;
    const builder = Object.assign(result, {
      select: chain,
      eq: chain,
      neq: chain,
      is: chain,
      in: chain,
      single: () => result,
      maybeSingle: () => result,
      insert: db.insert,
    });
    return builder;
  });
});
it("senza accesso ai fornitori legge solo il cliente", async () => {
  show(<TaskExternal company="A" id="t" />);
  fireEvent.click(await screen.findByRole("button", { name: /Anna.*Cliente/ }));
  expect(await screen.findByText("cliente-c")).toBeVisible();
  expect(db.from).not.toHaveBeenCalledWith("purchase_orders");
});
it("apre il filo del fornitore separato da quello del cliente", async () => {
  db.suppliers = true;
  show(<TaskExternal company="A" id="t" />);
  fireEvent.click(await screen.findByRole("button", { name: /Legno.*Fornitore/ }));
  expect(await screen.findByText("fornitore-f")).toBeVisible();
  expect(screen.queryByText("cliente-c")).toBeNull();
});
it("non consulta dati esterni per una società diversa", () => {
  show(<TaskExternal company="B" id="t" />);
  expect(screen.getByText("Accesso non disponibile")).toBeVisible();
  expect(db.from).not.toHaveBeenCalled();
});
it("legge il residuo senza attivare il vincolo fino alla conferma", async () => {
  let enabled = false;
  db.rpc.mockImplementation(async (_, params) => {
    enabled = params.p_enable ?? enabled;
    return { data: { kind: "invoices", ok: false, remaining: 70, enabled } };
  });
  show(<TaskCheck company="A" id="t" />);
  expect(await screen.findByText(/Residuo 70/)).toBeVisible();
  expect(enabled).toBe(false);
  fireEvent.click(screen.getByText("Attiva controllo"));
  expect(await screen.findByText("Disattiva controllo")).toBeVisible();
  expect(db.rpc).toHaveBeenCalledWith("attivita_riscontro", {
    p_company: "A",
    p_task: "t",
    p_enable: true,
  });
});
it("crea in blocco, scavalca il cambio anno e riusa gli identificativi dopo un errore", async () => {
  db.insert
    .mockResolvedValueOnce({ error: { code: "offline" } })
    .mockResolvedValueOnce({ error: null });
  show(<TaskPackage company="A" id="t" steps={["Misure", "Posa"]} />);
  fireEvent.click(screen.getByText("Crea incarichi dal modello"));
  await scegliNelMenu("Destinatario", /Luca/);
  fireEvent.change(screen.getByLabelText("Prima scadenza"), {
    target: { value: "2026-12-31" },
  });
  const confirm = screen.getByText(/Conferma · 2/);
  fireEvent.click(confirm);
  await waitFor(() => expect(db.insert).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  await screen.findByText(/Incarichi creati/);
  const rows = db.insert.mock.calls[0][0];
  expect(rows).toMatchObject([
    {
      subject: "Misure",
      deadline: "2026-12-31",
      recipient: "luca",
      company_id: "A",
      task_id: "t",
    },
    { subject: "Posa", deadline: "2027-01-01" },
  ]);
  expect(rows[0].id).not.toEqual(rows[1].id);
  expect(db.insert.mock.calls[1][0]).toEqual(rows);
});

it("cerca anche senza accenti e conferma con Invio senza inviare il modulo", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  try {
    const { TaskPersonPicker } =
      await import("@/components/tasks/TaskPersonPicker");
    const select = vi.fn(),
      submit = vi.fn();
    const options = [
      "Anna",
      "Mauro",
      "Nina",
      "Pietro",
      "Luisa",
      "Niccolò Verdi",
    ].map((label, i) => ({ label, value: String(i) }));
    show(
      <form onSubmit={submit}>
        <TaskPersonPicker
          label="Destinatario"
          value="0"
          options={options}
          onValueChange={select}
        />
      </form>,
    );
    const trigger = screen.getByRole("combobox", { name: "Destinatario" });
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const input = await screen.findByPlaceholderText("Cerca per nome");
    fireEvent.change(input, { target: { value: "zzzz" } });
    expect(await screen.findByText("Nessun risultato")).toBeVisible();
    fireEvent.change(input, { target: { value: "niccolo" } });
    expect(
      await screen.findByRole("option", { name: "Niccolò Verdi" }),
    ).toBeVisible();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(select).toHaveBeenCalledWith("5"));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByRole("option")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

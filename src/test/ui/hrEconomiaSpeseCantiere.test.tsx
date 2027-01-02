import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeseCantiereUfficio } from "@/components/personale/SpeseCantiereUfficio";

const mocks = vi.hoisted(() => ({ from: vi.fn(), success: vi.fn(), error: vi.fn(), list: vi.fn(), range: vi.fn(), update: vi.fn(), eqUpdate: vi.fn(), updateResult: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "attiva" }, profile: { company_id: "origine" } }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const spesa = {
  id: "spesa-1", company_id: "attiva", user_id: "operaio", order_id: null as string | null, giorno: "2026-10-05",
  importo: 12, tipo: "pedaggio", stato: "inviata", pagata_con: "soldi_miei", nota_ufficio: null as string | null,
};
const clients: QueryClient[] = [];
const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><MemoryRouter><SpeseCantiereUfficio /></MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  vi.clearAllMocks();
  const read = { eq: mocks.list, neq: vi.fn(), order: vi.fn(), range: mocks.range.mockResolvedValue({ data: [spesa] }) };
  read.eq.mockReturnValue(read);
  read.neq.mockReturnValue(read);
  read.order.mockReturnValue(read);
  const write = { eq: mocks.eqUpdate, select: vi.fn(), maybeSingle: mocks.updateResult };
  write.eq.mockReturnValue(write);
  write.select.mockReturnValue(write);
  mocks.update.mockReturnValue(write);
  mocks.from.mockImplementation((table: string) => {
    if (table === "campo_spese") return { select: () => read, update: mocks.update };
    return { select: () => ({ in: async () => ({ data: [] as { id: string }[] }) }) };
  });
});

afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); });

describe("Decisione sulla spesa di cantiere", () => {
  it("una decisione concorrente già salvata aggiorna l'elenco senza mostrare conferma", async () => {
    mocks.updateResult.mockResolvedValue({ data: null, error: null });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Approva" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("Spesa già aggiornata")));
    await waitFor(() => expect(mocks.range).toHaveBeenCalledTimes(2));
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("conferma solo la riga scritta nell'azienda selezionata e lascia l'audit al server", async () => {
    mocks.updateResult.mockResolvedValue({ data: { id: spesa.id }, error: null });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Approva" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith(expect.stringContaining("Approvata")));
    expect(mocks.update).toHaveBeenCalledWith({ stato: "approvata", nota_ufficio: null });
    expect(mocks.list).toHaveBeenCalledWith("company_id", "attiva");
    expect(mocks.eqUpdate.mock.calls).toEqual([
      ["id", spesa.id], ["company_id", "attiva"], ["stato", "inviata"],
    ]);
  });
});

it("filtra prima di paginare e rende raggiungibile lo storico anche a coda vuota", async () => {
  mocks.range.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ ...spesa, stato: "rimborsata" }] });
  show();
  await screen.findByText("Nessuna spesa da approvare.");
  expect(mocks.list).toHaveBeenCalledWith("stato", "inviata");
  fireEvent.click(screen.getByText("Mostra tutti gli stati"));
  await screen.findByText("Rimborsata");
  expect(screen.queryByText("Approva")).toBeNull();
});

it("carica anche le richieste precedenti senza duplicare la riga di confine", async () => {
  const righe = Array.from({ length: 51 }, (_, i) => ({ ...spesa, id: String(i) }));
  mocks.range.mockResolvedValueOnce({ data: righe }).mockResolvedValueOnce({ data: righe.slice(50) });
  show();
  fireEvent.click(await screen.findByText("Carica altre spese"));
  await waitFor(() => expect(screen.getAllByText("Approva")).toHaveLength(51));
  expect(mocks.range).toHaveBeenLastCalledWith(50, 100);
  expect(screen.queryByText("Carica altre spese")).toBeNull();
});

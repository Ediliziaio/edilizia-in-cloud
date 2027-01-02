import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CampoSpese from "@/pages/campo/CampoSpese";

const mocks = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), enqueue: vi.fn(), unico: false, offline: false, success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, storage: { from: mocks.from } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "operaio" }, profile: { company_id: "c" } }) }));
vi.mock("@/hooks/campo/useCampoAssignments", () => ({
  useCampoAssignments: () => ({ data: [{ order: { id: "a", order_code: "Cantiere A" } }, { order: { id: "b", order_code: "Cantiere B" } }].slice(0, mocks.unico ? 1 : 2) }),
}));
vi.mock("@/lib/campo/timbra", () => ({ senzaRete: () => mocks.offline }));
vi.mock("@/lib/campo/sync-queue", () => ({ syncQueue: { enqueue: mocks.enqueue } }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const clients: QueryClient[] = [];
const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><CampoSpese /></QueryClientProvider>);
};
const submit = () => fireEvent.click(screen.getByRole("button", { name: /Invia .* all'ufficio/ }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.unico = false;
  mocks.offline = false;
  const list = { eq: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue({ data: [], error: null }) };
  list.eq.mockReturnValue(list);
  list.order.mockReturnValue(list);
  const existing = { eq: vi.fn(), maybeSingle: vi.fn(async () => ({ data: { id: mocks.insert.mock.calls[0][0].id }, error: null })) };
  existing.eq.mockReturnValue(existing);
  mocks.from.mockReturnValue({ select: (columns: string) => columns === "id" ? existing : list, insert: mocks.insert });
});
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); });

describe("Invio di spese dal cantiere", () => {
  it("mantiene partenza, destinazione e quantità nella stessa spesa in coda", async () => {
    mocks.offline = true;
    show();
    fireEvent.click(screen.getByRole("button", { name: "Pedaggio" }));
    fireEvent.click(screen.getByRole("radio", { name: "Con i miei soldi" }));
    fireEvent.change(screen.getByLabelText("Importo"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Cantiere B" }));
    fireEvent.click(screen.getByText("Dati dello spostamento (facoltativi)"));
    fireEvent.change(screen.getByLabelText("Cantiere di partenza"), { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText("Durata in minuti"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Chilometri"), { target: { value: "8,5" } });
    submit();
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledOnce());
    const [richiesta] = mocks.enqueue.mock.calls[0];
    expect(richiesta).toMatchObject({
      type: "spesa", payload: { riga: {
        company_id: "c", user_id: "operaio", order_id: "b", order_id_partenza: "a",
        minuti_spostamento: 40, km_spostamento: 8.5, importo: 12,
      } },
    });
    expect(richiesta.operationId).toBe(richiesta.payload.riga.id);
    expect(richiesta.payload.riga).toMatchObject({ tipo: "pedaggio", pagata_con: "soldi_miei" });
    await waitFor(() => expect(screen.getByRole("radio", { name: "Con i miei soldi" })).not.toBeChecked());
    expect(screen.getByRole("button", { name: "Cantiere B" })).toHaveAttribute("aria-pressed", "false");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("ripete un invio senza risposta con lo stesso identificativo della spesa", async () => {
    mocks.insert.mockResolvedValueOnce({ error: new Error("Connessione interrotta") })
      .mockResolvedValueOnce({ error: { code: "23505" } });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Pedaggio" }));
    fireEvent.click(screen.getByRole("radio", { name: "Con i miei soldi" }));
    fireEvent.change(screen.getByLabelText("Importo"), { target: { value: "12" } });
    submit();
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Connessione interrotta"));
    submit();
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Spesa inviata all'ufficio"));
    expect(mocks.insert).toHaveBeenCalledTimes(2);
    expect(mocks.insert.mock.calls[1][0]).toEqual(mocks.insert.mock.calls[0][0]);
  });
});

it("non rimuove la foto se nel frattempo l'ufficio ha approvato la spesa", async () => {
  const remove = vi.fn();
  const riga = { id: "s", stato: "inviata", importo: 12, tipo: "pasto", giorno: "2027-01-02", foto_path: "s.jpg" };
  const chain = { eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [riga] }), delete: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }), remove };
  mocks.from.mockReturnValue(chain);
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Togli questa spesa" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Impossibile ritirare la spesa. Verifica lo stato aggiornato."));
    expect(chain.maybeSingle).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
  } finally { conferma.mockRestore(); }
});

it("un solo cantiere assegnato non assorbe una spesa generale", async () => {
  mocks.unico = true;
  mocks.insert.mockResolvedValueOnce({ error: null });
  show();
  expect(screen.getByRole("button", { name: "Spese generali" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Cantiere A" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.change(screen.getByLabelText("Importo"), { target: { value: "12,50" } });
  fireEvent.click(screen.getByRole("button", { name: "Pasto" }));
  fireEvent.click(screen.getByRole("radio", { name: "Con i miei soldi" }));
  submit();
  await waitFor(() => expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({order_id:null, importo:12.5})));
});

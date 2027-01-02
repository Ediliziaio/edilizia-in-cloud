import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OrderCommissions } from "@/components/orders/OrderCommissions";

const m = vi.hoisted(() => ({
  commerciali: [] as Array<Record<string, unknown>>,
  modifiche: [] as Array<Record<string, unknown>>,
  pagamenti: [] as Array<Record<string, unknown>>, quote: [] as Array<{ id: string; quota: number }>,
  righe: [{ id: "c1" }] as Array<{ id: string }>,
  ok: vi.fn(), errore: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.errore } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a" } }) }));
vi.mock("@/hooks/useCommercialiCommessa", () => ({
  useCommercialiCommessa: () => ({ data: m.commerciali, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: m.quote, error: null as null }), from: () => ({
  insert: async (valori: Record<string, unknown>) => { m.pagamenti.push(valori); return { error: null as null }; },
  select: () => ({ eq: () => ({ order: async () => ({ data: [] as unknown[], error: null as null }) }) }),
  update: (valori: Record<string, unknown>) => {
    m.modifiche.push(valori);
    return { eq: () => ({ select: async () => ({ data: m.righe, error: null as null }) }) };
  },
}) } }));

const riga = {
  id: "c1", salesperson_id: "s1", commission_type: "percentage_sold", commission_value: 5, commission_amount: 500,
  deduction_amount: 0, is_paid: false, paid_date: null as string | null, payment_expected_date: null as string | null,
  salesperson: { first_name: "Anna", last_name: "Rossi", compensation_mode: "only_commission" },
};
let client: QueryClient;
const apri = (readOnly = false) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>
    <OrderCommissions orderId="o" totalAmount={10000} collectedAmount={2000} readOnly={readOnly} />
  </MemoryRouter></QueryClientProvider>);
};
const modifica = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: /Azioni sulla provvigione di Anna Rossi/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Modifica" }));
  return screen.getByLabelText("Percentuale (%)");
};
beforeEach(() => { m.commerciali = [riga]; m.modifiche = []; m.pagamenti = []; m.quote = []; m.righe = [{ id: "c1" }]; vi.clearAllMocks(); });
afterEach(cleanup);

it("mostra la regola col suo valore e non salva mentre si scrive", async () => {
  apri();
  expect(screen.getByText("5% sul venduto")).toBeVisible();
  const campo = await modifica();
  fireEvent.change(campo, { target: { value: "2" } });
  fireEvent.change(campo, { target: { value: "2,5" } });
  expect(m.modifiche).toEqual([]);
  expect(screen.getByText(/^250,00/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.ok).toHaveBeenCalled());
  expect(m.modifiche).toEqual([{ commission_value: 2.5 }]);
});

it("dopo il salvataggio segna da rileggere il conto economico della commessa", async () => {
  apri();
  client.setQueryData(["order-economics-canonical", "o"], {});
  fireEvent.change(await modifica(), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(client.getQueryState(["order-economics-canonical", "o"])?.isInvalidated).toBe(true));
});

it("ferma numeri illeggibili e percentuali oltre 100", async () => {
  apri();
  const campo = await modifica();
  for (const sbagliato of ["abc", "-3", "120"]) {
    fireEvent.change(campo, { target: { value: sbagliato } });
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  }
});

it("il pagamento manda solo stato e data, senza far ricalcolare l'importo", async () => {
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Segna pagata" }));
  fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento" }));
  await waitFor(() => expect(m.modifiche).toHaveLength(1));
  expect(Object.keys(m.modifiche[0]).sort()).toEqual(["is_paid", "paid_date"]);
});

it("se il database non aggiorna nessuna riga lo dice, invece di «salvato»", async () => {
  m.righe = [];
  apri();
  fireEvent.change(await modifica(), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.errore).toHaveBeenCalled());
  expect(m.ok).not.toHaveBeenCalled();
});

it("segnala la provvigione a zero e in sola lettura non offre comandi", () => {
  m.commerciali = [{ ...riga, commission_value: 0, commission_amount: 0 }];
  apri(true);
  expect(screen.getByText(/Provvigione a zero/)).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("una provvigione pagata resta la cifra versata e avvisa se il venduto è cambiato", () => {
  m.commerciali = [{ ...riga, commission_amount: 400, is_paid: true, paid_date: "2026-12-01" }];
  apri();
  expect(screen.getByText(/^400,00/)).toBeVisible();
  expect(screen.getByText(/Col venduto di adesso sarebbe 500,00/)).toBeVisible();
});

it("una provvigione pagata non si rimuove: prima si annulla il pagamento", async () => {
  for (const [is_paid, attesa] of [[true, 0], [false, 1]] as const) {
    m.commerciali = [{ ...riga, is_paid, paid_date: is_paid ? "2026-12-01" : null }];
    const { unmount } = apri();
    fireEvent.keyDown(screen.getByRole("button", { name: /Azioni sulla provvigione/ }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Modifica" })).toBeVisible();
    expect(screen.queryAllByRole("menuitem", { name: "Rimuovi" })).toHaveLength(attesa);
    unmount();
  }
});

const apriPagamento = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Segna pagata" }));
  return screen.findByLabelText("Importo pagato");
};

it("se ne può pagare una parte: diventa un pagamento, non «pagata»", async () => {
  apri();
  fireEvent.change(await apriPagamento(), { target: { value: "200" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma pagamento" }));
  await waitFor(() => expect(m.pagamenti).toHaveLength(1));
  expect(m.pagamenti[0]).toMatchObject({ order_salesperson_id: "c1", company_id: "a", importo: 200 });
  expect(m.modifiche).toEqual([]);
});

it("non si paga più di quanto resta", async () => {
  m.commerciali = [{ ...riga, pagamenti: [{ id: "q1", importo: 200, data: "2026-12-01" }] }];
  apri();
  expect(screen.getByText(/Pagati 200,00.*restano 300,00/)).toBeVisible();
  fireEvent.change(await apriPagamento(), { target: { value: "301" } });
  expect(screen.getByRole("button", { name: "Conferma pagamento" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  fireEvent.keyDown(screen.getByRole("button", { name: /Azioni sulla provvigione/ }), { key: "Enter" });
  expect(await screen.findByRole("menuitem", { name: "Modifica" })).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: "Rimuovi" })).toBeNull();
});

it("in proporzione agli incassi propone il maturato e avvisa sull'anticipo", async () => {
  m.commerciali = [{ ...riga, quando_si_paga: "incassi" }]; m.quote = [{ id: "c1", quota: 0.3 }];
  apri();
  expect(await screen.findByText(/In proporzione agli incassi · Maturati 150,00/)).toBeVisible();
  const campo = await apriPagamento();
  expect(campo).toHaveValue("150");
  fireEvent.change(campo, { target: { value: "400" } });
  expect(screen.getByText(/il resto è un anticipo/)).toBeVisible();
});

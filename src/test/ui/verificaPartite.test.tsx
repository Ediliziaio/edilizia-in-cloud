import { expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { VerificaPartite } from "@/components/fatturazione/VerificaPartite";
const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("richiede dati solo quando aperto, filtra per azienda e segnala il doppione banca/Mexal", async () => {
  const eq = vi.fn().mockReturnThis();
  db.from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(),
    eq,
    neq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: async () => ({
      data:
        table === "bank_transactions"
          ? [
              {
                id: "b",
                amount: -30,
                booking_date: "2026-04-04",
                counterparty_name: "ALFA SRL",
                reconciliation_status: "pending",
              },
            ]
          : table === "prima_nota_entries"
            ? [
                {
                  id: "p",
                  amount: 30,
                  entry_date: "2026-04-04",
                  description: "ALFA SRL",
                  auto_source: "mexal_2026",
                },
              ]
            : [],
      error: null as Error | null,
    }),
  }));
  const apri = vi.fn();
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <VerificaPartite
          company="demo"
          anno="2026"
          debiti={[
            {
              id: "f",
              nome: "Alfa SRL",
              numero: "33",
              data: "2026-04-06",
              residuo: 30,
            },
          ]}
          note={[]}
          apri={apri}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(db.from).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Verifica pagamenti"));
  expect(await screen.findAllByText(/possibile doppione/)).toHaveLength(2);
  expect(
    eq.mock.calls.filter(([k, v]) => k === "company_id" && v === "demo"),
  ).toHaveLength(4);
  expect(
    screen.getByText("Controlla movimento").getAttribute("href"),
  ).toContain("movimento=b");
  fireEvent.click(screen.getByText(/Alfa SRL · 33/));
  expect(apri).toHaveBeenCalledWith("f");
});

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineCantiere } from "@/components/orders/TimelineCantiere";

const db = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  fails: new Set<string>(),
  reads: vi.fn(),
}));
vi.mock("@/hooks/useFileRiservati", () => ({ useFileRiservati: () => [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const q = {
        select: () => q, eq: () => q, in: () => q, order: () => q,
        then: (resolve: (reply: unknown) => void) => {
          db.reads(table);
          resolve(db.fails.has(table)
            ? { data: null, error: new Error("errore riservato") }
            : { data: db.rows[table] ?? [], error: null });
        },
      };
      return q;
    },
  },
}));

const stato = { id: "s", changed_at: "2026-03-01", status: { name: "Avviato" } };
const lavoro = { id: "l", data_lavori: "2026-03-02", lavorazioni_eseguite: "Posa" };
const vuoto = "Nessun aggiornamento su questa commessa";
let client: QueryClient;
function apri(adminView = true) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <TimelineCantiere orderId="ordine" companyId="azienda" adminView={adminView} />
  </QueryClientProvider>);
}

beforeEach(() => {
  db.rows = {};
  db.fails.clear();
  db.reads.mockClear();
});
afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
});

describe("Cronologia cantiere", () => {
  it("mostra l’assenza di aggiornamenti dopo letture riuscite", async () => {
    apri();
    expect(await screen.findByText(vuoto)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(db.reads).not.toHaveBeenCalledWith("rapportini_intervento");
  });

  it.each([
    ["order_status_history", "Stati"],
    ["giornale_lavori", "Lavori"],
    ["sal_records", "SAL"],
    ["ordini_variazione", "Lavori extra"],
    ["tickets", "Interventi"],
    ["rapportini_intervento", "Interventi"],
  ])("se la lettura di %s fallisce non dichiara la cronologia vuota", async (table, label) => {
    db.fails.add(table);
    db.rows.tickets = [{ id: "ticket" }];
    apri();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await waitFor(() => expect(screen.queryByRole("alert") ?? screen.queryByText(vuoto)).toBeTruthy());
    expect(screen.queryByText(vuoto)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(label);
    expect(document.body).not.toHaveTextContent("errore riservato");
  });

  it("mantiene i lavori visibili al cliente e ripete solo le letture fallite", async () => {
    db.rows.giornale_lavori = [lavoro];
    db.fails.add("order_status_history");
    db.fails.add("sal_records");
    apri(false);
    await screen.findByText("Posa");
    expect(screen.getByRole("alert")).toHaveTextContent("Stati");
    expect(screen.getByRole("alert")).toHaveTextContent("SAL");
    db.rows.order_status_history = [stato];
    db.fails.clear();
    db.reads.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("Avviato")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(db.reads.mock.calls.map(([table]) => table).sort()).toEqual(["order_status_history", "sal_records"]);
  });

  it("un filtro attivo non nasconde gli altri eventi dopo un errore di aggiornamento", async () => {
    db.rows.giornale_lavori = [lavoro];
    db.rows.order_status_history = [stato];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /Stati/ }));
    expect(screen.queryByText("Posa")).not.toBeInTheDocument();
    db.fails.add("order_status_history");
    await act(async () => { await client.invalidateQueries({ queryKey: ["timeline-stati"] }); });
    await waitFor(() => expect(client.getQueryState(["timeline-stati", "ordine"])?.status).toBe("error"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stati");
    expect(screen.queryByText("Avviato")).not.toBeInTheDocument();
    expect(screen.getByText("Posa")).toBeInTheDocument();
  });

  it("non presenta una cronologia vuota quando la rete è sospesa", () => {
    onlineManager.setOnline(false);
    apri();
    expect(screen.queryByText(vuoto)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/connessione/i);
  });

  it("conserva il filtro Stati e Mostra altri 10 dopo una lettura valida", async () => {
    db.rows.giornale_lavori = [lavoro];
    db.rows.order_status_history = Array.from({ length: 11 }, (_, i) => ({ ...stato, id: String(i) }));
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /Stati/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Mostra altri 10" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(11);
    expect(screen.queryByText("Posa")).not.toBeInTheDocument();
  });
});

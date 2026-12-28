import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AvvisoCommessaInAssistenza } from "@/components/tickets/AvvisoCommessaInAssistenza";

const dati = vi.hoisted(() => ({ righe: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const catena = { select: () => catena, eq: () => catena, maybeSingle: async () => ({ data: dati.righe[tabella] ?? null, error: null as unknown }) };
      return catena;
    },
  },
}));

const mostra = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AvvisoCommessaInAssistenza companyId="a" orderId="o" />
  </QueryClientProvider>,
);

describe("avviso aprendo un'assistenza su una commessa", () => {
  beforeEach(() => {
    dati.righe = {
      orders: { customer_id: "c", current_status_id: "firmato", di_manutenzione: false },
      order_statuses: { id: "assistenza", name: "Assistenza" },
      companies: { avvisa_cliente_cambio_fase: true },
    };
  });

  it("dice che la commessa cambia stato e che il cliente riceverà un avviso", async () => {
    mostra();
    expect(await screen.findByRole("note")).toHaveTextContent("La commessa passerà allo stato «Assistenza». Il cliente riceverà un avviso.");
  });

  it("con gli avvisi spenti lo dice", async () => {
    dati.righe.companies = { avvisa_cliente_cambio_fase: false };
    mostra();
    expect(await screen.findByRole("note")).toHaveTextContent("Il cliente non riceverà avvisi.");
  });

  it("non dice niente se la commessa è già in assistenza", async () => {
    dati.righe.orders = { customer_id: "c", current_status_id: "assistenza" };
    mostra();
    await waitFor(() => expect(screen.queryByRole("note")).toBeNull());
  });
});

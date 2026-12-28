import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AvvisoRicezioniPrecedenti, bloccataDaRicezioni } from "@/components/ddt/AvvisoRicezioniPrecedenti";

vi.mock("@/integrations/supabase/client", () => {
  const ordini = [{ id: "o1", oda_number: "ODA-1" }, { id: "o2", oda_number: "ODA-2" }];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gt", "order", "limit", "or"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: ordini, error: null }).then(ok);
  return {
    supabase: {
      from: () => q,
      rpc: async (_n: string, a: { p_oda: string }) => ({
        data: { candidati: a.p_oda === "o1" ? [{ ddt_id: "b1", esclusa: false, residuo_ricezione: 3 }] : [{ ddt_id: "b1", esclusa: true, residuo_ricezione: 3 }] },
        error: null as null,
      }),
    },
  };
});

describe("bolla ferma per ricezioni da collegare (difetto 102)", () => {
  it("riconosce solo quel rifiuto", () => {
    expect(bloccataDaRicezioni("Esistono ricezioni precedenti da collegare o verificare prima di confermare la bolla.")).toBe(true);
    expect(bloccataDaRicezioni("La consegna è cambiata")).toBe(false);
  });
  it("porta all'ordine che blocca, non a quelli già verificati", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><AvvisoRicezioniPrecedenti companyId="c" supplierId="f" ddtId="b1" /></MemoryRouter>
      </QueryClientProvider>,
    );
    const link = await screen.findByRole("link", { name: /ODA-1/ });
    expect(link.getAttribute("href")).toBe("/azienda/ordini-acquisto/o1");
    expect(screen.queryByRole("link", { name: /ODA-2/ })).toBeNull();
  });
});

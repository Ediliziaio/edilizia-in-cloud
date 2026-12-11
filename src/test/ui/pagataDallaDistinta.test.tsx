// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let distinte: Record<string, unknown> = {};
const rate: Array<{ id: string }> = [{ id: "r1" }, { id: "r2" }];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: async () => ({ data: rate, error: null as unknown }) }) }),
    rpc: vi.fn(async () => ({ data: distinte, error: null as unknown })),
  },
}));

import { PagataDallaDistinta } from "@/components/tesoreria/PagataDallaDistinta";

function disegna() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><PagataDallaDistinta companyId="c1" costId="k1" /></QueryClientProvider>);
}

describe("PagataDallaDistinta", () => {
  afterEach(cleanup);
  it("dice da quale distinta è stata pagata, una volta sola anche con più rate", async () => {
    distinte = {
      r1: { movimento_id: "m1", data: "2026-09-30", strumento: "riba", importo_banca: 148321.05 },
      r2: { movimento_id: "m1", data: "2026-09-30", strumento: "riba", importo_banca: 148321.05 },
    };
    disegna();
    expect(await screen.findAllByText(/Pagata dalla distinta del/)).toHaveLength(1);
    expect(screen.getByText("Apri la distinta")).toBeTruthy();
  });
  it("se nessuna rata è in una distinta, non c'è niente", async () => {
    distinte = {};
    disegna();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/Pagata dalla distinta/)).toBeNull();
  });
});

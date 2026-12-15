import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TabCERiclassificato } from "@/components/controllo-gestione/tabs/TabCERiclassificato";

const rpc = vi.hoisted(() => vi.fn((_name: string, _args: unknown, _signal: AbortSignal) =>
  new Promise<never>(() => {})));
vi.mock("@/hooks/controlloGestione/cgRpc", () => ({ cgRpc: rpc }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({}) }));
afterEach(() => { cleanup(); rpc.mockClear(); });

it.each([
  ["mensile", ["cg_get_ce_mensile_dettaglio"]],
  ["confronto", Array(3).fill("cg_get_ce_safe")],
] as const)("in %s carica solo le letture della vista e annulla all'uscita", async (view, expected) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/?ceView=" + view]}>
        <TabCERiclassificato anno={2026} meseDa={1} meseA={12} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(rpc.mock.calls.map(([name]) => name)).toEqual(expected));
  if (view === "confronto") {
    expect(rpc.mock.calls.map(([,args]) => args)).toEqual([2024,2025,2026].map(p_anno =>
      ({ p_anno, p_mese_da: 1, p_mese_a: 12 })));
  }
  page.unmount();
  for (const [, , signal] of rpc.mock.calls) expect(signal.aborted).toBe(true);
  client.clear();
});

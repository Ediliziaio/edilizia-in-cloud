import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { BollaDaConfermare } from "@/lib/ddt/confermaInBlocco";

/** Una bolla fermata perché la merce c'è già: si vede quale e perché, e le altre vanno avanti. */
const m = vi.hoisted(() => ({ rpc: vi.fn() }));
const bolle = ["10", "11", "12"].map((n): BollaDaConfermare => ({ id: `d${n}`, company_id: "a", supplier_id: null, numero_ddt: n, destinazione: "magazzino", order_id: null, warehouse_id: "w", purchase_order_id: null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (nome: string, a: { p_ddt: string }) => nome === "ddt_conferma_consegna" ? m.rpc(a) : Promise.resolve({ data: [], error: null }),
  from: (tabella: string) => {
    let righe: Record<string, unknown>[] = tabella === "ddt_righe"
      ? bolle.map((b) => ({ id: `r${b.id}`, ddt_ricezione_id: b.id, descrizione: `Materiale ${b.numero_ddt}`, unita_misura: "pz", quantita: 4 })) : [];
    const q = {
      select: () => q, eq: () => q, not: () => q, order: () => q,
      in: (c: string, v: string[]) => { if (tabella === "ddt_righe") righe = righe.filter((r) => v.includes(String(r[c]))); return q; },
      range: async () => ({ data: righe, error: null as null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe, error: null }).then(ok),
    };
    return q;
  },
} }));
import { ConfermaInBloccoDialog } from "@/components/ddt/ConfermaInBloccoDialog";

it("mostra per prima la bolla ferma, col motivo e il collegamento, e conferma le altre", async () => {
  m.rpc.mockImplementation(async (a: { p_ddt: string }) => ({
    data: null, error: a.p_ddt === "d11" ? { code: "PT409", message: "Merce già caricata: «Materiale 11» è entrata il 30/12/2026 con un carico senza bolla." } : null,
  }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ConfermaInBloccoDialog open onOpenChange={vi.fn()} bolle={bolle} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Conferma 3 bolle" }));
  expect(await screen.findByText("2 bolle confermate, 1 non riuscite.")).toBeTruthy();
  const voci = screen.getAllByRole("listitem");
  expect(voci[0]).toHaveTextContent("11 · Merce già caricata: «Materiale 11» è entrata il 30/12/2026");
  expect(voci[0].querySelector("a")).toHaveAttribute("href", "/azienda/ddt/d11");
  expect(new Set(m.rpc.mock.calls.map(([a]) => a.p_ddt))).toEqual(new Set(["d10", "d11", "d12"]));
});

import { expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const t = vi.hoisted(() => ({ tabelle: {} as Record<string, { data: unknown[] | null; count: number | null; error: unknown }> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "or", "eq", "is", "lt", "order", "limit", "range", "abortSignal"]) q[m] = () => q;
  q.then = (ok: (x: unknown) => unknown) => Promise.resolve(t.tabelle[tabella]).then(ok);
  return q;
} } }));
import { useArretratiControllo, useArretratiPerMese } from "./useArretratiControllo";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const correzione = (id: string, giorno: string, campo: string, da = "collega") => ({ rapportino_id: id, fatta_da: da, fatta_da_nome: "Anna", fatta_il: "2026-12-20T10:00:00Z", dopo: { [campo]: 1 },
  r: { id, data_lavoro: giorno, stato: "approvato", approvato_da: "io", approvato_at: "2026-12-01T10:00:00Z" } });
const vuota: { data: unknown[]; count: number; error: unknown } = { data: [], count: 0, error: null };

it("un approvato corretto in un mese vecchio conta fra gli arretrati, una nota no", async () => {
  t.tabelle = { campo_rapportini: { data: [{ data_lavoro: "2026-10-05" }], count: 1, error: null }, rendiconti_giornalieri: vuota,
    rapportino_modifiche: { data: [correzione("a", "2026-09-10", "ore_lavorate"), correzione("a", "2026-09-10", "presenze"), correzione("b", "2026-09-11", "note"), correzione("c", "2026-09-12", "ore_lavorate", "io")], count: null, error: null } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.data).toMatchObject({ quanti: 2, dal: "2026-09-10" }));
  const mesi = renderHook(() => useArretratiPerMese({ companyId: "az", primaDi: "2026-12-01", conRendiconti: true }), { wrapper });
  await waitFor(() => expect(mesi.result.current.data).toEqual([{ mese: "2026-10", rapportini: 1, rendiconti: 0 }, { mese: "2026-09", rapportini: 1, rendiconti: 0 }]));
});

it("se lo storico non si legge, il numero non si mostra", async () => {
  t.tabelle = { campo_rapportini: vuota, rapportino_modifiche: { data: null, count: null, error: new Error("giù") } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
});

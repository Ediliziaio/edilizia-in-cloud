import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const t = vi.hoisted(() => ({ tabelle: {} as Record<string, { data: unknown[] | null; error: unknown }> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "or", "eq", "is", "in", "lt", "order", "range", "abortSignal"]) q[m] = () => q;
  q.then = (ok: (x: unknown) => unknown) => Promise.resolve(t.tabelle[tabella]).then(ok);
  return q;
} } }));
import { useArretratiControllo, useArretratiPerMese } from "./useArretratiControllo";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const correzione = (id: string, giorno: string, campo: string, da = "collega") => ({ rapportino_id: id, fatta_da: da, fatta_da_nome: "Anna", fatta_il: "2026-12-20T10:00:00Z", dopo: { [campo]: 1 },
  r: { id, order_id: "viva", data_lavoro: giorno, stato: "approvato", approvato_da: "io", approvato_at: "2026-12-01T10:00:00Z" } });
const vuota: { data: unknown[]; error: unknown } = { data: [], error: null };
/** Il database risponde solo con le commesse attive: «cestinata» non torna. */
const commesse: typeof vuota = { data: [{ id: "viva" }], error: null };

it("un approvato corretto in un mese vecchio conta fra gli arretrati, una nota no", async () => {
  t.tabelle = { orders: commesse, campo_rapportini: { data: [{ data_lavoro: "2026-10-05", order_id: "viva" }], error: null }, rendiconti_giornalieri: vuota,
    rapportino_modifiche: { data: [correzione("a", "2026-09-10", "ore_lavorate"), correzione("a", "2026-09-10", "presenze"), correzione("b", "2026-09-11", "note"), correzione("c", "2026-09-12", "ore_lavorate", "io")], error: null } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.data).toMatchObject({ quanti: 2, dal: "2026-09-10" }));
  const mesi = renderHook(() => useArretratiPerMese({ companyId: "az", primaDi: "2026-12-01", conRendiconti: true }), { wrapper });
  await waitFor(() => expect(mesi.result.current.data).toEqual([{ mese: "2026-10", rapportini: 1, rendiconti: 0 }, { mese: "2026-09", rapportini: 1, rendiconti: 0 }]));
});

it("se lo storico non si legge, il numero non si mostra", async () => {
  t.tabelle = { orders: commesse, campo_rapportini: vuota, rapportino_modifiche: { data: null, error: new Error("giù") } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
});

it("i documenti di una commessa nel cestino non contano e non danno la data", async () => {
  t.tabelle = { orders: commesse, rapportino_modifiche: { data: [{ ...correzione("a", "2026-08-01", "ore_lavorate"), r: { ...correzione("a", "2026-08-01", "x").r, order_id: "cestinata" } }], error: null },
    campo_rapportini: { data: [{ data_lavoro: "2026-09-01", order_id: "cestinata" }, { data_lavoro: "2026-10-05", order_id: "viva" }, { data_lavoro: "2026-10-06", order_id: "viva" }], error: null } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual({ quanti: 2, dal: "2026-10-05", al: "2026-11-30" }));
});

it("se le commesse non si leggono, il numero non si mostra: mai uno zero finto", async () => {
  t.tabelle = { orders: { data: null, error: new Error("giù") }, rapportino_modifiche: vuota, campo_rapportini: { data: [{ data_lavoro: "2026-10-05", order_id: "viva" }], error: null } };
  const { result } = renderHook(() => useArretratiControllo("rapportini", { companyId: "az", primaDi: "2026-12-01" }), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
});

it("nessuna di queste letture torna a chiedere la commessa riga per riga (5,9 s per 18 rapportini)", () => {
  for (const f of ["useArretratiControllo", "useRapportiniSenzaPresenza"]) {
    const src = readFileSync(`src/hooks/${f}.ts`, "utf8");
    expect(src).not.toContain("orders!inner");
    expect(src).toContain("soloCommesseAttive(");
  }
});

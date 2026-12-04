import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useHrMensile } from "@/hooks/useHrMensile";

type Query = { queryKey: unknown[]; enabled: boolean; queryFn: (context: { signal: AbortSignal }) => Promise<unknown> };
const api = vi.hoisted(() => ({ company: "azienda-a", allowed: true, rpc: vi.fn(), from: vi.fn(), queries: [] as Query[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => api.company }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewPersone: api.allowed, isAdmin: false }) }));
vi.mock("@/hooks/useGiornate", () => ({ useGiornate: () => ({ isSuccess: false }) }));
vi.mock("@/hooks/useRichieste", () => ({ useRichieste: () => ({ isSuccess: false }) }));
vi.mock("@/hooks/useDailyHours", () => ({ useDailyHours: () => ({ allowed: false }) }));
vi.mock("@/hooks/useHrSiteReferences", () => ({ useHrSiteReferences: () => ({ isSuccess: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: api.rpc, from: api.from } }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (query: Query) => { api.queries.push(query); return { isSuccess: false }; } }));

beforeEach(() => { vi.clearAllMocks(); api.company = "azienda-a"; api.allowed = true; api.queries = []; });
function timbrature(options?: { includeHr?: boolean }) {
  renderHook(() => useHrMensile("2026-09", options));
  return api.queries.filter(q => q.queryKey[0] === "hr-timbrature").at(-1)!;
}
function risposte(...pages: { data: unknown[] | null; error: unknown }[]) {
  const abort = vi.fn();
  for (const page of pages) api.rpc.mockReturnValueOnce({ abortSignal: (signal: AbortSignal) => { abort(signal); return Promise.resolve(page); } });
  return abort;
}

it("legge tutte le pagine tramite la RPC limitata alla sola azienda e conserva il segnale di annullamento", async () => {
  const rows = Array.from({ length: 501 }, (_, n) => ({ id: String(n), profilo_id: "persona", data_evento: "2026-09-01", ora_evento: "08:00:00", tipo: "entrata", fonte: "app" }));
  const abort = risposte({ data: rows.slice(0, 500), error: null }, { data: rows.slice(500), error: null });
  const signal = new AbortController().signal;
  expect(await timbrature().queryFn({ signal })).toEqual(rows);
  expect(api.rpc.mock.calls).toEqual([
    ["hr_timbrature_mensili", { p_company: "azienda-a", p_da: "2026-09-01", p_a: "2026-09-30", p_offset: 0, p_limit: 500 }],
    ["hr_timbrature_mensili", { p_company: "azienda-a", p_da: "2026-09-01", p_a: "2026-09-30", p_offset: 500, p_limit: 500 }],
  ]);
  expect(abort).toHaveBeenNthCalledWith(1, signal);
  expect(abort).toHaveBeenNthCalledWith(2, signal);
  expect(api.from).not.toHaveBeenCalled();
});

it("un errore di una pagina successiva non diventa un prospetto incompleto apparentemente valido", async () => {
  const error = { code: "42501", message: "Permesso revocato" };
  risposte({ data: Array.from({ length: 500 }, (_, n) => ({ id: String(n) })), error: null }, { data: null, error });
  await expect(timbrature().queryFn({ signal: new AbortController().signal })).rejects.toBe(error);
});

it("non abilita la lettura senza permesso o quando la fonte HR è esclusa", () => {
  api.allowed = false;
  expect(timbrature().enabled).toBe(false);
  api.allowed = true;
  expect(timbrature({ includeHr: false }).enabled).toBe(false);
  expect(api.rpc).not.toHaveBeenCalled();
});

it("al cambio azienda usa la sua chiave e passa esclusivamente il nuovo identificativo", async () => {
  timbrature();
  api.company = "azienda-b";
  risposte({ data: [], error: null });
  const query = timbrature();
  expect(query.queryKey.slice(0, 2)).toEqual(["hr-timbrature", "azienda-b"]);
  await query.queryFn({ signal: new AbortController().signal });
  expect(api.rpc).toHaveBeenCalledWith("hr_timbrature_mensili", expect.objectContaining({ p_company: "azienda-b" }));
});

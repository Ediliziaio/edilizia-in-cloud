import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ queryKey: unknown[]; enabled: boolean; queryFn: () => Promise<unknown> }>,
  select: "", contact: "", company: "", error: null as { code: string; message: string } | null,
  permessi: {} as Record<string, boolean>,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, role: "staff", viewAsUserId: null as string | null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.permessi }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (query: typeof state.queries[number]): { data: unknown } => {
  state.queries.push(query); return { data: undefined };
} }));
vi.mock("@/hooks/useInviiEmailScheda", () => ({ useInviiEmailScheda: (): { data: unknown[] } => ({ data: [] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    expect(table).toBe("call_logs");
    const query = {
      select: (columns: string) => { state.select = columns; return query; },
      eq: (column: string, value: string) => { expect(["company_id", "contact_id"]).toContain(column); state[column === "contact_id" ? "contact" : "company"] = value; return query; },
      order: () => query,
      limit: async (): Promise<{ data: Array<Record<string, unknown>> | null; error: { code: string; message: string } | null }> => {
        if (state.error) return { data: null, error: state.error };
        // Deployed schema: duration_sec exists, duration_seconds is an alias.
        const columns = new Set(["id", "outcome", "notes", "started_at", "duration_sec"]);
        const selection = state.select.split(",").map((part) => part.trim().split(":"));
        if (selection.some((part) => !columns.has(part.at(-1)!))) return { data: null, error: { code: "42703", message: "column does not exist" } };
        const rows = [125, 0, null].map((duration_sec, index): { id: string; outcome: string; notes: string | null; started_at: string; duration_sec: number | null } => ({ id: `call-${index}`, outcome: "answered", notes: null, started_at: "2026-12-03T08:00:00Z", duration_sec }));
        return { data: rows.map((row) => Object.fromEntries(selection.map(([alias, source]) => [alias, row[(source ?? alias) as keyof typeof row]]))), error: null };
      },
    }; return query;
  }, rpc: vi.fn(),
} }));
import { useComunicazioniScheda } from "@/hooks/useComunicazioniScheda";
beforeEach(() => { state.queries = []; state.select = ""; state.contact = ""; state.company = ""; state.error = null; state.permessi = { canViewMarketingContacts: true }; });
const calls = () => state.queries.find((query) => query.queryKey[0] === "customer-chiamate-timeline")!;

it("reads the actual duration column and preserves the timeline field, including zero and null", async () => {
  useComunicazioniScheda("customer", "company", null, "linked-contact");
  const rows = await calls().queryFn() as Array<{ duration_seconds: number | null }>;
  expect(rows.map((row) => row.duration_seconds)).toEqual([125, 0, null]);
  expect([state.company, state.contact]).toEqual(["company", "linked-contact"]);
});
it("does not load calls without a linked marketing contact", () => {
  useComunicazioniScheda("customer", "company", null); expect(calls().enabled).toBe(false); expect(state.select).toBe("");
});
it("preserves access denials without exposing call records", async () => {
  state.error = { code: "42501", message: "permission denied" };
  useComunicazioniScheda("customer", "company", null, "linked-contact"); expect(await calls().queryFn()).toEqual([]);
});
it("does not load calls for people who cannot see marketing contacts (14/12/2026)", () => {
  state.permessi = { canViewMarketingContacts: false };
  useComunicazioniScheda("customer", "company", null, "linked-contact"); expect(calls().enabled).toBe(false);
});

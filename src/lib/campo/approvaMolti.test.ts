import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  review: vi.fn(), recheck: vi.fn(), valida: vi.fn(), updates: [] as string[], updateResult: { data: { id: "x" } as unknown, error: null as unknown },
}));
vi.mock("./loadLaborReview", () => ({ loadLaborReview: m.review, recheckLaborApproval: m.recheck }));
vi.mock("./validateReportPhaseLinks", () => ({ validateReportPhaseLinks: m.valida }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (id: { v: string }) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is", "update"]) q[k] = (...a: unknown[]) => { if (k === "eq" && a[0] === "id") id.v = String(a[1]); return q; };
    q.single = async () => ({ data: { fasi_lavorate: [] as unknown[] }, error: null as unknown });
    q.maybeSingle = async () => { m.updates.push(id.v); return m.updateResult; };
    return q;
  };
  return { supabase: { from: () => chain({ v: "" }) } };
});

import { approvaRapportini } from "./approvaMolti";

const ctx = { companyId: "c", userId: "u", mostraCosti: true };
const ok = { blockers: [] as string[], warnings: [] as string[], fingerprint: "f", target: { updated_at: "t", stato: "inviato" } };

beforeEach(() => {
  m.review.mockReset(); m.recheck.mockReset(); m.valida.mockReset(); m.updates.length = 0;
  m.updateResult = { data: { id: "x" }, error: null };
  m.recheck.mockResolvedValue({ updated_at: "t", stato: "inviato" });
  m.valida.mockResolvedValue(undefined);
});

describe("approvaRapportini", () => {
  it("approva i buoni, salta blocker e avvisi, e va avanti dopo un errore", async () => {
    m.review.mockImplementation(async ({ reportId }: { reportId: string }) => {
      if (reportId === "b") return { ...ok, blockers: ["Ore non valide: Mario."] };
      if (reportId === "w") return { ...ok, warnings: ["Costo orario non determinabile."] };
      if (reportId === "e") throw new Error("rete caduta");
      return ok;
    });
    const avanz = vi.fn();
    const r = await approvaRapportini(ctx, ["a", "b", "w", "e", "d"].map((id) => ({ id, orderId: "o" })), avanz);
    expect(r.map((x) => x.esito)).toEqual(["approvato", "saltato", "saltato", "saltato", "approvato"]);
    expect((r[1] as { motivo: string }).motivo).toBe("Ore non valide: Mario.");
    expect((r[2] as { motivo: string }).motivo).toContain("avvisi");
    expect(m.updates).toEqual(["a", "d"]);
    // un controllo solo per documento, e chi ha avvisi non viene mai scritto
    expect(m.review).toHaveBeenCalledTimes(5);
    expect(m.recheck).not.toHaveBeenCalled();
    expect(avanz).toHaveBeenCalledTimes(5);
    expect(avanz).toHaveBeenLastCalledWith(5, 5);
  });

  it("salta se i collegamenti alle fasi non sono validi o l'UPDATE non trova la riga", async () => {
    m.review.mockResolvedValue(ok);
    m.valida.mockRejectedValueOnce(new Error("Una lavorazione non appartiene a questa commessa."));
    m.updateResult = { data: null, error: null };
    const r = await approvaRapportini(ctx, [{ id: "a", orderId: "o" }, { id: "b", orderId: "o" }]);
    expect(r[0]).toMatchObject({ esito: "saltato", motivo: "Una lavorazione non appartiene a questa commessa." });
    expect(r[1]).toMatchObject({ esito: "saltato" });
    expect(m.updates).toEqual(["b"]);
  });
});

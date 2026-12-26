import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCampoAssignments } from "@/lib/campo/assignments";
import type { CampoResolvedAssignment } from "@/lib/campo/assignments";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
const U = "af190000-0000-4000-8000-000000000010",
  A = "af190000-0000-4000-8000-000000000020",
  O = "af190000-0000-4000-8000-000000000001",
  O2 = "af190000-0000-4000-8000-000000000002";
function row(
  id = O,
  code = "10",
  status = "in_corso",
): CampoResolvedAssignment {
  return {
    id,
    order_id: id,
    is_capocantiere: false,
    sources: [{ kind: "operational", id }],
    order: {
      id,
      company_id: A,
      deleted_at: null,
      order_code: code,
      description: "Assigned work",
      status,
      indirizzo_lavori: null,
      percentuale_avanzamento: 0,
      work_start_date: null,
      work_end_date: null,
      work_start_time: null,
      work_end_time: null,
      work_address: null,
      work_lat: null,
      work_lng: null,
    },
  };
}
const page = (
  rows = [row()],
  next: string | null = null,
  mode = "assigned",
): {
  data: {
    mode: string;
    actor: string;
    company: string;
    rows: CampoResolvedAssignment[];
    next: string | null;
  };
  error: null;
} => ({ data: { mode, actor: U, company: A, rows, next }, error: null });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue(page());
  mocks.from.mockImplementation(() => {
    throw Error("Unexpected legacy table read");
  });
});
describe("unified operational assignment reader", () => {
  it("reads a normal list in one RPC without legacy table or identity arguments", async () => {
    expect((await loadCampoAssignments(U, A)).map((r) => r.id)).toEqual([O]);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_field_sites",
      { _company: A, _order: null, _after: null, _limit: 200 },
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("continues authorized pages and preserves the existing Italian numeric sort", async () => {
    mocks.rpc
      .mockResolvedValueOnce(page([row()], O))
      .mockResolvedValueOnce(page([row(O2, "2")]));
    const rows = await loadCampoAssignments(U, A);
    expect(rows.map((r) => r.id)).toEqual([O2, O]);
    expect(mocks.rpc.mock.calls[1][1]._after).toBe(O);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("keeps closed sites available for an explicit historical lookup", async () => {
    mocks.rpc.mockResolvedValue(page([row(O, "1", "CHIUSO")]));
    expect(await loadCampoAssignments(U, A)).toEqual([]);
    expect(
      (await loadCampoAssignments(U, A, { orderId: O, includeClosed: true }))[0]
        .id,
    ).toBe(O);
    expect(mocks.rpc.mock.calls[1][1]._order).toBe(O);
  });
  it.each(["42501", "57014", "PGRST000", "42883"])(
    "does not fall back on %s",
    async (code) => {
      const error = {
        code,
        message: "A real authorization or transport failure",
      };
      mocks.rpc.mockResolvedValue({ data: null, error });
      await expect(loadCampoAssignments(U, A)).rejects.toEqual(error);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("does not return a partial list when a later page fails", async () => {
    mocks.rpc.mockResolvedValueOnce(page([row()], O)).mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "Revoked" },
    });
    await expect(loadCampoAssignments(U, A)).rejects.toMatchObject({
      code: "42501",
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each(["actor", "company", "order", "finance", "source", "deleted"])(
    "rejects a response with an invalid %s boundary",
    async (kind) => {
      const response = page();
      if (kind === "actor") response.data.actor = "someone-else";
      if (kind === "company") response.data.company = "other-company";
      if (kind === "order") response.data.rows[0].order_id = O2;
      if (kind === "finance")
        Object.assign(response.data.rows[0].order, { total_amount: 100 });
      if (kind === "source")
        Object.assign(response.data.rows[0].sources[0], { kind: "unknown" });
      if (kind === "deleted")
        Object.assign(response.data.rows[0].order, {
          deleted_at: "2026-12-01T10:00:00Z",
        });
      mocks.rpc.mockResolvedValue(response);
      await expect(loadCampoAssignments(U, A)).rejects.toThrow(
        "Elenco cantieri non valido",
      );
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("rejects a row for a different requested order", async () => {
    await expect(loadCampoAssignments(U, A, { orderId: O2 })).rejects.toThrow(
      "Elenco cantieri non valido",
    );
  });
  it.each(["duplicate", "empty", "backward", "changed-mode"])(
    "rejects %s continuation instead of mixing partial authorization",
    async (kind) => {
      mocks.rpc.mockResolvedValueOnce(page([row()], O));
      if (kind === "duplicate") mocks.rpc.mockResolvedValueOnce(page([row()]));
      if (kind === "empty") mocks.rpc.mockResolvedValueOnce(page([]));
      if (kind === "backward")
        mocks.rpc.mockResolvedValueOnce(page([row(O2)], O));
      if (kind === "changed-mode")
        mocks.rpc.mockResolvedValueOnce(page([row(O2)], null, "inherit"));
      await expect(loadCampoAssignments(U, A)).rejects.toThrow(
        "Elenco cantieri non valido",
      );
    },
  );
  it("uses legacy sources only when the new endpoint is actually absent", async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        data: null,
        error: { code: "PGRST202", message: "Function not found" },
      })
      .mockResolvedValueOnce({ data: [], error: null });
    const builder = {
      select: vi.fn(),
      eq: vi.fn(),
      then: Promise.resolve({ data: [], error: null }).then.bind(
        Promise.resolve({ data: [], error: null }),
      ),
    };
    builder.select.mockReturnValue(builder);
    builder.eq.mockReturnValue(builder);
    mocks.from.mockReturnValue(builder);
    expect(await loadCampoAssignments(U, A)).toEqual([]);
    expect(mocks.rpc.mock.calls.map((c) => c[0])).toEqual([
      "authorization_field_sites",
      "programmazione_miei_cantieri",
    ]);
    expect(mocks.from).toHaveBeenCalledWith("order_campo_assignments");
  });
  it("performs no generic read without both company and user", async () => {
    expect(await loadCampoAssignments("", A)).toEqual([]);
    expect(await loadCampoAssignments(U, "")).toEqual([]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

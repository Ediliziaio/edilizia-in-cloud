import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasRapportinoAssignment } from "@/lib/campo/rapportinoAssignment";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), legacy: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc },
}));
vi.mock("@/lib/campo/assignments", () => ({
  loadLegacyCampoAssignments: mocks.legacy,
}));
const U = "af210000-0000-4000-8000-000000000001",
  A = "af210000-0000-4000-8000-000000000002",
  O = "af210000-0000-4000-8000-000000000003";
const data = () => ({ actor: U, company: A, order: O, assigned: true });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ data: data(), error: null });
  mocks.legacy.mockImplementation(() => {
    throw Error("Unexpected legacy read");
  });
});
describe("report assignment preflight", () => {
  it("uses one bounded request without an actor or a site-list read", async () => {
    expect(await hasRapportinoAssignment(O, U, A)).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_field_report_preflight",
      { _company: A, _order: O },
    );
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("keeps a fresh unassigned response without a broader fallback", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ...data(), assigned: false },
      error: null,
    });
    expect(await hasRapportinoAssignment(O, U, A)).toBe(false);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it.each([
    null,
    [],
    { ...data(), actor: "other" },
    { ...data(), company: "other" },
    { ...data(), order: "other" },
    { ...data(), assigned: "true" },
    { ...data(), total_amount: 100 },
  ])("rejects an unverified response %#", async (value) => {
    mocks.rpc.mockResolvedValue({ data: value, error: null });
    await expect(hasRapportinoAssignment(O, U, A)).rejects.toThrow(
      "non verificata",
    );
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it.each(["42501", "57014", "PGRST000", "42883"])(
    "does not fall back on %s",
    async (code) => {
      const error = {
        code,
        message: "Real authorization or transport failure",
      };
      mocks.rpc.mockResolvedValue({ data: null, error });
      await expect(hasRapportinoAssignment(O, U, A)).rejects.toEqual(error);
      expect(mocks.legacy).not.toHaveBeenCalled();
    },
  );
  it.each([
    { code: "PGRST202" },
    {
      code: "42883",
      message:
        "function public.authorization_field_report_preflight(uuid, uuid) does not exist",
    },
  ])(
    "uses only the old reader when the new endpoint is absent %#",
    async (error) => {
      mocks.rpc.mockResolvedValue({ data: null, error });
      mocks.legacy.mockResolvedValue([{ order_id: O }]);
      expect(await hasRapportinoAssignment(O, U, A)).toBe(true);
      expect(mocks.legacy).toHaveBeenCalledExactlyOnceWith(U, A, {
        orderId: O,
        includeClosed: true,
      });
    },
  );
  it.each([
    ["", U, A],
    [O, "", A],
    [O, U, ""],
  ])("does not run an unbounded request %#", async (order, user, company) => {
    expect(await hasRapportinoAssignment(order, user, company)).toBe(false);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});

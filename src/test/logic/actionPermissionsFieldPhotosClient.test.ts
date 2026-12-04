import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateAuthorizationFieldPhotos } from "@/lib/authorization/api";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({
    data: { id: "phase", added: 1, removed: 0, photo_count: 3 },
    error: null,
  });
  mocks.from.mockImplementation(() => {
    throw Error("Unexpected stale list replacement");
  });
});
describe("atomic photo confirmation client", () => {
  it("sends additions/removals rather than a stale complete photo list", async () => {
    expect(
      await updateAuthorizationFieldPhotos(
        "phase",
        ["new", "new"],
        ["old", "old"],
      ),
    ).toEqual({ id: "phase", added: 1, removed: 0, photo_count: 3 });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_field_photo_command",
      { _id: "phase", _add: ["new"], _remove: ["old"] },
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    null,
    [],
    {},
    { id: "other", added: 1, removed: 0, photo_count: 2 },
    { id: "phase", added: -1, removed: 0, photo_count: 2 },
    { id: "phase", added: 1, removed: 0.5, photo_count: 2 },
    { id: "phase", added: 1, removed: 0, photo_count: "2" },
    {
      id: "phase",
      added: 1,
      removed: 0,
      photo_count: 2,
      unexpected: "private",
    },
  ])("rejects an invalid or mismatched confirmation (%j)", async (data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    await expect(
      updateAuthorizationFieldPhotos("phase", ["new"], []),
    ).rejects.toThrow(/Conferma delle foto/);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each(["42501", "PT409", "PGRST202", "57014"])(
    "does not retry or fall back on %s",
    async (code) => {
      const error = { code, message: "Denied or unavailable" };
      mocks.rpc.mockResolvedValue({ data: null, error });
      await expect(
        updateAuthorizationFieldPhotos("phase", [], ["old"]),
      ).rejects.toBe(error);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
});

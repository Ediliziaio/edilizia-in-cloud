import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchAuthorizationFieldSiteHeaders,
  type FieldSiteHeader,
} from "@/lib/authorization/api";
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  abort: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
const row = (id = "order"): FieldSiteHeader => ({
  id,
  order_code: "C-1",
  description: "Work",
  indirizzo_lavori: null,
});
const response = (data: unknown, error: unknown = null) => {
  const promise = Promise.resolve({ data, error });
  return Object.assign(promise, {
    abortSignal: (signal: AbortSignal) => {
      mocks.abort(signal);
      return promise;
    },
  });
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockReturnValue(response([row()]));
  mocks.from.mockImplementation(() => {
    throw Error("Unexpected raw header read");
  });
});
describe("bounded operational site header client", () => {
  it("reuses the existing four fields through a single bounded request", async () => {
    const signal = new AbortController().signal;
    expect(
      await fetchAuthorizationFieldSiteHeaders(
        "company",
        ["order", "order"],
        signal,
      ),
    ).toEqual([row()]);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_field_site_headers",
      { _company: "company", _orders: ["order"] },
    );
    expect(mocks.abort).toHaveBeenCalledWith(signal);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("does not request company-wide headers for an empty list", async () => {
    expect(await fetchAuthorizationFieldSiteHeaders("company", [])).toEqual([]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("batches large visible-site sets without losing an authorized header", async () => {
    const ids = Array.from(
      { length: 2001 },
      (_, i) => "order-" + String(i).padStart(4, "0"),
    );
    mocks.rpc.mockImplementation((_name: string, args: { _orders: string[] }) =>
      response(args._orders.map(row)),
    );
    expect(
      (await fetchAuthorizationFieldSiteHeaders("company", ids)).map(
        (r) => r.id,
      ),
    ).toEqual(ids);
    expect(mocks.rpc.mock.calls.map((call) => call[1]._orders.length)).toEqual([
      1000, 1000, 1,
    ]);
  });
  it.each([
    null,
    {},
    [null],
    [row("other")],
    [row(), row()],
    [{ ...row(), order_code: 1 }],
    [{ ...row(), total_amount: 100 }],
    [{ id: "order" }],
  ])("rejects invalid or out-of-bound rows %#", async (data) => {
    mocks.rpc.mockReturnValue(response(data));
    await expect(
      fetchAuthorizationFieldSiteHeaders("company", ["order"]),
    ).rejects.toThrow("non verificate");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each(["42501", "PGRST202", "57014"])(
    "does not broaden a failed header request %s",
    async (code) => {
      const error = { code, message: "Request failed" };
      mocks.rpc.mockReturnValue(response(null, error));
      await expect(
        fetchAuthorizationFieldSiteHeaders("company", ["order"]),
      ).rejects.toEqual(error);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("does not return a partial set when the next batch fails", async () => {
    const ids = Array.from({ length: 1001 }, (_, i) =>
      String(i).padStart(4, "0"),
    );
    const error = { code: "57014" };
    mocks.rpc
      .mockReturnValueOnce(response(ids.slice(0, 1000).map(row)))
      .mockReturnValueOnce(response(null, error));
    await expect(
      fetchAuthorizationFieldSiteHeaders("company", ids),
    ).rejects.toEqual(error);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

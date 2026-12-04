import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthorizationFieldProgressPermissions } from "@/lib/authorization/api";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  abort: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
const receipt = (ids = ["phase"], revision = 1) => ({
  actor: "actor",
  company: "company",
  order: "order",
  revision,
  mode: "explicit",
  order_progress: false,
  phases: ids.map((id) => ({ id, progress: id === "phase" })),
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
const read = (ids = ["phase"], signal?: AbortSignal) =>
  fetchAuthorizationFieldProgressPermissions(
    "company",
    "order",
    "actor",
    ids,
    signal,
  );
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockReturnValue(response(receipt()));
  mocks.from.mockImplementation(() => {
    throw Error("Unexpected raw permission read");
  });
});
describe("bounded current-actor progress explanations", () => {
  it("sends only resource bounds and validates the returned actor", async () => {
    const signal = new AbortController().signal;
    expect(await read(["phase", "phase"], signal)).toEqual({
      actorId: "actor",
      companyId: "company",
      orderId: "order",
      revision: 1,
      mode: "explicit",
      orderProgress: false,
      phases: { phase: true },
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_field_progress_permissions",
      { _company: "company", _order: "order", _phases: ["phase"] },
    );
    expect(mocks.abort).toHaveBeenCalledWith(signal);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("preserves inheritance instead of inventing a positive grant", async () => {
    mocks.rpc.mockReturnValue(
      response({
        ...receipt(),
        mode: "inherit",
        order_progress: null,
        phases: [{ id: "phase", progress: null }],
      }),
    );
    expect(await read()).toMatchObject({
      mode: "inherit",
      orderProgress: null,
      phases: { phase: null },
    });
  });
  it("checks whole-order progress even when there are no phases", async () => {
    mocks.rpc.mockReturnValue(
      response({ ...receipt([]), order_progress: true }),
    );
    expect(await read([])).toMatchObject({ orderProgress: true, phases: {} });
    expect(mocks.rpc.mock.calls[0][1]._phases).toEqual([]);
  });
  it("uses bounded batches without one request per phase", async () => {
    const ids = Array.from(
      { length: 2001 },
      (_, i) => "phase-" + String(i).padStart(4, "0"),
    );
    mocks.rpc.mockImplementation((_name: string, args: { _phases: string[] }) =>
      response(receipt(args._phases)),
    );
    expect(Object.keys((await read(ids)).phases)).toEqual(ids);
    expect(mocks.rpc.mock.calls.map((call) => call[1]._phases.length)).toEqual([
      1000, 1000, 1,
    ]);
  });
  for (const [name, mutate] of [
    ["actor", (r: ReturnType<typeof receipt>) => ({ ...r, actor: "other" })],
    [
      "company",
      (r: ReturnType<typeof receipt>) => ({ ...r, company: "other" }),
    ],
    ["order", (r: ReturnType<typeof receipt>) => ({ ...r, order: "other" })],
    ["revision", (r: ReturnType<typeof receipt>) => ({ ...r, revision: -1 })],
    ["mode", (r: ReturnType<typeof receipt>) => ({ ...r, mode: "allow" })],
    [
      "missing phase",
      (r: ReturnType<typeof receipt>) => ({
        ...r,
        phases: [] as ReturnType<typeof receipt>["phases"],
      }),
    ],
    [
      "foreign phase",
      (r: ReturnType<typeof receipt>) => ({
        ...r,
        phases: [{ id: "other", progress: true }],
      }),
    ],
    [
      "duplicate phase",
      (r: ReturnType<typeof receipt>) => ({
        ...r,
        phases: [...r.phases, ...r.phases],
      }),
    ],
    [
      "coerced permission",
      (r: ReturnType<typeof receipt>) => ({
        ...r,
        phases: [{ id: "phase", progress: "true" }],
      }),
    ],
    [
      "incoherent inheritance",
      (r: ReturnType<typeof receipt>) => ({ ...r, mode: "inherit" }),
    ],
    [
      "extra field",
      (r: ReturnType<typeof receipt>) => ({ ...r, total_amount: 100 }),
    ],
    [
      "extra phase field",
      (r: ReturnType<typeof receipt>) => ({
        ...r,
        phases: [{ id: "phase", progress: true, cost: 100 }],
      }),
    ],
  ] as const)
    it(`rejects an invalid ${name} without fallback`, async () => {
      mocks.rpc.mockReturnValue(response(mutate(receipt())));
      await expect(read()).rejects.toThrow("non verificati");
      expect(mocks.from).not.toHaveBeenCalled();
    });
  it.each(["42501", "PGRST202", "57014"])(
    "keeps API failure %s explicit",
    async (code) => {
      const error = { code, message: "Request failed" };
      mocks.rpc.mockReturnValue(response(null, error));
      await expect(read()).rejects.toEqual(error);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("does not expose a partial result when permissions change between batches", async () => {
    const ids = Array.from(
      { length: 1001 },
      (_, i) => "phase-" + String(i).padStart(4, "0"),
    );
    mocks.rpc.mockImplementation((_name: string, args: { _phases: string[] }) =>
      response(receipt(args._phases, mocks.rpc.mock.calls.length)),
    );
    await expect(read(ids)).rejects.toThrow("cambiati durante la verifica");
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it("does not expose a partial result after a later denial", async () => {
    const ids = Array.from(
      { length: 1001 },
      (_, i) => "phase-" + String(i).padStart(4, "0"),
    );
    mocks.rpc
      .mockImplementationOnce((_name: string, args: { _phases: string[] }) =>
        response(receipt(args._phases)),
      )
      .mockReturnValueOnce(response(null, { code: "42501" }));
    await expect(read(ids)).rejects.toEqual({ code: "42501" });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

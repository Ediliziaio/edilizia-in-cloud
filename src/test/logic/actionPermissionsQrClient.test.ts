import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeQrCommand,
  fetchQrConfigurations,
} from "@/lib/authorization/qrSettings";
import { resolvePublicQr } from "@/lib/qr/publicQr";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: m }));
const A = "a0000000-0000-4000-8000-000000000001",
  ID = "ff180000-0000-4000-8000-000000000001",
  V = "a".repeat(32);
const minimal = () => ({ id: ID, name: "QR", version: V, status: "active" });
const page = (rows: unknown[] = []) => ({
  company_id: A,
  readable: false,
  editable: false,
  archivable: true,
  exportable: false,
  rows,
});
const respond = (data: unknown, error: unknown = null) =>
  m.rpc.mockReturnValue({
    abortSignal: vi.fn().mockResolvedValue({ data, error }),
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.from.mockImplementation(() => {
    throw Error("No broad fallback");
  });
});
describe("bounded QR client contracts", () => {
  it("accepts a minimal archive projection and transmits its exact version", async () => {
    respond(page([minimal()]));
    expect((await fetchQrConfigurations(A)).rows).toEqual([minimal()]);
    respond({ company_id: A, id: ID, operation: "archivia", version: V });
    await executeQrCommand(A, "archivia", ID, {}, V);
    expect(m.rpc).toHaveBeenLastCalledWith("authorization_qr_command", {
      _company: A,
      _id: ID,
      _operation: "archivia",
      _payload: {},
      _expected_version: V,
    });
  });
  it.each([
    { ...page([minimal()]), company_id: "other" },
    page([{ ...minimal(), public_token: "hidden" }]),
    page([{ ...minimal(), destination_url: "hidden" }]),
    page([{ ...minimal(), scan_count: 100 }]),
    page([{ ...minimal(), version: "invalid" }]),
    page([minimal(), minimal()]),
  ])(
    "rejects unrelated fields, companies and invalid identifiers/versions",
    async (data) => {
      respond(data);
      await expect(fetchQrConfigurations(A)).rejects.toThrow(/non valida/);
      expect(m.from).not.toHaveBeenCalled();
    },
  );
  it("does not turn a page failure into a partial or empty success", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({
      ...minimal(),
      id: `ff180000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    }));
    m.rpc
      .mockReturnValueOnce({
        abortSignal: vi
          .fn()
          .mockResolvedValue({ data: page(rows), error: null }),
      })
      .mockReturnValueOnce({
        abortSignal: vi
          .fn()
          .mockResolvedValue({ data: null, error: { code: "42501" } }),
      });
    await expect(fetchQrConfigurations(A)).rejects.toMatchObject({
      code: "42501",
    });
    expect(m.from).not.toHaveBeenCalled();
  });
  it("rejects changing capability projections across pages", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({
      ...minimal(),
      id: `ff180000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    }));
    m.rpc
      .mockReturnValueOnce({
        abortSignal: vi
          .fn()
          .mockResolvedValue({ data: page(rows), error: null }),
      })
      .mockReturnValueOnce({
        abortSignal: vi.fn().mockResolvedValue({
          data: { ...page(), archivable: false },
          error: null,
        }),
      });
    await expect(fetchQrConfigurations(A)).rejects.toThrow(/non valida/);
  });
  it.each([
    { company_id: "other", id: ID, operation: "archivia", version: V },
    {
      company_id: A,
      id: "ff180000-0000-4000-8000-000000000002",
      operation: "archivia",
      version: V,
    },
    { company_id: A, id: ID, operation: "modifica", version: V },
    {
      company_id: A,
      id: ID,
      operation: "archivia",
      version: V,
      actor: "forged",
    },
  ])("requires a matching mutation receipt", async (data) => {
    respond(data);
    await expect(executeQrCommand(A, "archivia", ID, {}, V)).rejects.toThrow(
      /non valida/,
    );
  });
  it("rejects client attempts to set actor, tenant or counters", async () => {
    await expect(
      executeQrCommand(A, "crea", null, { created_by: "other" }),
    ).rejects.toThrow(/non valida/);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
describe("published QR token resolution", () => {
  const device: {
    userAgent: string;
    referrer: string | null;
    language: string;
    platform: string;
  } = {
    userAgent: "Browser",
    referrer: null,
    language: "it",
    platform: "local",
  };
  it("accepts only the bounded public destination without an actor or company claim", async () => {
    respond({
      available: true,
      name: "QR pubblico",
      destination_url: "/received",
    });
    expect(await resolvePublicQr("public-token", device)).toEqual({
      available: true,
      name: "QR pubblico",
      destination_url: "/received",
    });
    expect(m.rpc).toHaveBeenCalledWith("authorization_resolve_public_qr", {
      _token: "public-token",
      _user_agent: "Browser",
      _referrer: null,
      _device: { language: "it", platform: "local" },
    });
    expect(m.from).not.toHaveBeenCalled();
  });
  it.each([
    { available: true, name: "QR", destination_url: "/ok", company_id: A },
    { available: false, name: "Private" },
    { available: "true" },
    { available: true, destination_url: "/ok" },
  ])("rejects extra metadata or malformed availability", async (data) => {
    respond(data);
    await expect(resolvePublicQr("public-token", device)).rejects.toThrow(
      /non valida/,
    );
  });
  it("does not fall back to table enumeration when the resolver fails", async () => {
    respond(null, { code: "42501" });
    await expect(resolvePublicQr("public-token", device)).rejects.toMatchObject(
      { code: "42501" },
    );
    expect(m.from).not.toHaveBeenCalled();
  });
  it("returns the same unavailable result without exposing existence", async () => {
    respond({ available: false });
    expect(await resolvePublicQr("unknown", device)).toEqual({
      available: false,
    });
  });
});

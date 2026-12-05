import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePublicQr } from "@/lib/qr/publicQr";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: m }));
const A = "a0000000-0000-4000-8000-000000000001";
const respond = (data: unknown, error: unknown = null) =>
  m.rpc.mockReturnValue({
    abortSignal: vi.fn().mockResolvedValue({ data, error }),
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.from.mockImplementation(() => {
    throw Error("No table-read fallback");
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

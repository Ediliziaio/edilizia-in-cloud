import { afterEach, expect, it, vi } from "vitest";
import { fetchWithTimeout } from "@/integrations/supabase/timedFetch";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(["auth/v1/token", "rest/v1/profiles"])("interrompe anche il corpo bloccato di %s", async path => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async (_input, init: RequestInit) =>
    new Response(new ReadableStream({
      start(controller) {
        init.signal!.addEventListener("abort", () => controller.error(init.signal!.reason));
      },
    }), { headers: { "content-type": "application/json" } })));
  const input = "https://example.supabase.co/" + path;
  const result = fetchWithTimeout(input).then(r => r.text()).catch(err => err.name);
  await vi.advanceTimersByTimeAsync(25_001);
  expect(await result).toBe("TimeoutError");
});

it("mantiene stato, intestazioni e contenuto degli errori HTTP", async () => {
  vi.stubGlobal("fetch", async () => Response.json({code: "bad_jwt"}, {status: 403}));
  const res = await fetchWithTimeout("https://example.supabase.co/auth/v1/user");
  expect(res.status).toBe(403);
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(await res.json()).toEqual({code: "bad_jwt"});
});

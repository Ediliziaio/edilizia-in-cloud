// @vitest-environment jsdom
/** Il lucchetto della sessione fra schede: durante «Vedi come» non si tocca, fuori sì. */
import { afterEach, describe, expect, it, vi } from "vitest";

async function sessioneCon(inVisita: boolean) {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", "http://localhost:54321");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "chiave");
  // La guardia di rete ha le sue prove: qui conta solo chi prende il lucchetto.
  vi.doMock("@/lib/visita/avvio", () => ({}));
  vi.doMock("@/lib/visita/visita", () => ({ visitaInCorso: (): unknown => (inVisita ? { id: "v" } : null) }));
  const request = vi.fn((_nome: string, opzioni: unknown, lavoro?: (l: unknown) => unknown) =>
    Promise.resolve((lavoro ?? (opzioni as (l: unknown) => unknown))({ name: _nome })));
  vi.stubGlobal("navigator", { ...window.navigator, userAgent: "prova", locks: { request, query: async () => ({ held: [] as unknown[] }) } });
  const { supabase } = await import("@/integrations/supabase/client");
  await supabase.auth.getSession();
  await supabase.auth.stopAutoRefresh();
  return request.mock.calls.length;
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.doUnmock("@/lib/visita/avvio"); vi.doUnmock("@/lib/visita/visita"); vi.resetModules(); });

describe("«Vedi come» e il lucchetto fra le schede", () => {
  it("in visita non lo prende mai: non può toglierlo a chi sta rinnovando", async () => expect(await sessioneCon(true)).toBe(0));
  it("fuori dalla visita resta quello comune", async () => expect(await sessioneCon(false)).toBeGreaterThan(0));
});

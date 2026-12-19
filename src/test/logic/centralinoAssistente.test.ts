/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fishOnboardingInput } from "@/lib/fishOnboarding";
import { enabledFishTools } from "../../../supabase/functions/_shared/fishAgentConfig";
import ts from "typescript";
import { it, expect, vi } from "vitest";
const source = readFileSync(
  "supabase/functions/centralino-assistente/index.ts",
  "utf8",
);
const { outputText } = ts.transpileModule(
  source.slice(source.indexOf("Deno.serve")),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
);
it.each([
  [false, true, true, 403],
  [true, false, true, 403],
  [true, true, false, 429],
  [true, true, true, 200],
] as const)(
  "permesso %s, chiamata propria %s, quota %s",
  async (allowed, own, quota, status) => {
    let handler!: (req: Request) => Promise<Response>;
    const eq = vi.fn(() => q);
    const q = {
      eq,
      select: () => q,
      maybeSingle: async () => ({ data: own ? { id: "call" } : null }),
    };
    const ai = vi.fn(async () => ({
      content: JSON.stringify({
        summary: "ok",
        next: "richiamo",
        missing: "ora",
      }),
    }));
    const response = (_: unknown, status: number) =>
      new Response(null, { status });
    runInNewContext(outputText, {
      Deno: {
        serve: (fn: typeof handler) => (handler = fn),
        env: { get: () => "" },
      },
      Response,
      getCorsHeaders: () => ({}),
      jsonResponse: response,
      errorResponse: response,
      requireAuth: async () => ({ userId: "me" }),
      createClient: () => ({
        rpc: async () => ({ data: allowed }),
        from: () => q,
      }),
      checkRateLimit: async () => ({ allowed: quota }),
      aiRouterComplete: ai,
    });
    const res = await handler(
      new Request("https://test.local", {
        method: "POST",
        body: JSON.stringify({
          company: "office",
          call: "call",
          text: "Sopralluogo",
        }),
      }),
    );
    expect(res.status).toBe(status);
    if (allowed) {
      expect(eq).toHaveBeenCalledWith("company_id", "office");
      expect(eq).toHaveBeenCalledWith("user_id", "me");
      expect(eq).toHaveBeenCalledWith("id", "call");
    }
    expect(ai).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  },
);

it.each(["administration", "voicemail"])(
  "prepara %s senza registrazione e con richiamo confermato",
  (flowId) => {
    const a = fishOnboardingInput({
      flowId,
      name: "Ufficio",
      calendarId: "",
      operatorNumber: "",
      greeting: "",
      expressive: false,
    });
    expect(a.registra_chiamate).toBe(false);
    expect(enabledFishTools(a)).toContain("richiesta_richiamo");
    expect(a.system_prompt).toContain("conferma esplicita");
    expect(enabledFishTools(a)).not.toContain("info_cliente");
  },
);

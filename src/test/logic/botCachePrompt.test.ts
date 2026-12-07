// @vitest-environment node
// Il bot WhatsApp chiede la cache del prompt ad Anthropic (07/12/2026): prima ogni
// messaggio pagava ~31k token pieni (istruzioni + strumenti, sempre uguali).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const inviati: any[] = [];
let env: Record<string, string> = {};
beforeEach(() => {
  inviati.length = 0;
  env = { OPENROUTER_API_KEY: "test" };
  vi.stubGlobal("Deno", { env: { get: (k: string) => env[k] } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    inviati.push(JSON.parse(init.body));
    return new Response(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 31000, completion_tokens: 10, total_tokens: 31010, cost: 0.004 },
      model: "anthropic/claude-haiku-4.5",
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const istruzioni = "Sei il bot operativo. ".repeat(200);
const messaggi = [
  { role: "system", content: istruzioni },
  { role: "system", content: "[CONTESTO ATTUALE DEL TURNO]\nOggi è lunedì 7 dicembre, ore 11:30" },
  { role: "user", content: "Ciao" },
];
async function chiama(model: string) {
  const { callOpenRouter } = await import("../../../supabase/functions/_shared/ai-provider/openrouter");
  return callOpenRouter({ model, messages: messaggi, tools: [], maxRetries: 0 } as never, { task_kind: "bot_operativo_titolare" });
}

describe("cache del prompt nel percorso del bot", () => {
  it("con Haiku le istruzioni fisse portano il segnalibro della cache, e la coda anche", async () => {
    await chiama("anthropic/claude-haiku-4.5");
    const corpo = inviati[0];
    expect(corpo.messages[0].content[0]).toMatchObject({ type: "text", text: istruzioni, cache_control: { type: "ephemeral" } });
    expect(corpo.messages[0].content[0].cache_control.ttl).toBeUndefined(); // 5 minuti, come silvio-chat
    expect(corpo.cache_control).toEqual({ type: "ephemeral" });
    expect(corpo.messages[2]).toEqual({ role: "user", content: "Ciao" });
  });
  it("con un modello non Anthropic la richiesta resta com'era", async () => {
    await chiama("openai/gpt-4o-mini");
    const corpo = inviati[0];
    expect(corpo.messages[0]).toEqual({ role: "system", content: istruzioni });
    expect(corpo.cache_control).toBeUndefined();
  });
  it("si spegne senza ripubblicare con AI_PROMPT_CACHE_DISABLED", async () => {
    env.AI_PROMPT_CACHE_DISABLED = "true";
    await chiama("anthropic/claude-haiku-4.5");
    expect(typeof inviati[0].messages[0].content).toBe("string");
    expect(inviati[0].cache_control).toBeUndefined();
  });
});

describe("la copia della funzione di cache è identica a quella del router", () => {
  it("stessi messaggi in uscita per gli stessi ingressi", async () => {
    const { cachePromptAnthropic: delRouter } = await import("../../../supabase/functions/_shared/aiRouter");
    const { cachePromptAnthropic: delBot } = await import("../../../supabase/functions/_shared/promptCacheAnthropic");
    for (const [model, opzioni] of [
      ["anthropic/claude-haiku-4.5", { ttl: "5m", coda: true }],
      ["anthropic/claude-sonnet-4.5", undefined],
      ["openai/gpt-4o-mini", { coda: true }],
    ] as const) {
      expect(delBot(model, messaggi as never, opzioni as never)).toEqual(delRouter(model, messaggi as never, opzioni as never));
    }
  });
});

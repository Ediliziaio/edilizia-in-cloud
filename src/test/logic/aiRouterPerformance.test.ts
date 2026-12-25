import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiTurnControl } from "../../../supabase/functions/_shared/aiTurnControl";
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ checkPaymentMethod: vi.fn(async () => ({ allowed: true })) }));
vi.mock("../../../supabase/functions/_shared/allarmeAI.ts", () => ({ segnalaErroreAI: vi.fn() }));
import { erroreAiPerUtente } from "../../../supabase/functions/_shared/erroriAi";
import { aiRouterComplete } from "../../../supabase/functions/_shared/aiRouter";

function db(primary = "openai/gpt-5", fallbacks: string[] = [], budget: Record<string, unknown> | null = null) {
  const insert = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
    if (name === "get_ai_router_config") return { data: { primary_model: primary, fallback_models: fallbacks, default_params: {}, tier_key: "test" } };
    if (name === "precheck_ai_credit") return { data: { ok: true } };
    if (name === "charge_ai_call") return { data: { success: true, ledger_id: "ledger", cost_billed_eur: 0.02 } };
    return { data: name === "check_company_budget_v2" ? budget : null };
  });
  return { rpc, from: vi.fn(() => ({ insert })), insert };
}
const answer = (cost = 0.01) => new Response(JSON.stringify({ id: "generation-test", choices: [{ message: { content: "Risposta" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 100, completion_tokens: 50, cost, prompt_tokens_details: { cache_write_tokens: 10 } } }), { headers: { "Content-Type": "application/json" } });

describe("router performance controls (fake provider, no paid calls)", () => {
  beforeEach(() => vi.stubGlobal("Deno", { env: { get: (key: string) => key === "OPENROUTER_API_KEY" ? "test-not-a-secret" : undefined } }));
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("uses the same reasoning output limit in precheck and actual request", async () => {
    const supabase = db(); const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => answer()); vi.stubGlobal("fetch", fetcher);
    const turn = new AiTurnControl();
    await aiRouterComplete({ supabase, taskKey: "persona_silvio", companyId: "company", userId: "user", messages: [{ role: "user", content: "Ciao" }],
      params: { max_tokens: 2500 }, turnControl: turn, sessionId: "opaque-session" });
    const precheck = supabase.rpc.mock.calls.find(c => c[0] === "precheck_ai_credit")!;
    expect(precheck[1]).toMatchObject({ p_tokens_out: 6000 });
    const body = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ max_tokens: 6000, session_id: "opaque-session" });
    expect(body.provider).toBeUndefined();
    expect(turn.snapshot()).toMatchObject({ input_tokens: 100, output_tokens: 50, billed_cost_eur: 0.02, cache_write_tokens: 10 });
  });
  it("routes by latency only when the endpoint explicitly opts in, preserving schema requirements", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => answer()); vi.stubGlobal("fetch", fetcher);
    await aiRouterComplete({ supabase: db("openai/gpt-4o-mini"), taskKey: "test", messages: [{ role: "user", content: "test" }],
      preferLowLatency: true, responseFormat: { type: "json_object" } });
    const body = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ model: "openai/gpt-4o-mini", provider: { sort: "latency", require_parameters: true }, response_format: { type: "json_object" } });
    expect(body.provider.data_collection).toBeUndefined();
  });
  it("preserves an explicitly zero provider price instead of estimating a paid price", async () => {
    const supabase = db(); vi.stubGlobal("fetch", vi.fn(async () => answer(0)));
    const result = await aiRouterComplete({ supabase, taskKey: "test", messages: [{ role: "user", content: "test" }] });
    expect(result.costUsd).toBe(0);
    expect(supabase.from).not.toHaveBeenCalledWith("ai_pricing_tiers");
  });
  it("an exact-model experiment cannot silently fall back and passes explicit reasoning", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("model unavailable", { status: 400 })); vi.stubGlobal("fetch", fetcher);
    await expect(aiRouterComplete({ supabase: db("openai/gpt-4o-mini", ["google/gemini-2.5-flash"]), taskKey: "test", forceModel: "anthropic/claude-haiku-5.5", disableModelFallback: true,
      params: { max_tokens: 6000, reasoning: { effort: "low" } }, messages: [{ role: "user", content: "test" }] })).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledOnce();
    const body = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ model: "anthropic/claude-haiku-5.5", reasoning: { effort: "low" } }); expect(body.temperature).toBeUndefined(); expect(body.top_p).toBeUndefined();
  });
  it.each(["anthropic/claude-haiku-5.5", "anthropic/claude-sonnet-5.5", "openai/gpt-6.1-sol"])("routes %s without unsupported sampling parameters even from config defaults", async model => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => answer()); vi.stubGlobal("fetch", fetcher);
    await aiRouterComplete({ supabase: db(model), taskKey: "test", params: { temperature: 0.2, top_p: 0.8, reasoning: { effort: "low" } }, messages: [{ role: "user", content: "test" }], preferLowLatency: true });
    const body = JSON.parse(fetcher.mock.calls[0][1]!.body as string); expect(body.temperature).toBeUndefined(); expect(body.top_p).toBeUndefined(); expect(body.reasoning.effort).toBe("low"); expect(body.provider.require_parameters).toBe(true);
  });
  it("modello unico: una chiamata sola, e a budget quasi finito usa quello economico invece di fermarsi", async () => {
    const quasiFinito = { effective_cap_status: "soft_cap", on_soft_cap: "downgrade_models" };
    const prova = async (budget: typeof quasiFinito | null, extra = {}) => {
      const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("no", { status: 400 })); vi.stubGlobal("fetch", fetcher);
      const errore = await aiRouterComplete({ supabase: db("openai/gpt-4o", ["openai/gpt-4o-mini", "x/y"], budget), taskKey: "test", companyId: "company", userId: "user",
        messages: [{ role: "user", content: "test" }], ...extra }).catch((e: unknown) => e);
      return { modelli: fetcher.mock.calls.map(([, i]) => JSON.parse(i!.body as string).model), errore };
    };
    expect((await prova(null, { modelloUnico: true })).modelli).toEqual(["openai/gpt-4o"]);
    expect((await prova(quasiFinito, { modelloUnico: true })).modelli).toEqual(["openai/gpt-4o-mini"]);
    expect((await prova(quasiFinito, { modelloUnico: true, forceModel: "anthropic/claude-haiku-5.5" })).modelli).toEqual(["anthropic/claude-haiku-5.5"]);
    // Come chiama `aiOcrComplete`, cioè tutti i lettori di documenti: resta Haiku.
    const lettore = { modelloUnico: true, disableModelFallback: true, forceModel: "anthropic/claude-haiku-5.5" };
    expect((await prova(quasiFinito, lettore)).modelli).toEqual(["anthropic/claude-haiku-5.5"]);
    expect((await prova({ ...quasiFinito, on_soft_cap: "block" }, lettore)).modelli).toEqual([]);
    expect((await prova({ effective_cap_status: "hard_cap", on_soft_cap: "downgrade_models" }, lettore)).modelli).toEqual([]);
    const fermo = await prova(quasiFinito, { disableModelFallback: true });
    expect(fermo.modelli).toEqual([]);
    expect(erroreAiPerUtente(fermo.errore)).toMatchObject({ status: 402, body: { code: "insufficient_credits", motivo: "budget_piano" } });
  });
  it("cannot reset the attempt limit through a retry or fallback", async () => {
    vi.useFakeTimers();
    const supabase = db("anthropic/claude-sonnet-4.5", ["openai/gpt-4o-mini"]);
    const fetcher = vi.fn(async () => new Response("unavailable", { status: 503 })); vi.stubGlobal("fetch", fetcher);
    const turn = new AiTurnControl({ maxAttempts: 1 });
    const result = aiRouterComplete({ supabase, taskKey: "test", messages: [{ role: "user", content: "test" }], turnControl: turn });
    const assertion = expect(result).rejects.toThrow("attempts");
    await vi.runAllTimersAsync(); await assertion;
    expect(fetcher).toHaveBeenCalledOnce();
    expect(turn.snapshot()).toMatchObject({ provider_attempts: 1, usage_complete: false });
  });
  it("aggregates tool iterations while retaining per-call billing", async () => {
    const supabase = db(); vi.stubGlobal("fetch", vi.fn(async () => answer()));
    const turn = new AiTurnControl();
    for (let i = 0; i < 3; i++) await aiRouterComplete({ supabase, taskKey: "persona_silvio", companyId: "company", userId: "user",
      idempotencyKey: `request-iteration-${i}`, messages: [{ role: "user", content: "test" }], turnControl: turn });
    expect(turn.snapshot()).toMatchObject({ provider_attempts: 3, input_tokens: 300, output_tokens: 150, billed_cost_eur: 0.06 });
    expect(supabase.rpc.mock.calls.filter(c => c[0] === "charge_ai_call")).toHaveLength(3);
  });
  it("does not restart the deadline for a retry or fallback", async () => {
    vi.useFakeTimers();
    let now = 0;
    const turn = new AiTurnControl({ durationMs: 5000 }, () => now);
    const fetcher = vi.fn(async () => { now = 5000; return new Response("unavailable", { status: 503 }); });
    vi.stubGlobal("fetch", fetcher);
    const result = aiRouterComplete({ supabase: db("anthropic/claude-sonnet-4.5", ["openai/gpt-4o-mini"]),
      taskKey: "test", messages: [{ role: "user", content: "test" }], turnControl: turn });
    const assertion = expect(result).rejects.toThrow("time");
    await vi.runAllTimersAsync(); await assertion;
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("includes paid usage from an empty answer discarded before fallback", async () => {
    const empty = new Response(JSON.stringify({ choices: [{ message: { content: "" }, finish_reason: "length" }],
      usage: { prompt_tokens: 200, completion_tokens: 6000, cost: 0.04 } }));
    const fetcher = vi.fn().mockResolvedValueOnce(empty).mockImplementation(() => answer());
    vi.stubGlobal("fetch", fetcher);
    const turn = new AiTurnControl();
    await aiRouterComplete({ supabase: db("openai/gpt-5", ["openai/gpt-4o-mini"]), taskKey: "test",
      messages: [{ role: "user", content: "test" }], turnControl: turn });
    expect(turn.snapshot()).toMatchObject({ provider_attempts: 2, input_tokens: 300, output_tokens: 6050,
      reported_cost_usd: 0.05, usage_complete: true, provider_cost_complete: true });
  });
  it("includes tool-call arguments in the input budget even when content is empty", async () => {
    const fetcher = vi.fn(async () => answer()); vi.stubGlobal("fetch", fetcher);
    const turn = new AiTurnControl({ maxEstimatedInputTokens: 100 });
    const messages = [{ role: "assistant" as const, content: "", tool_calls: [{ id: "tool-1", type: "function",
      function: { name: "example", arguments: JSON.stringify({ text: "x".repeat(1000) }) } }] }];
    await expect(aiRouterComplete({ supabase: db(), taskKey: "test", messages, turnControl: turn })).rejects.toThrow("tokens");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("delivers real streamed text and collects usage from the final SSE event", async () => {
    const events: Array<{
      id?: string;
      choices: Array<{ index: number; delta: { role?: string; content: string }; finish_reason?: string }>;
      usage?: { prompt_tokens: number; completion_tokens: number; cost: number };
    }> = [
      { id: "stream-test", choices: [{ index: 0, delta: { role: "assistant", content: "Ciao" } }] },
      { choices: [{ index: 0, delta: { content: ", ecco i dati." }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 120, completion_tokens: 20, cost: 0.003 } },
    ];
    const wire = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(wire, { headers: { "Content-Type": "text/event-stream" } })));
    const turn = new AiTurnControl(); const onDelta = vi.fn();
    const result = await aiRouterComplete({ supabase: db("openai/gpt-4o-mini"), taskKey: "test",
      messages: [{ role: "user", content: "test" }], turnControl: turn, onDelta });
    expect(onDelta.mock.calls.map(c => c[0])).toEqual(["Ciao", "Ciao, ecco i dati."]);
    expect(result.content).toBe("Ciao, ecco i dati.");
    expect(turn.snapshot()).toMatchObject({ input_tokens: 120, output_tokens: 20, reported_cost_usd: 0.003, usage_complete: true });
  });
});

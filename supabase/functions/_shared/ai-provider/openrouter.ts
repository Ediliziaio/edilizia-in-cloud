// MP05 — Chiamata diretta a OpenRouter con retry + timeout.
// Il wrapper chiamante (index.ts) gestisce la fallback chain.

import { cachePromptAnthropic } from "../promptCacheAnthropic.ts";
import { makeAIError, type AIProviderError } from "./types.ts";
import { segnalaErroreAI } from "../allarmeAI.ts";
import { AiTurnLimitError, type AiTurnControl } from "../aiTurnControl.ts";

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_RETRIES = 2;

export interface OpenRouterParams {
  model: string;
  messages: unknown[];
  tools?: unknown[];
  tool_choice?: "auto" | "none" | "required";
  temperature?: number;
  max_tokens?: number;
  response_format?: { type: "json_object" } | {
    type: "json_schema";
    json_schema: { name: string; strict: true; schema: Record<string, unknown> };
  };
  provider?: {
    data_collection: "deny";
    zdr: true;
    require_parameters: true;
    max_price?: { prompt: number; completion: number };
  };
  maxRetries?: 0;
  session_id?: string;
  /**
   * Quanto aspettare la risposta, per questa chiamata sola (16/11/2026).
   *
   * Il valore di serie, 25 secondi, va bene per una domanda a Silvio ma non per la lettura
   * di un PDF: 16 allegati di fattura di quattro aziende sono morti su «Timeout dopo
   * 25000ms» e, finiti i sei tentativi, nessuno li ha più ripresi. Chi legge un documento
   * chiede più tempo qui, senza allungarlo a tutti. Il tetto vero resta quello di chi
   * chiama: pg_net chiude la connessione alla sua scadenza e il lavoro si perde.
   */
  timeoutMs?: number;
}

export interface OpenRouterResult {
  content: string | null;
  tool_calls: unknown[];
  model: string;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  cost_usd: number;
  /** true = costo stimato localmente (OpenRouter non ha mandato il costo).
   *  false = costo reale fornito da OpenRouter (`usage.cost` nel corpo). */
  cost_is_estimated: boolean;
  /** Id della generazione su OpenRouter (`gen-…`): serve a unire il registro all'export. */
  generation_id?: string | null;
  finish_reason: string;
  latency_ms: number;
}

export async function callOpenRouter(
  params: OpenRouterParams,
  metadata: { task_kind: string; company_id?: string | null; turnControl?: AiTurnControl },
): Promise<OpenRouterResult> {
  try {
    return await chiamaOpenRouter(params, metadata);
  } catch (e) {
    if (e instanceof AiTurnLimitError) throw e;
    // Credito finito (402), chiave rifiutata (401), tetto della chiave: si
    // segnala QUI, dove nasce l'errore, per tutte le funzioni che passano da
    // questo client — anche quelle che lo chiamano senza la catena di ripiego
    // di index.ts (allarmeAI.ts). Non aspetta e non lancia: l'errore vero
    // prosegue com'era.
    segnalaErroreAI(e, {
      funzione: metadata.task_kind,
      modello: params.model,
      companyId: metadata.company_id,
    });
    throw e;
  }
}

async function chiamaOpenRouter(
  params: OpenRouterParams,
  metadata: { task_kind: string; company_id?: string | null; turnControl?: AiTurnControl },
): Promise<OpenRouterResult> {
  const apiKey = Deno.env.get("OPENROUTER_API_KEY");
  if (!apiKey) {
    throw makeAIError(
      "invalid_api_key",
      "OPENROUTER_API_KEY non configurata in Supabase secrets",
      false,
    );
  }

  const appName = Deno.env.get("OPENROUTER_APP_NAME") ?? "EdiliziaInCloud";
  const siteUrl =
    Deno.env.get("OPENROUTER_SITE_URL") ?? "https://www.ediliziaincloud.com";

  const backoff = [500, 2000];
  let lastError: AIProviderError | null = null;

  const { maxRetries = DEFAULT_RETRIES, ...payload } = params;
  // Prompt caching sui modelli Anthropic (07/12/2026): istruzioni e strumenti
  // (~30k token, uguali a ogni messaggio del bot) si rileggono a 0,1× invece di
  // pagarli pieni. Stesso meccanismo e stessi kill-switch del router
  // (AI_PROMPT_CACHE_DISABLED, AI_PROMPT_CACHE_TAIL_DISABLED). Altri modelli: invariato.
  const conCache = (() => {
    if (!String(payload.model ?? "").startsWith("anthropic/")) return payload;
    const { messages, cacheCoda } = cachePromptAnthropic(
      String(payload.model),
      payload.messages as Array<{ role: string; content: unknown }>,
      { ttl: "5m", coda: true },
    );
    return { ...payload, messages, ...(cacheCoda ? { cache_control: { type: "ephemeral" } } : {}) };
  })();
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptId = metadata.turnControl?.beginAttempt(JSON.stringify([params.messages, params.tools ?? []]).length, params.max_tokens ?? 1500);
    const chiesto = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : DEFAULT_TIMEOUT_MS;
    const timeoutMs = Math.min(chiesto, metadata.turnControl?.remainingMs() ?? chiesto);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const startMs = Date.now();

    try {
      const resp = await fetch(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
          "HTTP-Referer": siteUrl,
          "X-Title": appName,
          "X-OR-Task-Kind": metadata.task_kind,
          ...(metadata.company_id
            ? { "X-OR-Company": metadata.company_id }
            : {}),
        },
        // `usage: { include: true }`: senza, OpenRouter non manda il costo vero
        // (`usage.cost`) e si ricade nella stima fissa 1,5/6 $ per milione di token.
        body: JSON.stringify({ ...conCache, usage: { include: true } }),
        signal: controller.signal,
      });
      if (resp.status === 429) {
        const body = await safeRead(resp);
        lastError = makeAIError(
          "rate_limit",
          `OpenRouter 429: ${body}`,
          true,
          429,
        );
        if (attempt < maxRetries) {
          await sleep(backoff[attempt] ?? 2000);
          continue;
        }
        throw lastError;
      }

      if (resp.status >= 500) {
        const body = await safeRead(resp);
        lastError = makeAIError(
          "provider_outcome_unknown",
          `OpenRouter ${resp.status}: ${body}`,
          false,
          resp.status,
        );
        throw lastError;
      }

      if (resp.status === 402) {
        throw makeAIError("provider_credits_exhausted", "OpenRouter credit unavailable", false, 402);
      }

      if (resp.status === 401 || resp.status === 403) {
        throw makeAIError(
          "invalid_api_key",
          `OpenRouter ${resp.status}`,
          false,
          resp.status,
        );
      }

      if (resp.status === 404) {
        throw makeAIError(
          "model_not_found",
          `Model not available: ${params.model}`,
          false,
          404,
        );
      }

      if (!resp.ok) {
        const body = await safeRead(resp);
        if (/context.*exceeded|too large|too many tokens/i.test(body)) {
          throw makeAIError("context_too_long", body.substring(0, 300), false, resp.status);
        }
        throw makeAIError(
          "unknown",
          `OpenRouter ${resp.status}: ${body.substring(0, 300)}`,
          false,
          resp.status,
        );
      }

      const json = (await resp.json()) as {
        error?: { code?: number | string; message?: string };
        id?: string;
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: unknown[];
          };
          finish_reason?: string;
        }>;
        model?: string;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
          /** Costo vero della chiamata in USD, presente solo se richiesto con `usage: { include: true }`. */
          cost?: number;
        };
      };

      if (json.error) {
        const code = Number(json.error.code);
        throw makeAIError(code === 402 ? "provider_credits_exhausted" : "provider_outcome_unknown",
          "OpenRouter returned an error body", false, Number.isFinite(code) ? code : undefined);
      }

      if (attemptId !== undefined) metadata.turnControl!.recordUsage(attemptId, json.usage);

      const choice = json.choices?.[0];
      if (!choice) {
        throw makeAIError("unknown", "OpenRouter: no choices in response", false);
      }

      // Costo REALE da OpenRouter: sta nel corpo (`usage.cost`, in USD) se lo si
      // chiede con `usage: { include: true }`. L'header `x-or-cost`, che questo
      // codice cercava, nei dati di produzione non arriva mai: fino al 05/10/2026
      // ogni chiamata passava dalla stima fissa 1,5/6 $ per milione di token, che
      // dimezzava Sonnet 4 e gonfiava Haiku del 63%, e il registro la chiamava
      // «non stimata». Se manca tutto si ricade sulla stima, dichiarandola.
      const costoCorpo = typeof json.usage?.cost === "number" ? json.usage.cost : NaN;
      const costHeader = resp.headers.get("x-or-cost");
      const costoHeader = costHeader ? Number(costHeader) : NaN;
      const costoVero = Number.isFinite(costoCorpo) && costoCorpo >= 0
        ? costoCorpo
        : Number.isFinite(costoHeader) && costoHeader >= 0
        ? costoHeader
        : null;
      const costIsEstimated = costoVero === null;
      // Nessun costo noto e nessun conteggio utilizzabile ≠ chiamata gratuita.
      if (costIsEstimated && ![json.usage?.prompt_tokens, json.usage?.completion_tokens]
        .every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) {
        throw makeAIError("cost_unavailable", "Provider cost and token usage unavailable", false);
      }
      const costUsd = costoVero ?? estimateCost(json.usage ?? null, params.model);

      if (costIsEstimated) {
        console.warn(JSON.stringify({
          level: "warn",
          fn: "callOpenRouter",
          msg: "costo non fornito da OpenRouter (né usage.cost né x-or-cost) — stimato localmente, potrebbe non rispecchiare la spesa vera",
          model: params.model,
          task_kind: metadata.task_kind,
        }));
      }

      return {
        content: choice.message?.content ?? null,
        tool_calls: choice.message?.tool_calls ?? [],
        model: json.model ?? params.model,
        usage: {
          prompt_tokens: json.usage?.prompt_tokens ?? 0,
          completion_tokens: json.usage?.completion_tokens ?? 0,
          total_tokens: json.usage?.total_tokens ?? 0,
        },
        cost_usd: isNaN(costUsd) ? 0 : costUsd,
        cost_is_estimated: costIsEstimated,
        generation_id: typeof json.id === "string" ? json.id : null,
        finish_reason: choice.finish_reason ?? "stop",
        latency_ms: Date.now() - startMs,
      };
    } catch (e) {
      clearTimeout(timeoutId);
      const err = e as AIProviderError;
      // DOMException AbortError ha anch'essa un code numerico (20).
      if (typeof err?.code === "string") throw err;
      const asError = e as Error;
      if (asError.name === "AbortError") {
        lastError = makeAIError(
          "timeout",
          `Timeout dopo ${timeoutMs}ms`,
          false,
        );
        throw lastError;
      }
      lastError = makeAIError(
        "provider_outcome_unknown",
        String(asError.message ?? e),
        false,
      );
      throw lastError;
    } finally {
      // Il limite copre anche la lettura del corpo, non solo gli header HTTP.
      clearTimeout(timeoutId);
    }
  }

  throw lastError ?? makeAIError("unknown", "Errore sconosciuto dopo retry", false);
}

async function safeRead(resp: Response): Promise<string> {
  try {
    return (await resp.text()).substring(0, 500);
  } catch {
    return "";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function estimateCost(
  usage: { prompt_tokens?: number; completion_tokens?: number } | null,
  _modelId: string,
): number {
  if (!usage) return 0;
  const avgIn = 1.5;
  const avgOut = 6.0;
  return (
    ((usage.prompt_tokens ?? 0) * avgIn +
      (usage.completion_tokens ?? 0) * avgOut) /
    1_000_000
  );
}

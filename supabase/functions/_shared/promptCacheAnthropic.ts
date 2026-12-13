/**
 * Prompt caching per i modelli Anthropic via OpenRouter (estratto da aiRouter.ts
 * il 07/12/2026 per usarlo anche nel percorso del bot WhatsApp, ai-provider/openrouter.ts,
 * che non chiedeva mai la cache: ogni messaggio pagava ~31k token a prezzo pieno).
 */
// deno-lint-ignore-file no-explicit-any
/**
 * Prepara i messaggi per il prompt caching. NON muta l'array in ingresso (lo
 * riusa il giro di ripiego su altri modelli). Su Anthropic ogni system in testa
 * riceve il suo breakpoint; altrove i system vengono fusi in una sola stringa.
 *
 * Kill-switch senza redeploy: AI_PROMPT_CACHE_DISABLED=true spegne tutto,
 * AI_PROMPT_CACHE_TAIL_DISABLED=true solo il breakpoint di coda,
 * AI_PROMPT_CACHE_TTL=5m forza i 5 minuti a tutti.
 */
export function cachePromptAnthropic(
  model: string,
  messages: Array<{ role: string; content: unknown }>,
  promptCache?: { ttl?: "5m" | "1h"; coda?: boolean },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): { messages: any[]; cacheCoda: boolean } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let finalMessages: any[] = messages;
  const promptCacheEnabled = Deno.env.get("AI_PROMPT_CACHE_DISABLED") !== "true";
  const isAnthropic = model.startsWith("anthropic/");
  const cacheCoda = promptCache?.coda === true && promptCacheEnabled && isAnthropic &&
    Deno.env.get("AI_PROMPT_CACHE_TAIL_DISABLED") !== "true";
  let leadingSystemCount = 0;
  while (
    leadingSystemCount < messages.length &&
    messages[leadingSystemCount]?.role === "system" &&
    typeof messages[leadingSystemCount]?.content === "string"
  ) {
    leadingSystemCount++;
  }
  const totalSystemLen = messages
    .slice(0, leadingSystemCount)
    .reduce((acc, m) => acc + (m.content as string).length, 0);
  if (promptCacheEnabled && isAnthropic && leadingSystemCount >= 1 && totalSystemLen > 800) {
    // Max 4 breakpoint per richiesta Anthropic, compreso quello di coda: i
    // system in eccesso vengono fusi nell'ultimo (caso teorico, oggi sono 1-2).
    const maxSystem = cacheCoda ? 3 : 4;
    const sysMsgs = messages.slice(0, leadingSystemCount);
    const capped = sysMsgs.length > maxSystem
      ? [
        ...sysMsgs.slice(0, maxSystem - 1),
        { role: "system", content: sysMsgs.slice(maxSystem - 1).map((m) => m.content).join("\n\n") },
      ]
      : sysMsgs;
    // TTL: scrivere a 1h costa 2x invece di 1,25x, rileggere sempre 0,1x. Rende
    // solo se oltre il 65% delle scritture viene riletto fra i 5 e i 60 minuti.
    // Chi conosce il proprio traffico lo dice con `promptCache.ttl`: silvio-chat
    // chiede 5m (misurato il 02/11/2026). Senza, resta l'ora storica.
    const ttlLungo = Deno.env.get("AI_PROMPT_CACHE_TTL") !== "5m" && promptCache?.ttl !== "5m";
    finalMessages = [
      ...capped.map((m, idx) => ({
        role: "system",
        content: [{
          type: "text",
          text: m.content,
          cache_control: idx === 0 && ttlLungo
            ? { type: "ephemeral", ttl: "1h" }
            : { type: "ephemeral" },
        }],
      })),
      ...messages.slice(leadingSystemCount),
    ];
  } else if (leadingSystemCount > 1) {
    // Provider non-Anthropic (o cache disabilitata): un solo system string,
    // formato universalmente accettato.
    finalMessages = [
      {
        role: "system",
        content: messages.slice(0, leadingSystemCount).map((m) => m.content).join("\n\n"),
      },
      ...messages.slice(leadingSystemCount),
    ];
  }
  return { messages: finalMessages, cacheCoda };
}

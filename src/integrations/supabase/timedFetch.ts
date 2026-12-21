import { createReadLimit } from "@/lib/limitHeavyReads";
import { supabaseRequestTimeout } from "./requestTimeout";

// Una sessione poteva avviare dieci calcoli insieme. Solo queste letture
// condividono due slot. La scadenza comprende attesa e lettura del corpo.
const lettureContabili = createReadLimit(2);
const calcoli = new Set([
  "cg_get_ce_safe", "cg_get_ce_mensile", "cg_get_ce_mensile_dettaglio",
  "cg_get_marginalita_commesse_safe", "cg_get_sp_safe", "cg_get_indici_avanzati_safe",
  "cg_get_rating_safe", "cg_get_bep_safe", "cg_get_imposte_dettaglio_safe",
  "scadenzario_periodo", "scadenzario_fonti", "scadenzario_totali", "scadenzario_ricerca_documenti",
  "fatture_ricevute_saldi", "bank_movimenti_elenco", "bank_candidati_movimento",
  "bank_candidati_pagina",
]);

export function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit) {
  const timeoutMs = supabaseRequestTimeout(input, init?.method);
  const controller = new AbortController();
  const upstreamSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  let removeUpstreamAbortListener: (() => void) | null = null;
  const timeoutId = window.setTimeout(() => {
    controller.abort(new DOMException(`Supabase request timeout after ${timeoutMs}ms`, "TimeoutError"));
  }, timeoutMs);

  if (upstreamSignal) {
    if (upstreamSignal.aborted) {
      controller.abort(upstreamSignal.reason);
    } else {
      const abortFromUpstream = () => controller.abort(upstreamSignal.reason);
      upstreamSignal.addEventListener("abort", abortFromUpstream, { once: true });
      removeUpstreamAbortListener = () => {
        upstreamSignal.removeEventListener("abort", abortFromUpstream);
      };
    }
  }

  const url = input instanceof Request ? input.url : String(input);
  const rpc = url.split(/[?#]/, 1)[0].match(/\/rest\/v1\/rpc\/([^/]+)\/?$/)?.[1];
  async function esegui(tentativo = 0): Promise<Response> {
    controller.signal.throwIfAborted();
    const options = { ...init, signal: controller.signal };
    const response = import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === '1'
      ? await import('../../../dev/ufficio-locale/trasporto').then(({fetchCopiaLocale}) =>
          fetchCopiaLocale(input, options, import.meta.env.VITE_SUPABASE_URL))
      : await fetch(input, options);
    // fetch si risolve già agli header. Il rinnovo può trattenere il lock
    // della sessione finché auth-js non riceve anche il corpo JSON.
    if (!response.body || !/\/(auth|rest)\/v1\//.test(url.split(/[?#]/, 1)[0]) ||
        !response.headers.get("content-type")?.includes("json")) return response;
    const body = await response.arrayBuffer();
    // Durante il caricamento dello schema PostgREST può rispondere prima di
    // essere pronto. Solo letture di accesso, entro il timeout iniziale.
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (response.status === 503 && method === "GET" && tentativo < 3 &&
        /\/rest\/v1\/(profiles|user_roles)\/?$/.test(url.split(/[?#]/, 1)[0])) {
      let code: unknown;
      try { code = JSON.parse(new TextDecoder().decode(body))?.code; } catch { /* conserva la risposta */ }
      if (code === "PGRST002") {
        const { signal } = controller;
        await new Promise<void>((resolve, reject) => {
          signal.throwIfAborted();
          const timer = window.setTimeout(() => {
            signal.removeEventListener("abort", abort);
            resolve();
          }, 500 * 2 ** tentativo);
          function abort() {
            window.clearTimeout(timer);
            reject(signal.reason);
          }
          signal.addEventListener("abort", abort, { once: true });
        });
        return esegui(tentativo + 1);
      }
    }
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  const richiesta = rpc && calcoli.has(rpc)
    ? lettureContabili(esegui, controller.signal)
    : esegui();
  return richiesta.finally(() => {
    window.clearTimeout(timeoutId);
    removeUpstreamAbortListener?.();
  });
}

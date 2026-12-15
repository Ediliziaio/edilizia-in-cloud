import { supabaseRequestTimeout } from "./requestTimeout";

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

  const richiesta = import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === '1'
    ? import('../../../dev/ufficio-locale/trasporto').then(({fetchCopiaLocale}) => fetchCopiaLocale(input, { ...init, signal: controller.signal }, import.meta.env.VITE_SUPABASE_URL))
    : fetch(input, { ...init, signal: controller.signal });
  // fetch si risolve già agli header. Il rinnovo può trattenere il lock
  // della sessione finché auth-js non riceve anche il corpo JSON.
  return richiesta.then(async response => {
    const url = input instanceof Request ? input.url : String(input);
    if (!response.body || !/\/(auth|rest)\/v1\//.test(url.split(/[?#]/, 1)[0]) ||
        !response.headers.get("content-type")?.includes("json")) return response;
    const body = await response.arrayBuffer();
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }).finally(() => {
    window.clearTimeout(timeoutId);
    removeUpstreamAbortListener?.();
  });
}

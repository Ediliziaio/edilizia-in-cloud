// Local lab by default. The full-app QA tab may explicitly select the real
// authenticated RPC with ?ricerca_reale=1; this is never an automatic fallback.
export const supabase = {
  rpc(name: string, args: Record<string, unknown>) {
    let signal: AbortSignal | undefined;
    const request = {
      abortSignal(value: AbortSignal) { signal = value; return request; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        if (new URL(window.location.href).searchParams.get('ricerca_reale') === '1') {
          return import('@/integrations/supabase/client').then(({ supabase: realClient }) => {
            const query = realClient.rpc(name as never, args as never);
            return signal ? query.abortSignal(signal) : query;
          }).then(resolve, reject);
        }
        return fetch('/__search-engine/rpc', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, args }), signal,
        }).then(async response => {
          const value = await response.json();
          return response.ok ? { data: value, error: null } : { data: null, error: value };
        }).then(resolve, reject);
      },
    };
    return request;
  },
};

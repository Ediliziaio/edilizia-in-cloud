// This adapter exists only in the isolated local lab. No remote fallback.
export const supabase = {
  rpc(name: string, args: Record<string, unknown>) {
    let signal: AbortSignal | undefined;
    const request = {
      abortSignal(value: AbortSignal) { signal = value; return request; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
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

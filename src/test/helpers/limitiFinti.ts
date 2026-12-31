/** `check_ai_router_rate_limit` in memoria: conta e registra insieme, come la funzione vera. */
export function limitiFinti() {
  const conteggi = new Map<string, number>();
  return async (nome: string, a: Record<string, unknown>) => {
    if (nome !== "check_ai_router_rate_limit") return { data: true, error: null as null };
    const chiave = `${a.p_function_name}|${a.p_caller_id}`, n = conteggi.get(chiave) ?? 0;
    if (n >= Number(a.p_max_calls)) return { data: { allowed: false, retry_after_seconds: a.p_window_seconds }, error: null as null };
    conteggi.set(chiave, n + 1);
    return { data: { allowed: true }, error: null as null };
  };
}

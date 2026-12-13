// Una sola sottoscrizione per cache, utente e azienda. Nessun dato di autorizzazione
// viene memorizzato qui. L'ultimo componente smontato rilascia il canale.
type Watch = { refs: number; stop: () => void };
const watches = new WeakMap<object, Map<string, Watch>>();

export function sharePermissionWatch(
  cache: object,
  user: string,
  company: string,
  start: () => () => void,
) {
  const key = JSON.stringify([user, company]);
  const entries = watches.get(cache) ?? new Map<string, Watch>();
  watches.set(cache, entries);
  const watch = entries.get(key) ?? { refs: 0, stop: start() };
  entries.set(key, watch);
  watch.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--watch.refs === 0) {
      entries.delete(key);
      watch.stop();
    }
  };
}

export function permissionFailure(error: unknown) {
  const e = error as { code?: string; status?: number; message?: string } | null;
  if (e?.code === "42703" || e?.code === "PGRST204") return "column";
  if (e?.code === "42501" || e?.status === 403) return "forbidden";
  if (e?.code === "PGRST301" || e?.code === "PGRST303" || e?.status === 401) return "session";
  if (e?.code === "PGRST116") return "configuration";
  if (e?.code === "57014" || e?.code === "PGRST003" || (e?.status ?? 0) >= 500) return "database";
  if (/fetch|network|timeout|timed out|tempo scaduto|connessione/i.test(e?.message ?? "")) return "network";
  return "unknown";
}

export function retryPermissionRead(attempt: number, error: unknown) {
  const kind = permissionFailure(error);
  return attempt < 1 && (kind === "network" || kind === "database");
}

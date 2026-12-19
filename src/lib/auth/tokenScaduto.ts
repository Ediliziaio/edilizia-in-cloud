/** Solo un suggerimento per programmare le richieste. Decide sempre il server. */
export function tokenScaduto(token: string, ora: number): boolean {
  try {
    const payload = token.split(".")[1];
    if (!payload) return false;
    const { exp } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof exp === "number" && Number.isFinite(exp) && exp * 1000 <= ora;
  } catch {
    return false;
  }
}

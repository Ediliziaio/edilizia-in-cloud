const ordine = { critical: 0, warning: 1, info: 2 };
type Avviso = {
  id: string; severity: keyof typeof ordine; created_at: string; expires_at: string | null;
  dedup_key: string; target_user_id: string | null;
};

export function prioritaAvvisi<T extends Avviso>(avvisi: T[], user: string, limite: number, ora: number) {
  const visti = new Set<string>();
  return avvisi.filter(a => (!a.target_user_id || a.target_user_id === user)
    && (a.expires_at === null || Date.parse(a.expires_at) > ora))
    .sort((a,b) => ordine[a.severity] - ordine[b.severity] || Date.parse(b.created_at) - Date.parse(a.created_at))
    .filter(a => {
      const chiave = a.dedup_key || a.id;
      if (visti.has(chiave)) return false;
      visti.add(chiave);
      return true;
    }).slice(0, Math.max(0, limite));
}

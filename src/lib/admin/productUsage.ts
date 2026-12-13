import type { AdminCompany } from "./dashboardPayloads";
export type UsageFilter = "all" | "recent" | "quiet" | "never" | "documents";
export type UsageSort = "access" | "users" | "documents" | "name";
const DAY = 86_400_000;
/** Invalid/future timestamps are unknown, never evidence of inactivity. */
export function accessTime(value: string | null, now: number): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now ? time : null;
}
export function usageMatches(company: AdminCompany, filter: UsageFilter, now: number): boolean {
  if (filter === "recent") return company.utenti_attivi_7g > 0;
  if (filter === "documents") return company.ordini_30g + company.preventivi_30g > 0;
  const operational = ["active", "free", "trial"].includes(company.stato);
  if (filter === "never") return operational && company.ultimo_accesso === null && company.utenti_attivi_7g === 0;
  if (filter === "quiet") {
    const time = accessTime(company.ultimo_accesso, now);
    return operational && company.utenti_attivi_7g === 0 && time !== null && now - time >= 21 * DAY;
  }
  return true;
}
export function selectUsageCompanies(rows: AdminCompany[], filter: UsageFilter, search: string, sort: UsageSort, now: number): AdminCompany[] {
  const needle = search.trim().toLocaleLowerCase("it");
  return rows.filter(row => usageMatches(row, filter, now) && (!needle || [row.nome, row.piano ?? ""].some(value => value.toLocaleLowerCase("it").includes(needle))))
    .sort((a, b) => {
      const diff = sort === "users" ? b.utenti_attivi_7g - a.utenti_attivi_7g
        : sort === "documents" ? (b.ordini_30g + b.preventivi_30g) - (a.ordini_30g + a.preventivi_30g)
        : sort === "access" ? (accessTime(b.ultimo_accesso, now) ?? -Infinity) - (accessTime(a.ultimo_accesso, now) ?? -Infinity) : 0;
      return (Number.isNaN(diff) ? 0 : diff) || a.nome.localeCompare(b.nome, "it") || a.id.localeCompare(b.id);
    });
}

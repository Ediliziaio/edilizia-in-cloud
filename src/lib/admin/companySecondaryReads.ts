export type CountMap = Record<string, number>;
export interface CompanyUserCounts {
  staff: CountMap; customers: CountMap; total: CountMap; mode: "split" | "total-only";
}
type ReadResult = { data: unknown; error: unknown };
function rows(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data) || data.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new Error("Risposta dei conteggi non valida");
  return data as Record<string, unknown>[];
}
function id(row: Record<string, unknown>): string {
  if (typeof row.company_id !== "string" || !row.company_id) throw new Error("Azienda del conteggio non disponibile");
  return row.company_id;
}
function number(value: unknown): number {
  if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && value.trim() === "") || !Number.isFinite(Number(value))) throw new Error("Conteggio non disponibile");
  return Number(value);
}
function count(value: unknown): number {
  const result = number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("Conteggio non valido");
  return result;
}
export function missingCompanyCountsV2(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "42883";
}
export async function loadCompanyUserCounts(read: (name: "get_company_user_counts_v2" | "get_company_user_counts") => PromiseLike<ReadResult>): Promise<CompanyUserCounts> {
  const v2 = await read("get_company_user_counts_v2");
  if (v2.error && !missingCompanyCountsV2(v2.error)) throw v2.error;
  const result: CompanyUserCounts = { staff: {}, customers: {}, total: {}, mode: v2.error ? "total-only" : "split" };
  if (!v2.error) {
    for (const row of rows(v2.data)) {
      const company = id(row);
      result.staff[company] = count(row.staff_count);
      result.customers[company] = count(row.customer_count);
      result.total[company] = count(row.total_count);
    }
  } else {
    const v1 = await read("get_company_user_counts");
    if (v1.error) throw v1.error;
    for (const row of rows(v1.data)) result.total[id(row)] = count(row.user_count);
  }
  return result;
}
export function decodeCompanyOrders(data: unknown) {
  const result: Record<string, { count: number; totalValue: number; lastOrderDate: string | null }> = {};
  for (const row of rows(data)) {
    result[id(row)] = { count: count(row.order_count), totalValue: number(row.total_value), lastOrderDate: typeof row.last_order_date === "string" ? row.last_order_date : null };
  }
  return result;
}
export function decodeCompanyAccess(data: unknown) {
  const result: Record<string, string | null> = {};
  for (const row of rows(data)) {
    const value = row.last_access;
    if (value !== null && (typeof value !== "string" || !Number.isFinite(Date.parse(value)))) throw new Error("Data di accesso non disponibile");
    result[id(row)] = value as string | null;
  }
  return result;
}

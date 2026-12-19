import { describe, expect, it, vi } from "vitest";
import { decodeCompanyAccess, decodeCompanyOrders, loadCompanyUserCounts } from "@/lib/admin/companySecondaryReads";
describe("Conteggi secondari: zero autentici e dati indisponibili", () => {
  it("conserva i conteggi separati e gli zeri autentici", async () => {
    const read = vi.fn().mockResolvedValue({ data: [{ company_id: "a", staff_count: 0, customer_count: 0, total_count: 0 }], error: null });
    const result = await loadCompanyUserCounts(read);
    expect(result).toEqual({ mode: "split", staff: { a: 0 }, customers: { a: 0 }, total: { a: 0 } });
    expect(read).toHaveBeenCalledOnce();
  });
  it("legge customer_count dal contratto nativo", async () => {
    const read = vi.fn().mockResolvedValue({ data: [{ company_id: "a", staff_count: 4, customer_count: 2, total_count: 6 }], error: null });
    await expect(loadCompanyUserCounts(read)).resolves.toMatchObject({ staff: { a: 4 }, customers: { a: 2 } });
  });
  it.each(["42501", "PGRST301", "PGRST302", "XX000"])("errore %s non attiva fallback", async code => {
    const error = { code, message: "Synthetic read failed" };
    const read = vi.fn().mockResolvedValue({ data: null, error });
    await expect(loadCompanyUserCounts(read)).rejects.toEqual(error); expect(read).toHaveBeenCalledOnce();
  });
  it.each(["PGRST202", "42883"])("solo funzione v2 assente (%s) consente il totale legacy", async code => {
    const read = vi.fn().mockResolvedValueOnce({ data: null, error: { code } }).mockResolvedValueOnce({ data: [{ company_id: "a", user_count: 6 }], error: null });
    await expect(loadCompanyUserCounts(read)).resolves.toEqual({ mode: "total-only", staff: {}, customers: {}, total: { a: 6 } });
    expect(read.mock.calls.map(call => call[0])).toEqual(["get_company_user_counts_v2", "get_company_user_counts"]);
  });
  it.each([null, {}, [{ company_id: "a", staff_count: -1, customer_count: 2, total_count: 1 }]])("payload v2 non valido non diventa zero o legacy: %j", async data => {
    const read = vi.fn().mockResolvedValue({ data, error: null });
    await expect(loadCompanyUserCounts(read)).rejects.toThrow(); expect(read).toHaveBeenCalledOnce();
  });
  it("distingue nessun accesso da data non disponibile", () => {
    expect(decodeCompanyAccess([{ company_id: "a", last_access: null }])).toEqual({ a: null });
    expect(() => decodeCompanyAccess(null)).toThrow();
    expect(() => decodeCompanyAccess([{ company_id: "a", last_access: "invalid" }])).toThrow();
  });
  it("non trasforma errori/malformed negli ordini in conteggi zero", () => {
    expect(decodeCompanyOrders([{ company_id: "a", order_count: 0, total_value: 0, last_order_date: null }]).a.count).toBe(0);
    expect(() => decodeCompanyOrders(null)).toThrow();
    expect(() => decodeCompanyOrders([{ company_id: "a", order_count: "oops" }])).toThrow();
  });
});

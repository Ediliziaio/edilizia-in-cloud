import { describe, expect, it } from "vitest";
import { withMinimumOrderCustomer } from "@/lib/orders/minimumCustomerContext";
import type { CompanyCustomer } from "@/hooks/useCompanyCustomers";
interface Row {
  id: string;
  customer_id: string;
  customer: CompanyCustomer | null;
  client_name: string | null;
  client_email: string | null;
  client_phone: string | null;
}
const source = (): Row => ({
  id: "job",
  customer_id: "new",
  customer: null,
  client_name: "Previous customer",
  client_email: "previous@example.test",
  client_phone: "previous phone",
});
describe("minimum job customer display and recipient context", () => {
  it("retains the exact inherited record without replacing its snapshot", () => {
    const row = source();
    expect(withMinimumOrderCustomer(row, false, undefined)).toBe(row);
  });
  it("never sends or displays old contact data while the new linked customer is unresolved", () => {
    const row = source();
    expect(withMinimumOrderCustomer(row, true, undefined)).toMatchObject({
      customer: null,
      client_name: null,
      client_email: null,
      client_phone: null,
    });
    expect(row.client_email).toBe("previous@example.test");
  });
  it("does not substitute a different customer from an existing cached list", () => {
    expect(
      withMinimumOrderCustomer(source(), true, [
        {
          id: "old",
          first_name: "Previous",
          last_name: "Customer",
          email: "previous@example.test",
        },
      ]),
    ).toMatchObject({ customer: null, client_email: null });
  });
  it("uses the current relationship and supports the native four-field picker", () => {
    const row = source();
    expect(
      withMinimumOrderCustomer(row, true, [
        {
          id: "new",
          first_name: "Current",
          last_name: "Customer",
          email: "current@example.test",
        },
      ]),
    ).toMatchObject({
      customer_id: "new",
      client_name: "Current Customer",
      client_email: "current@example.test",
      client_phone: null,
    });
    expect(row.client_name).toBe("Previous customer");
  });
});

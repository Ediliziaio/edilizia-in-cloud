import { describe, expect, it, vi } from "vitest";
import { hostedPhoneContacts } from "../../../dev/company-openwa-local/contacts";
function client(reply: any) {
  const q: any = {};
  for (const m of ["select", "eq", "ilike", "range"]) q[m] = vi.fn(() => q);
  q.then = (resolve: any) => Promise.resolve(reply).then(resolve);
  return { reader: { from: vi.fn(() => q) }, q };
}
describe("Local runtime CRM opt-out lookup", () => {
  it("finds formatted opted-out numbers using the caller company and RLS", async () => {
    const { reader, q } = client({
      data: [{ id: "a", phone: "+39 (333) 123-4567", optout_whatsapp: true }, {
        id: "b",
        phone: "39333123456799",
        optout_whatsapp: false,
      }],
      count: 2,
      error: null,
    });
    expect(await hostedPhoneContacts(reader, "company-a", "393331234567"))
      .toEqual([{
        id: "a",
        phone: "+39 (333) 123-4567",
        optout_whatsapp: true,
      }]);
    expect(q.eq).toHaveBeenCalledWith("company_id", "company-a");
    expect(q.ilike).toHaveBeenCalledWith("phone", "%3%9%3%3%3%1%2%3%4%5%6%7%");
  });
  it.each([{ data: null, error: { message: "denied" }, count: null }, {
    data: [],
    error: null,
    count: 1000,
  }, { data: [], error: null, count: null }])(
    "fails closed on unavailable or truncated lookup",
    async (reply) => {
      const { reader } = client(reply);
      await expect(hostedPhoneContacts(reader, "company-a", "393331234567"))
        .rejects.toThrow("opposizioni");
    },
  );
});

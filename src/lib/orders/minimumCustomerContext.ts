import type { CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { nomeCliente } from "./nuovaCommessaProposte";

/** Preserve inherited data. For an explicit minimum context, contact details
 * must belong to the current FK, never to a previous quote/customer snapshot.
 * This is display data only; the original persisted snapshot is untouched. */
export function withMinimumOrderCustomer<
  T extends { customer_id: string | null },
>(
  row: T | undefined,
  required: boolean,
  choices: CompanyCustomer[] | undefined,
) {
  if (!row || !required) return row;
  const c = choices?.find((candidate) => candidate.id === row.customer_id);
  const customer = c
    ? {
        id: c.id,
        first_name: c.first_name ?? "",
        last_name: c.last_name ?? "",
        business_name: c.business_name,
        email: c.email ?? "",
        phone: c.phone ?? null,
        address: c.address ?? null,
      }
    : null;
  return {
    ...row,
    customer,
    client_name: customer ? nomeCliente(customer) : null,
    client_email: customer?.email ?? null,
    client_phone: customer?.phone ?? null,
  };
}

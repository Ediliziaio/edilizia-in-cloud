import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { isPlainRecord } from "../../../shared/authorization/snapshot";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const counters = [
  "rate",
  "bonus",
  "voci_inserite",
  "voci_aggiornate",
  "voci_rimosse",
  "movimenti_magazzino",
] as const;
const invalid = () =>
  new Error("Il server non ha confermato il salvataggio della commessa.");
const client = supabase as unknown as {
  rpc(
    name:
      | "authorization_order_save"
      | "authorization_order_status_context"
      | "authorization_order_status"
      | "authorization_order_create",
    args: Record<string, Json>,
  ): {
    abortSignal(
      signal: AbortSignal,
    ): PromiseLike<{ data: unknown; error: unknown }>;
  };
};

/** Creation carries its initial header fields in the same native transaction.
 * There is no general edit grant or a follow-up raw table write. */
export async function createAuthorizedOrder(
  input: {
    companyId: string;
    data: Record<string, Json>;
    items: Json[];
    installments: Json[];
    salesperson?: Json;
  },
  signal?: AbortSignal,
): Promise<{ id: string; success: true; version: number }> {
  const invalidCreation = () =>
    new Error("Il server non ha confermato la creazione della commessa.");
  if (
    !uuid.test(input.companyId) ||
    !isPlainRecord(input.data) ||
    input.data.company_id !== input.companyId ||
    !Array.isArray(input.items) ||
    !Array.isArray(input.installments)
  )
    throw invalidCreation();
  const { data, error } = await client
    .rpc("authorization_order_create", {
      _company: input.companyId,
      _data: input.data,
      _items: input.items,
      _installments: input.installments,
      _salesperson: input.salesperson ?? null,
    })
    .abortSignal(
      signal
        ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
        : AbortSignal.timeout(20_000),
    );
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== input.companyId ||
    data.success !== true ||
    typeof data.order_id !== "string" ||
    !uuid.test(data.order_id) ||
    !Number.isInteger(data.version) ||
    Number(data.version) < 0 ||
    Object.keys(data).some(
      (k) => !["company_id", "order_id", "version", "success"].includes(k),
    )
  )
    throw invalidCreation();
  return { id: data.order_id, success: true, version: Number(data.version) };
}

export interface OrderSave {
  companyId: string;
  orderId: string;
  version: number;
  patch: Record<string, Json>;
  rates?: Json;
  bonus?: Json;
  items?: Json;
  salesperson?: Json;
}
export async function saveAuthorizedOrder(
  input: OrderSave,
  signal?: AbortSignal,
): Promise<{ version: number }> {
  if (
    !uuid.test(input.companyId) ||
    !uuid.test(input.orderId) ||
    !Number.isInteger(input.version) ||
    input.version < 0 ||
    !isPlainRecord(input.patch)
  )
    throw invalid();
  const { data, error } = await client
    .rpc("authorization_order_save", {
      _company: input.companyId,
      _order: input.orderId,
      _expected_version: input.version,
      _patch: input.patch,
      // Absent arrays preserve existing installments, stock and commissions.
      _rates: input.rates ?? null,
      _bonus: input.bonus ?? null,
      _items: input.items ?? null,
      _salesperson: input.salesperson ?? null,
    })
    .abortSignal(
      signal
        ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
        : AbortSignal.timeout(20_000),
    );
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== input.companyId ||
    data.order_id !== input.orderId ||
    !Number.isInteger(data.version) ||
    Number(data.version) < input.version ||
    Object.keys(data).some(
      (k) => !["company_id", "order_id", "version", "result"].includes(k),
    ) ||
    !isPlainRecord(data.result) ||
    data.result.commessa !== input.orderId ||
    Object.keys(data.result).some(
      (k) => !["commessa", ...counters].includes(k),
    ) ||
    counters.some(
      (k) =>
        !Number.isInteger((data.result as Record<string, unknown>)[k]) ||
        Number((data.result as Record<string, unknown>)[k]) < 0,
    )
  )
    throw invalid();
  return { version: Number(data.version) };
}

function parseStatus(
  data: unknown,
  companyId: string,
  orderId: string,
  expectedStatus?: string,
  minimumVersion = 0,
) {
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    data.order_id !== orderId ||
    !Number.isInteger(data.version) ||
    Number(data.version) < minimumVersion ||
    Object.keys(data).some(
      (k) => !["company_id", "order_id", "version", "status_id"].includes(k),
    ) ||
    (data.status_id !== null &&
      (typeof data.status_id !== "string" || !uuid.test(data.status_id))) ||
    (expectedStatus !== undefined && data.status_id !== expectedStatus)
  )
    throw invalid();
  return {
    version: Number(data.version),
    statusId: data.status_id as string | null,
  };
}
export async function changeAuthorizedOrderStatus(
  input: {
    companyId: string;
    orderId: string;
    statusId: string;
    version?: number;
  },
  signal?: AbortSignal,
): Promise<{ version: number; statusId: string | null }> {
  if (
    !uuid.test(input.companyId) ||
    !uuid.test(input.orderId) ||
    !uuid.test(input.statusId)
  )
    throw invalid();
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
    : AbortSignal.timeout(20_000);
  let version = input.version;
  if (version === undefined) {
    const { data, error } = await client
      .rpc("authorization_order_status_context", {
        _company: input.companyId,
        _order: input.orderId,
      })
      .abortSignal(requestSignal);
    if (error) throw error;
    version = parseStatus(data, input.companyId, input.orderId).version;
  }
  if (!Number.isInteger(version) || version < 0) throw invalid();
  const { data, error } = await client
    .rpc("authorization_order_status", {
      _company: input.companyId,
      _order: input.orderId,
      _status: input.statusId,
      _expected_version: version,
    })
    .abortSignal(requestSignal);
  if (error) throw error;
  return parseStatus(
    data,
    input.companyId,
    input.orderId,
    input.statusId,
    version,
  );
}

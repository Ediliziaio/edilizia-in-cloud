import { supabase } from "@/integrations/supabase/client";
import { isPlainRecord } from "../../../shared/authorization/snapshot";
import type {
  CampoResolvedAssignment,
  CampoAssignmentSource,
} from "./assignments";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sourceKinds = new Set<CampoAssignmentSource>([
  "direct",
  "employee",
  "contract",
  "subcontractor_team",
  "incarico",
  "operational",
]);
const nullableText = [
  "deleted_at",
  "order_code",
  "description",
  "status",
  "indirizzo_lavori",
  "work_start_date",
  "work_end_date",
  "work_start_time",
  "work_end_time",
  "work_address",
];
const nullableNumber = ["percentuale_avanzamento", "work_lat", "work_lng"];
const headerKeys = new Set([
  "id",
  "company_id",
  ...nullableText,
  ...nullableNumber,
]);
function invalid(): never {
  throw new Error("Elenco cantieri non valido. Riprova il caricamento.");
}
function parseRow(
  value: unknown,
  company: string,
  order: string | undefined,
): CampoResolvedAssignment {
  if (
    !isPlainRecord(value) ||
    typeof value.id !== "string" ||
    !uuid.test(value.id) ||
    value.order_id !== value.id ||
    typeof value.is_capocantiere !== "boolean" ||
    !isPlainRecord(value.order) ||
    !Array.isArray(value.sources) ||
    !value.sources.length
  )
    invalid();
  const header = value.order;
  if (
    header.id !== value.id ||
    header.company_id !== company ||
    (order && value.id !== order) ||
    header.deleted_at !== null ||
    Object.keys(header).some((key) => !headerKeys.has(key)) ||
    nullableText.some(
      (key) => header[key] !== null && typeof header[key] !== "string",
    ) ||
    nullableNumber.some(
      (key) =>
        header[key] !== null &&
        (typeof header[key] !== "number" || !Number.isFinite(header[key])),
    )
  )
    invalid();
  const sources: CampoResolvedAssignment["sources"] = value.sources.map(
    (source) => {
      if (
        !isPlainRecord(source) ||
        typeof source.kind !== "string" ||
        !sourceKinds.has(source.kind as CampoAssignmentSource) ||
        typeof source.id !== "string" ||
        !source.id
      )
        invalid();
      return { kind: source.kind as CampoAssignmentSource, id: source.id };
    },
  );
  if (
    new Set(sources.map((source) => source.kind + ":" + source.id)).size !==
    sources.length
  )
    invalid();
  return {
    id: value.id,
    order_id: value.id,
    is_capocantiere: value.is_capocantiere,
    sources,
    order: header as unknown as CampoResolvedAssignment["order"],
  };
}

/** NULL is only endpoint absence, never an authorization or transport failure.
 * Actor comes from the authenticated server, never from an RPC argument. */
export async function fetchAuthorizationFieldSites(
  userId: string,
  companyId: string,
  orderId?: string,
): Promise<CampoResolvedAssignment[] | null> {
  const api = supabase as unknown as {
    rpc(
      name: string,
      args: Record<string, unknown>,
    ): PromiseLike<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>;
  };
  const rows: CampoResolvedAssignment[] = [];
  let after: string | null = null,
    mode: string | undefined;
  for (;;) {
    const { data, error } = await api.rpc("authorization_field_sites", {
      _company: companyId,
      _order: orderId ?? null,
      _after: after,
      _limit: 200,
    });
    if (error) {
      if (
        after === null &&
        (error.code === "PGRST202" ||
          (error.code === "42883" &&
            /function[^\n]*authorization_field_sites[^\n]*does not exist/i.test(
              error.message ?? "",
            )))
      )
        return null;
      throw error;
    }
    if (
      !isPlainRecord(data) ||
      data.actor !== userId ||
      data.company !== companyId ||
      !["inherit", "assigned"].includes(String(data.mode)) ||
      (mode !== undefined && data.mode !== mode) ||
      !Array.isArray(data.rows) ||
      data.rows.length > 200 ||
      !(
        data.next === null ||
        (typeof data.next === "string" && uuid.test(data.next))
      )
    )
      invalid();
    mode = data.mode as string;
    const page = data.rows.map((row) => parseRow(row, companyId, orderId));
    let previous = after;
    for (const row of page) {
      if (previous !== null && row.id <= previous) invalid();
      previous = row.id;
    }
    if (
      (after !== null && !page.length) ||
      (data.next !== null && (!page.length || data.next !== page.at(-1)!.id))
    )
      invalid();
    rows.push(...page);
    if (data.next === null) return rows;
    after = data.next as string;
  }
}

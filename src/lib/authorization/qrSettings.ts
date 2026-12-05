import { supabase } from "@/integrations/supabase/client";
import { isPlainRecord } from "../../../shared/authorization/snapshot";
export interface QrConfigurationRow {
  id: string;
  name: string;
  version?: string;
  status: "active" | "inactive" | "archived";
  company_id?: string;
  description?: string | null;
  qr_type?: string;
  destination_url?: string;
  linked_entity_type?: string | null;
  linked_entity_id?: string | null;
  public_token?: string;
  access_level?: "public" | "private";
  expires_at?: string | null;
  scan_count?: number;
  last_scanned_at?: string | null;
  created_at?: string;
  created_by?: string | null;
}
export interface QrConfigurationPage {
  readable: boolean;
  editable: boolean;
  archivable: boolean;
  exportable: boolean;
  rows: QrConfigurationRow[];
}
const client = supabase as unknown as {
  rpc(
    name: "authorization_qr_list" | "authorization_qr_command",
    args: Record<string, unknown>,
  ): {
    abortSignal(
      signal: AbortSignal,
    ): PromiseLike<{ data: unknown; error: unknown }>;
  };
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const version = /^[0-9a-f]{32}$/;
const invalid = () => new Error("Conferma QR non valida. Ricarica e riprova.");
const signalFor = (signal?: AbortSignal) =>
  signal
    ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
    : AbortSignal.timeout(10000);
function parsePage(data: unknown, companyId: string): QrConfigurationPage {
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    !Array.isArray(data.rows) ||
    data.rows.length > 500 ||
    ["readable", "editable", "archivable", "exportable"].some(
      (k) => typeof data[k] !== "boolean",
    ) ||
    Object.keys(data).some(
      (k) =>
        ![
          "company_id",
          "readable",
          "editable",
          "archivable",
          "exportable",
          "rows",
        ].includes(k),
    )
  )
    throw invalid();
  const keys = new Set(["id", "name", "version", "status"]);
  if (data.readable || data.editable)
    for (const k of [
      "company_id",
      "description",
      "qr_type",
      "destination_url",
      "linked_entity_type",
      "linked_entity_id",
      "access_level",
      "expires_at",
    ])
      keys.add(k);
  if (data.readable)
    for (const k of [
      "scan_count",
      "last_scanned_at",
      "created_at",
      "created_by",
    ])
      keys.add(k);
  if (data.exportable) keys.add("public_token");
  const seen = new Set<string>();
  for (const row of data.rows) {
    if (
      !isPlainRecord(row) ||
      typeof row.id !== "string" ||
      !uuid.test(row.id) ||
      seen.has(row.id) ||
      typeof row.name !== "string" ||
      typeof row.version !== "string" ||
      !version.test(row.version) ||
      !["active", "inactive", "archived"].includes(String(row.status)) ||
      Object.keys(row).some((k) => !keys.has(k))
    )
      throw invalid();
    seen.add(row.id);
    if (
      (data.readable || data.editable) &&
      (row.company_id !== companyId ||
        typeof row.destination_url !== "string" ||
        typeof row.qr_type !== "string" ||
        !["public", "private"].includes(String(row.access_level)))
    )
      throw invalid();
    if (data.exportable && typeof row.public_token !== "string")
      throw invalid();
    if (
      data.readable &&
      (typeof row.scan_count !== "number" ||
        !Number.isInteger(row.scan_count) ||
        row.scan_count < 0 ||
        typeof row.created_at !== "string")
    )
      throw invalid();
    for (const key of [
      "description",
      "linked_entity_type",
      "linked_entity_id",
      "expires_at",
      "created_by",
      "last_scanned_at",
    ]) {
      if (key in row && row[key] !== null && typeof row[key] !== "string")
        throw invalid();
    }
  }
  return {
    readable: data.readable as boolean,
    editable: data.editable as boolean,
    archivable: data.archivable as boolean,
    exportable: data.exportable as boolean,
    rows: data.rows as unknown as QrConfigurationRow[],
  };
}
export async function fetchQrConfigurations(
  companyId: string,
  signal?: AbortSignal,
): Promise<QrConfigurationPage> {
  let after: string | null = null,
    result: QrConfigurationPage | null = null;
  const seen = new Set<string>();
  for (;;) {
    const { data, error } = await client
      .rpc("authorization_qr_list", {
        _company: companyId,
        _after: after,
        _limit: 500,
      })
      .abortSignal(signalFor(signal));
    if (error) throw error;
    const page = parsePage(data, companyId);
    if (
      result &&
      ["readable", "editable", "archivable", "exportable"].some(
        (k) =>
          result![k as keyof QrConfigurationPage] !==
          page[k as keyof QrConfigurationPage],
      )
    )
      throw invalid();
    for (const row of page.rows) {
      if (seen.has(row.id) || (after !== null && row.id <= after))
        throw invalid();
      seen.add(row.id);
      after = row.id;
    }
    result = { ...page, rows: [...(result?.rows ?? []), ...page.rows] };
    if (page.rows.length < 500) return result;
  }
}
const fields = [
  "name",
  "description",
  "qr_type",
  "destination_url",
  "linked_entity_type",
  "linked_entity_id",
  "access_level",
  "status",
  "expires_at",
];
export async function executeQrCommand(
  companyId: string,
  operation: "crea" | "modifica" | "archivia",
  id: string | null,
  payload: Record<string, unknown>,
  expectedVersion: string | null = null,
) {
  if (Object.keys(payload).some((k) => !fields.includes(k))) throw invalid();
  const { data, error } = await client
    .rpc("authorization_qr_command", {
      _company: companyId,
      _id: id,
      _operation: operation,
      _payload: payload,
      _expected_version: expectedVersion,
    })
    .abortSignal(signalFor());
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    data.operation !== operation ||
    typeof data.id !== "string" ||
    !uuid.test(data.id) ||
    (id !== null && data.id !== id) ||
    typeof data.version !== "string" ||
    !version.test(data.version) ||
    Object.keys(data).some(
      (k) => !["company_id", "id", "operation", "version"].includes(k),
    )
  )
    throw invalid();
  return { id: data.id, version: data.version };
}

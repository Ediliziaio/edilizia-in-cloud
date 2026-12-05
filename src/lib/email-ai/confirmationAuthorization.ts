import { supabase } from "@/integrations/supabase/client";
type Kind = "document" | "load" | "deadline" | "opportunity" | "event";
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc.bind(supabase) as (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>)(name, args);
export async function listEmailConfirmations<T>(
  company: string | null | undefined,
  kind: Kind,
  filters: {
    email?: string | null;
    document?: string | null;
    state?: string;
    limit?: number;
  } = {},
): Promise<T[]> {
  if (!company) return [];
  const { data, error } = await rpc("authorization_email_confirmation_list", {
    _company: company,
    _kind: kind,
    _email: filters.email ?? null,
    _document: filters.document ?? null,
    _state: filters.state ?? null,
    _limit: filters.limit ?? 200,
  });
  if (error) throw error;
  return Array.isArray(data) ? data as T[] : [];
}
export async function setEmailConfirmationStatus(
  kind: Kind,
  id: string,
  state: string,
) {
  const { error } = await rpc("authorization_email_confirmation_status", {
    _kind: kind,
    _id: id,
    _state: state,
  });
  if (error) throw error;
}
export async function commitEmailConfirmation(
  kind: "load" | "deadline",
  id: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await rpc("authorization_email_confirmation_commit", {
    _kind: kind,
    _id: id,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Conferma non riuscita");
  }
  return data as Record<string, unknown>;
}
export async function discardEmailConfirmations(
  ids: string[],
): Promise<number> {
  const { data, error } = await rpc(
    "authorization_email_confirmation_discard",
    { _ids: ids },
  );
  if (error) throw error;
  return typeof data === "number" ? data : 0;
}

export async function countEmailConfirmations(
  company: string | null | undefined,
): Promise<number> {
  if (!company) return 0;
  const { data, error } = await rpc("authorization_email_confirmation_count", {
    _company: company,
  });
  if (error) throw error;
  return typeof data === "number" ? data : 0;
}

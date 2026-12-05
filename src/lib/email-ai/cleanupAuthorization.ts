import { supabase } from "@/integrations/supabase/client";
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc.bind(supabase) as (
    n: string,
    a: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>)(name, args);
export async function emailCleanupOverview(
  company: string | null,
): Promise<Array<{ categoria: string; n: number }>> {
  if (!company) return [];
  const { data, error } = await rpc("authorization_email_cleanup_overview", {
    _company: company,
  });
  if (error) throw error;
  if (data !== null && !Array.isArray(data)) {
    throw new Error("Risposta email non valida");
  }
  return ((data ?? []) as Array<{ categoria: string; n: number | string }>).map(
    (row) => ({ categoria: row.categoria, n: Number(row.n) }),
  );
}
export async function emailCleanupCommand(
  company: string | null,
  operation: "archive" | "undo",
  value: string,
): Promise<{ count: number; azione_id?: string }> {
  if (!company) throw new Error("Nessuna azienda selezionata.");
  const { data, error } = await rpc(
    operation === "archive"
      ? "authorization_email_cleanup_archive"
      : "authorization_email_cleanup_undo",
    {
      _company: company,
      [operation === "archive" ? "_category" : "_action"]: value,
    },
  );
  if (error) throw error;
  if (
    !data || typeof data !== "object" || Array.isArray(data) ||
    !("count" in data) || typeof data.count !== "number"
  ) throw new Error("Risposta email non valida");
  return data as { count: number; azione_id?: string };
}

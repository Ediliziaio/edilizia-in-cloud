import { supabase } from "@/integrations/supabase/client";

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
export async function fetchFieldPhotoPermissions(company: string, actor: string, phaseIds: readonly string[], signal: AbortSignal) {
  const phases = [...new Set(phaseIds)].sort();
  if (!company || !actor || phases.some(id => !id)) throw Error("Elenco foto delle fasi non valido.");
  const client = supabase as unknown as { rpc(name: string, args: { _company: string; _phases: string[] }): { abortSignal(signal: AbortSignal): Promise<{ data: unknown; error: unknown }> } };
  const result: Record<string, boolean> = {};
  for (let start = 0; start < phases.length; start += 200) {
    signal.throwIfAborted();
    const batch = phases.slice(start, start + 200);
    const { data, error } = await client.rpc("authorization_field_photo_permissions", { _company: company, _phases: batch }).abortSignal(signal);
    if (error) throw error;
    if (!record(data) || data.actor !== actor || data.company !== company || !Array.isArray(data.phases)
      || data.phases.length !== batch.length || data.phases.some(row => !record(row) || typeof row.id !== "string" || !batch.includes(row.id) || typeof row.allowed !== "boolean")
      || new Set(data.phases.map(row => (row as Record<string, unknown>).id)).size !== batch.length) throw Error("Verifica foto delle fasi non valida.");
    Object.assign(result, Object.fromEntries(data.phases.map(row => [(row as Record<string, unknown>).id as string, (row as Record<string, unknown>).allowed as boolean])));
  }
  return result;
}

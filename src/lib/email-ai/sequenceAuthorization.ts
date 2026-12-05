import { supabase } from "@/integrations/supabase/client";
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc.bind(supabase) as (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>)(name, args);
export async function listEmailSequences<T>(
  company: string | null | undefined,
  kind: "sequence" | "run" | "send",
): Promise<T[]> {
  if (!company) return [];
  const { data, error } = await rpc("authorization_email_sequence_list", {
    _company: company,
    _kind: kind,
  });
  if (error) throw error;
  if (data !== null && !Array.isArray(data)) {
    throw new Error("Risposta email non valida");
  }
  return (data ?? []) as T[];
}
export async function commandEmailSequence(
  kind: "save" | "approve" | "enroll" | "run" | "send",
  id: string | null,
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await rpc("authorization_email_sequence_command", {
    _kind: kind,
    _id: id,
    _input: input,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Risposta email non valida");
  }
  return data as Record<string, unknown>;
}
export async function emailLearning(
  company: string | null | undefined,
  days: number,
): Promise<Record<string, unknown>> {
  if (!company) return {};
  const { data, error } = await rpc("authorization_email_learning", {
    _company: company,
    _days: days,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Risposta email non valida");
  }
  return data as Record<string, unknown>;
}

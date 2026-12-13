import type { SafetyAlertStatus } from "../../../shared/campo/voiceProposal.ts";

/** RPC Supabase restituisce gli errori nel risultato: il solo await non prova la registrazione. */
export async function registerSafetyAlert(
  detected: boolean,
  register: () => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<SafetyAlertStatus> {
  if (!detected) return "not_detected";
  try {
    const { data, error } = await register();
    return !error && typeof data === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)
      ? "registered" : "failed";
  } catch { return "failed"; }
}

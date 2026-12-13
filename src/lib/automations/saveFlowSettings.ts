/** Uses the caller's RLS client and an optimistic revision. Never retries a stale form. */
export async function saveFlowSettings(db: any, flowId: string | undefined, settings: {
  company_id: string; updated_at: string; version: number; config_json: Record<string, unknown> | null;
} | undefined, form: Record<string, unknown>): Promise<void> {
  if (!flowId || !settings?.company_id || !settings.updated_at) throw new Error("Configurazione non disponibile. Ricarica.");
  const updates: Record<string, unknown> = { ...form };
  // Policy edits are a new definition: queued enrollments must never inherit new consent.
  const config = form.config_json ?? settings.config_json ?? {};
  if (typeof config !== "object" || Array.isArray(config)) throw new Error("Configurazione non valida.");
  if (Object.hasOwn(config, "operations_policy")) {
    if (!Number.isSafeInteger(settings.version) || settings.version < 1 || settings.version >= Number.MAX_SAFE_INTEGER)
      throw new Error("Versione non valida. Ricarica.");
    updates.version = settings.version + 1;
  }
  const { data, error } = await db.from("automation_flows").update(updates)
    .eq("id", flowId).eq("company_id", settings.company_id).eq("updated_at", settings.updated_at)
    .select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Il flusso è stato modificato altrove. Ricarica prima di salvare.");
}

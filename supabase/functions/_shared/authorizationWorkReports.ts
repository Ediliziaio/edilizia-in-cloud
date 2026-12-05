/** Additional module intent only. Existing verified identity, tenant,
 * visibility, signatures and native write/dispatch checks stay mandatory. */
interface WorkReportsDb {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}
export async function workDiaryReadAllowed(db: WorkReportsDb, company: string, actor: string): Promise<boolean> {
  if (!company || !actor) return false;
  try {
    const { data, error } = await db.rpc("authorization_work_diary_service_check", { _company: company, _actor: actor });
    return !error && data === true;
  } catch { return false; }
}
export async function saveVerifiedWhatsappReport(
  db: WorkReportsDb, company: string, actor: string, order: string,
  id: string | null, version: string | null, patch: Record<string, unknown>,
): Promise<{ data: { id: string } | null; error: unknown }> {
  try {
    const result = await db.rpc("authorization_work_report_whatsapp_save", {
      _company: company, _actor: actor, _order: order, _id: id, _expected_updated_at: version, _patch: patch,
    });
    if (result.error || !result.data || typeof result.data !== "object" || !("id" in result.data)
      || typeof result.data.id !== "string" || (id && result.data.id !== id)) return { data: null, error: result.error ?? new Error("Rapportino non confermato") };
    return { data: { id: result.data.id }, error: null };
  } catch (error) { return { data: null, error }; }
}

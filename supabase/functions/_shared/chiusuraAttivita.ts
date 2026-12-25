/**
 * La data di chiusura di un'attività a cui si cambia lo stato: stessa regola dell'app (`buildTaskStatusUpdate`).
 * Chiusa per «completata» o per uno stato dell'azienda che vale «fatta»; negli altri casi la data si toglie, così
 * un'attività riaperta non resta contata fra le finite. Se era già chiusa tiene la data che aveva.
 */
// deno-lint-ignore no-explicit-any
export async function chiusuraAttivita(db: any, companyId: string, taskId: string, stato: string): Promise<{ completed_at: string | null; errore?: string }> {
  let fatta = stato === "completata";
  if (!fatta) {
    const { data, error } = await db.from("company_task_statuses").select("stage").eq("company_id", companyId).eq("value", stato).maybeSingle();
    if (error) return { completed_at: null, errore: `Stati delle attività non letti: ${error.message}` };
    fatta = data?.stage === "done";
  }
  if (!fatta) return { completed_at: null };
  const { data, error } = await db.from("tasks").select("completed_at").eq("id", taskId).eq("company_id", companyId).maybeSingle();
  if (error) return { completed_at: null, errore: `Attività non letta: ${error.message}` };
  return { completed_at: data?.completed_at ?? new Date().toISOString() };
}

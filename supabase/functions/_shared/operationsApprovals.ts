/** Persisted native Silvio proposal adapter. No caller-supplied approval flag is accepted. */
export type OperationsApprovalState = "pending" | "approved" | "rejected" | "invalid" | "claimed" | "applied" | "failed";
export type OperationsApproval = { state: OperationsApprovalState; proposal_id?: string; hash?: string };
const states = new Set(["pending", "approved", "rejected", "invalid", "claimed", "applied", "failed"]);
function assertExpectedLevels(data: any, expectedLevels?: number): void {
  if (expectedLevels === undefined) return;
  if (!Number.isInteger(expectedLevels) || expectedLevels < 2 || expectedLevels > 3 || data?.multilevel_schema_version !== 1 || data?.approval_levels_total !== expectedLevels)
    throw new Error("Approvazioni a più passaggi non supportate dal backend corrente: nessuna azione eseguita.");
}
export async function prepareOperationsApproval(db: any, companyId: string, queueId: string, expectedLevels?: number): Promise<OperationsApproval> {
  const { data, error } = await db.rpc("operations_approval_prepare", { p_company: companyId, p_queue: queueId });
  if (error || !data || !states.has(data.state)) throw new Error("Approvazione persistente non verificabile: nessuna azione eseguita.");
  assertExpectedLevels(data, expectedLevels);
  return data;
}
export async function claimOperationsApproval(db: any, companyId: string, queueId: string, token: string, expectedLevels?: number): Promise<{ claimed: boolean; snapshot?: Record<string, any> }> {
  const { data, error } = await db.rpc("operations_approval_claim", { p_company: companyId, p_queue: queueId, p_token: token });
  if (error || !data || typeof data.claimed !== "boolean") throw new Error("Consumo della conferma non verificabile: nessuna azione eseguita.");
  assertExpectedLevels(data, expectedLevels);
  if (data.claimed && (!data.snapshot || typeof data.snapshot !== "object" || !data.snapshot.source || !data.snapshot.node_config)) throw new Error("Contenuto approvato non disponibile: nessuna azione eseguita.");
  return data;
}
export async function finishOperationsApproval(db: any, companyId: string, queueId: string, token: string, result: { success?: boolean; output?: unknown; error?: string }): Promise<void> {
  const { data, error } = await db.rpc("operations_approval_finish", { p_company: companyId, p_queue: queueId, p_token: token, p_success: result.success === true,
    p_result: { success: result.success === true, output: result.output ?? null, error: result.error ?? null } });
  if (error || data !== true) throw new Error("Esito della conferma non registrato: verifica manuale richiesta, non reinviare.");
}

export async function assertOperationsApproval(db: any, companyId: string, queueId: string, token: string, send?: Record<string, unknown>): Promise<void> {
  const { data, error } = await db.rpc("operations_approval_verify", { p_company: companyId, p_queue: queueId, p_token: token, p_send: send ?? null });
  if (error || data !== true) throw new Error("Conferma Operations OS revocata o contenuto cambiato: nessun effetto autorizzato.");
}
/** Legacy queues keep compatibility; an OS send uses current native policy, never a body opt-in flag. */
export async function assertOperationsSendApproval(db: any, companyId: string, queueId: string | undefined, token: string | undefined, send: Record<string, unknown>): Promise<void> {
  if (!queueId) return;
  // The native guard decides queue provenance first. Removing today's policy cannot erase an existing receipt.
  const verification = await db.rpc("operations_approval_verify", { p_company: companyId, p_queue: queueId,
    p_token: token ?? "00000000-0000-0000-0000-000000000000", p_send: send });
  if (!verification.error && verification.data === true) return;
  // Compatibility only for a server that has never installed this RPC, without any claimed OS token.
  if (!token && verification.error?.code === "PGRST202") {
    const queue = await db.from("automation_queue").select("flow_id").eq("id", queueId).eq("company_id", companyId).maybeSingle();
    if (queue.error || !queue.data?.flow_id) throw new Error("Sorgente invio non verificabile.");
    const flow = await db.from("automation_flows").select("config_json").eq("id", queue.data.flow_id).eq("company_id", companyId).maybeSingle();
    if (!flow.error && flow.data && !Object.hasOwn(flow.data.config_json ?? {}, "operations_policy")) return;
  }
  throw new Error("Conferma Operations OS revocata o contenuto cambiato: nessun effetto autorizzato.");
}

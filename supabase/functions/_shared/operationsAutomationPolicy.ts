/** Opt-in governance for Operations OS. Legacy configurations retain their existing engine/ACL. */
export const OPERATIONS_ACTIONS = [
  { id: "crea_task", aliases: ["create_task"], label: "Crea attività" },
  { id: "aggiorna_task", aliases: ["update_task"], label: "Aggiorna attività" },
  { id: "notifica_interna", aliases: ["internal_notification"], label: "Notifica interna" },
  { id: "invia_whatsapp", aliases: ["send_whatsapp"], label: "Invia WhatsApp Meta" },
] as const;
export const OPERATIONS_MODES = ["off", "manual", "simulation", "proposal", "automatic", "approval"] as const;
export type OperationsApprovalLevel = { label: string; approver_id: string };
export type OperationsPolicy = {
  schema_version: 1;
  mode: typeof OPERATIONS_MODES[number];
  channel: "whatsapp_meta";
  allowed_actions: string[];
  approval_ttl_minutes?: number;
  approver_ids?: string[];
  separate_approver?: boolean;
  approval_levels?: OperationsApprovalLevel[];
  /** Multilevel only: bell notification to the person whose turn it is. Absent = on. */
  notify_approvers?: boolean;
  /** Multilevel only: reminder to the same person after N minutes on their turn (15–1440, below the expiry). */
  approval_reminder_minutes?: number;
  /** Multilevel only: alert to the flow author after N minutes on the same step (after the reminder). */
  approval_escalation_minutes?: number;
};
export type PolicyDecision = { allowed: boolean; governed: boolean; reason: string; requiresApproval?: boolean; approvalLevelsTotal?: number };
const allow = (governed: boolean): PolicyDecision => ({ allowed: true, governed, reason: "" });
const deny = (reason: string): PolicyDecision => ({ allowed: false, governed: true, reason });
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function canonical(id: unknown): string | undefined {
  return OPERATIONS_ACTIONS.find(action => action.id === id || (action.aliases as readonly unknown[]).includes(id))?.id;
}
export function readOperationsPolicy(config: unknown): OperationsPolicy | null {
  if (!record(config) || !record(config.operations_policy)) return null;
  const policy = config.operations_policy;
  if (policy.schema_version !== 1 || policy.channel !== "whatsapp_meta" || !(OPERATIONS_MODES as readonly unknown[]).includes(policy.mode)
    || !Array.isArray(policy.allowed_actions) || policy.allowed_actions.length > OPERATIONS_ACTIONS.length
    || policy.allowed_actions.some(id => !OPERATIONS_ACTIONS.some(action => action.id === id))
    || new Set(policy.allowed_actions).size !== policy.allowed_actions.length
    || (policy.approval_ttl_minutes !== undefined && (!Number.isInteger(policy.approval_ttl_minutes) || Number(policy.approval_ttl_minutes) < 1 || Number(policy.approval_ttl_minutes) > 1440))
    || (policy.separate_approver !== undefined && typeof policy.separate_approver !== "boolean")
    || (policy.notify_approvers !== undefined && typeof policy.notify_approvers !== "boolean")
    || (policy.approver_ids !== undefined && (!Array.isArray(policy.approver_ids) || policy.approver_ids.length > 20 || new Set(policy.approver_ids.map(id => typeof id === "string" ? id.toLowerCase() : id)).size !== policy.approver_ids.length || policy.approver_ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))))) return null;
  if (policy.approval_levels !== undefined) {
    const levels = policy.approval_levels;
    if (policy.mode !== "approval" || !Array.isArray(levels) || levels.length < 2 || levels.length > 3
      || (Array.isArray(policy.approver_ids) && policy.approver_ids.length > 0)
      || levels.some(level => !record(level) || Object.keys(level).some(key => !["label", "approver_id"].includes(key))
        || typeof level.label !== "string" || !level.label.trim() || Array.from(level.label).length > 60
        || typeof level.approver_id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(level.approver_id))
      || new Set(levels.map(level => String(level.approver_id).toLowerCase())).size !== levels.length) return null;
  }
  const ttl = Number(policy.approval_ttl_minutes ?? 60);
  const minutes = (value: unknown) => value === undefined || (Number.isInteger(value) && Number(value) >= 15 && Number(value) < ttl);
  if (!minutes(policy.approval_reminder_minutes) || !minutes(policy.approval_escalation_minutes)) return null;
  if ((policy.approval_reminder_minutes !== undefined || policy.approval_escalation_minutes !== undefined) && !Array.isArray(policy.approval_levels)) return null;
  if (policy.approval_reminder_minutes !== undefined && policy.approval_escalation_minutes !== undefined
    && Number(policy.approval_escalation_minutes) <= Number(policy.approval_reminder_minutes)) return null;
  return policy as OperationsPolicy;
}
export function operationsPolicyDecision(config: unknown): PolicyDecision {
  if (record(config) && !Object.hasOwn(config, "operations_policy")) return allow(false);
  const policy = readOperationsPolicy(config);
  if (!policy) return deny("Policy Operations OS non valida: esecuzione bloccata.");
  switch (policy.mode) {
    case "off": return deny("Operations OS disattivato: nessun effetto.");
    case "simulation": return deny("Simulazione: usa l’anteprima del builder, senza iscrizioni o invii reali.");
    case "manual":
    case "proposal":
    case "approval": return { ...allow(true), requiresApproval: true, ...(policy.approval_levels ? { approvalLevelsTotal: policy.approval_levels.length } : {}) };
    case "automatic": return allow(true);
  }
}
/** Existing operational event producers are reused; WhatsApp Locale cannot start an OS flow. */
export function operationsTriggerDecision(config: unknown, canonicalEvent: string, verifiedManualCommand = false): PolicyDecision {
  const decision = operationsPolicyDecision(config);
  if (!decision.allowed || !decision.governed) return decision;
  if (readOperationsPolicy(config)?.mode === "manual" && verifiedManualCommand !== true) return deny("Avvio manuale richiede un comando server persistito e verificato.");
  if (/locale|openwa/i.test(canonicalEvent) || ["whatsapp_message_received", "whatsapp_ricevuto"].includes(canonicalEvent))
    return deny("Operations OS usa WhatsApp Meta: evento WhatsApp Locale escluso.");
  return decision;
}
export function operationsActionDecision(config: unknown, nodeType: string, nodeConfig: Record<string, unknown>): PolicyDecision {
  const decision = operationsPolicyDecision(config);
  if (!decision.allowed || !decision.governed) return decision;
  if (nodeType !== "action") return ["trigger", "condition", "goal", "split", "delay", "note", "end"].includes(nodeType)
    ? { ...decision, requiresApproval: false } : deny("Tipo di nodo Operations OS non supportato.");
  const policy = readOperationsPolicy(config)!;
  // Match executor precedence, and reject contradictory imported identifiers.
  const action = canonical(nodeConfig.action_type ?? nodeConfig.item_id);
  if (!action || (nodeConfig.item_id != null && canonical(nodeConfig.item_id) !== action) || !policy.allowed_actions.includes(action))
    return deny("Azione non ammessa dalla policy Operations OS corrente (WhatsApp esclusivamente Meta).");
  return { ...decision, requiresApproval: decision.requiresApproval && nodeType === "action" };
}
/** Fresh reads under exact tenant/flow/enrollment IDs. Caller still runs native commercial ACL/fences. */
export async function checkOperationsExecution(db: any, item: { company_id: string; flow_id: string; enrollment_id: string }, node: { node_type: string; config_json: Record<string, unknown> }): Promise<PolicyDecision> {
  const flow = await db.from("automation_flows").select("config_json,status,deleted_at,version")
    .eq("id", item.flow_id).eq("company_id", item.company_id).maybeSingle();
  if (flow.error || !flow.data || flow.data.status !== "published" || flow.data.deleted_at) return deny("Configurazione corrente del flusso non disponibile.");
  const decision = operationsActionDecision(flow.data.config_json ?? {}, node.node_type, node.config_json ?? {});
  if (!decision.allowed || !decision.governed) return decision;
  const enrollment = await db.from("automation_enrollments").select("flow_version,status")
    .eq("id", item.enrollment_id).eq("flow_id", item.flow_id).eq("company_id", item.company_id).maybeSingle();
  if (enrollment.error || !enrollment.data || !["active", "waiting"].includes(enrollment.data.status)
    || !Number.isSafeInteger(flow.data.version) || enrollment.data.flow_version !== flow.data.version)
    return deny("Policy o grafo cambiati: l’iscrizione Operations OS richiede un nuovo riesame.");
  return decision;
}

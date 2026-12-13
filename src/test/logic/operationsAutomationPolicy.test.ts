import { describe, expect, it, vi } from "vitest";
import { operationsPolicyDecision, operationsTriggerDecision, operationsActionDecision, checkOperationsExecution, OPERATIONS_ACTIONS } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
const policy = { schema_version: 1, mode: "automatic", channel: "whatsapp_meta", allowed_actions: ["crea_task", "invia_whatsapp"] };
const config = { operations_policy: policy };
function db(flow: unknown, enrollment: unknown, error: unknown = null) {
  const query = (table: string) => {
    const result = { data: table === "automation_flows" ? flow : enrollment, error };
    const q: any = { select: vi.fn(() => q), eq: vi.fn(() => q), maybeSingle: vi.fn(async () => result) };
    return q;
  };
  return { from: vi.fn(query) };
}
describe("Operations OS opt-in policy", () => {
  it("keeps existing flows compatible, but malformed opt-in fails closed", () => {
    expect(operationsPolicyDecision({}).allowed).toBe(true);
    for (const value of [null, {}, false, { ...policy, schema_version: 2 }, { ...policy, channel: "openwa" }, { ...policy, mode: "typo" }])
      expect(operationsPolicyDecision({ operations_policy: value }).allowed).toBe(false);
  });
  it.each(["off", "simulation"])("does not enqueue effects in %s", mode => {
    expect(operationsPolicyDecision({ operations_policy: { ...policy, mode } }).allowed).toBe(false);
  });
  it.each(["manual", "proposal", "approval"])("requires durable native consent for %s", mode => {
    expect(operationsPolicyDecision({ operations_policy: { ...policy, mode } })).toMatchObject({ allowed: true, requiresApproval: true });
    const cfg = { operations_policy: { ...policy, mode } };
    expect(operationsActionDecision(cfg, "condition", {}).requiresApproval).toBe(false);
    expect(operationsActionDecision(cfg, "action", {item_id:"crea_task"}).requiresApproval).toBe(true);
    if(mode === "manual") {
      expect(operationsTriggerDecision(cfg,"contact_created").allowed).toBe(false);
      expect(operationsTriggerDecision(cfg,"contact_created",true).allowed).toBe(true);
    }
  });
  it("does not route Locale source events into OS, while reusing native operational sources", () => {
    for (const event of ["company_whatsapp_locale_message_received", "whatsapp_message_received", "whatsapp_ricevuto"])
      expect(operationsTriggerDecision(config, event).allowed).toBe(false);
    for (const event of ["company_whatsapp_meta_message_received", "order_created", "task_created"])
      expect(operationsTriggerDecision(config, event).allowed).toBe(true);
    expect(operationsTriggerDecision({}, "company_whatsapp_locale_message_received").allowed).toBe(true);
  });
  it("only allows explicitly listed supported native actions", () => {
    expect(operationsActionDecision(config, "action", { item_id: "crea_task" }).allowed).toBe(true);
    expect(operationsActionDecision(config, "action", { action_type: "send_whatsapp" }).allowed).toBe(true);
    for (const id of ["invia_whatsapp_locale", "invia_whatsapp_locale_azienda", "send_company_whatsapp_locale", "webhook_out", "esegui_agente_ai", "aggiorna_task"])
      expect(operationsActionDecision(config, "action", { item_id: id }).allowed).toBe(false);
    expect(OPERATIONS_ACTIONS.some(a => a.id.includes("locale"))).toBe(false);
  });
  it("uses executor precedence and rejects conflicting action aliases", () => {
    expect(operationsActionDecision(config, "action", { item_id: "crea_task", action_type: "send_whatsapp_locale" }).allowed).toBe(false);
    expect(operationsActionDecision(config, "action", { item_id: "invia_whatsapp_locale", action_type: "create_task" }).allowed).toBe(false);
  });
  it("keeps non-effect nodes but never permits transition/split into unchecked workflows", () => {
    expect(operationsActionDecision(config, "condition", {}).allowed).toBe(true);
    expect(operationsActionDecision(config, "split", {}).allowed).toBe(true);
    expect(operationsActionDecision(config, "action", { item_id: "aggiungi_ad_automazione" }).allowed).toBe(false);
  });
  it("rechecks current persisted tenant-scoped config/version before effect", async () => {
    const database = db({ config_json: config, status: "published", deleted_at: null, version: 4 }, { flow_version: 4, status: "active" });
    const result = await checkOperationsExecution(database, { company_id: "tenant-a", flow_id: "flow", enrollment_id: "enrollment" }, { node_type: "action", config_json: { item_id: "crea_task" } });
    expect(result.allowed).toBe(true);
    expect(database.from).toHaveBeenCalledWith("automation_enrollments");
  });
  it.each([
    [{ config_json: config, status: "published", version: 5 }, { flow_version: 4, status: "active" }],
    [{ config_json: config, status: "draft", version: 4 }, { flow_version: 4, status: "active" }],
    [{ config_json: config, status: "published", version: 4 }, { flow_version: 4, status: "paused" }],
    [null, { flow_version: 4, status: "active" }],
    [{ config_json: config, status: "published", version: 4 }, null],
  ])("rejects stale/revoked/missing records", async (flow, enrollment) => {
    expect((await checkOperationsExecution(db(flow, enrollment), { company_id: "a", flow_id: "f", enrollment_id: "e" }, { node_type: "action", config_json: { item_id: "crea_task" } })).allowed).toBe(false);
  });
  it("does not trust queue payload to override persisted policy or read failures", async () => {
    const item = { company_id: "a", flow_id: "f", enrollment_id: "e", context_json: { operations_policy: policy } };
    const node = { node_type: "action", config_json: { item_id: "crea_task" } };
    expect((await checkOperationsExecution(db(null, null, new Error("offline")), item, node)).allowed).toBe(false);
    expect((await checkOperationsExecution(db({ config_json: { operations_policy: { ...policy, mode: "off" } }, status: "published", version: 4 }, { flow_version: 4, status: "active" }), item, node)).allowed).toBe(false);
  });
});

it("rejects duplicate approvers, including UUID letter case variants", () => {
  const id = "d2000000-0000-4000-a000-000000000010";
  for (const ids of [[id,id],[id,id.toUpperCase()]]) expect(operationsPolicyDecision({operations_policy:{...policy,mode:"approval",approver_ids:ids}}).allowed).toBe(false);
  expect(operationsPolicyDecision({operations_policy:{...policy,mode:"approval",approver_ids:[]}}).allowed).toBe(true);
  expect(operationsPolicyDecision({operations_policy:{...policy,mode:"approval",approver_ids:[id]}}).allowed).toBe(true);
});

it("validates approver whitelist shape, size and UUIDs without rejecting case variants of one UUID", () => {
 const id="d2000000-0000-4000-a000-000000000010";
 for(const ids of [null,"all",[null],["bad"],Array.from({length:21},(_,i)=>`d2000000-0000-4000-a000-${String(i).padStart(12,"0")}`)]) expect(operationsPolicyDecision({operations_policy:{...policy,mode:"approval",approver_ids:ids}}).allowed).toBe(false);
 expect(operationsPolicyDecision({operations_policy:{...policy,mode:"approval",approver_ids:[id.toUpperCase()]}}).allowed).toBe(true);
});

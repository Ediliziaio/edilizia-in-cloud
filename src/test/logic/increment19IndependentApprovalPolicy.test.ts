import { describe, expect, it } from "vitest";
import { readOperationsPolicy } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
const first = "d2000000-0000-4000-a000-000000000091";
const second = "d2000000-0000-4000-a000-000000000092";
const third = "d2000000-0000-4000-a000-000000000093";
const levels = [{ label: "Responsabile", approver_id: first }, { label: "Titolare", approver_id: second }];
const config = (patch: Record<string, unknown> = {}) => ({ operations_policy: {
  schema_version: 1, mode: "approval", channel: "whatsapp_meta", allowed_actions: ["crea_task"], approval_levels: levels, ...patch,
} });

describe("independent ordered approvals policy contract", () => {
  it("keeps valid single-approver historical policies compatible", () => {
    const value = config(); delete (value.operations_policy as Record<string, unknown>).approval_levels;
    expect(readOperationsPolicy(value)).not.toBeNull();
  });
  it("accepts two or three named, distinct approvers with the frozen Meta channel", () => {
    expect(readOperationsPolicy(config())).not.toBeNull();
    expect(readOperationsPolicy(config({ approval_levels: [...levels, { label: "Direzione", approver_id: third }] }))).not.toBeNull();
    expect(readOperationsPolicy(config({ approver_ids: [] }))).not.toBeNull();
  });
  it.each([[], [levels[0]], [...levels, levels[0], levels[1]], null, "two", {}])("rejects malformed or incomplete sequences %j", approval_levels => {
    expect(readOperationsPolicy(config({ approval_levels }))).toBeNull();
  });
  it.each(["off", "simulation", "manual", "proposal", "automatic"])("does not silently interpret a multi-level policy as %s", mode => {
    expect(readOperationsPolicy(config({ mode }))).toBeNull();
  });
  it("does not combine an any-one whitelist with an all-levels sequence", () => {
    expect(readOperationsPolicy(config({ approver_ids: [first] }))).toBeNull();
  });
  it("does not allow the same UUID twice, including different casing", () => {
    expect(readOperationsPolicy(config({ approval_levels: [levels[0], { label: "Direzione", approver_id: first.toUpperCase() }] }))).toBeNull();
  });
  it.each(["", "   ", "x".repeat(61), null, 2, {}])("rejects unreadable level labels %j", label => {
    expect(readOperationsPolicy(config({ approval_levels: [{ ...levels[0], label }, levels[1]] }))).toBeNull();
  });
  it.each(["", "not-a-uuid", null, 1, {}])("rejects unresolved or malformed approver identities %j", approver_id => {
    expect(readOperationsPolicy(config({ approval_levels: [{ ...levels[0], approver_id }, levels[1]] }))).toBeNull();
  });
  it("counts Unicode labels as characters consistently with PostgreSQL", () => {
    expect(readOperationsPolicy(config({ approval_levels: [{ ...levels[0], label: "😀".repeat(40) }, levels[1]] }))).not.toBeNull();
    expect(readOperationsPolicy(config({ approval_levels: [{ ...levels[0], label: "😀".repeat(61) }, levels[1]] }))).toBeNull();
  });
  it("preserves separate-author restrictions and never permits Locale through this contract", () => {
    expect(readOperationsPolicy(config({ separate_approver: true }))).not.toBeNull();
    expect(readOperationsPolicy(config({ channel: "whatsapp_locale" }))).toBeNull();
  });
});

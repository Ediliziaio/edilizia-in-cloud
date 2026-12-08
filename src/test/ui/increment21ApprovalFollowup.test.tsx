import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OperationsPolicyEditor } from "@/components/flow-builder/tabs/OperationsPolicyEditor";
import { readOperationsPolicy } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (value: string) => value }));
afterEach(cleanup);

const levels = [
  { label: "Responsabile", approver_id: "d2000000-0000-4000-a000-000000000091" },
  { label: "Titolare", approver_id: "d2000000-0000-4000-a000-000000000092" },
];
const approvers = levels.map((level, index) => ({ id: level.approver_id, name: `Persona ${index + 1}` }));
const policy = (patch: Record<string, unknown> = {}) => ({ schema_version: 1, mode: "approval", channel: "whatsapp_meta", allowed_actions: ["crea_task"], approval_ttl_minutes: 1440, approval_levels: levels, ...patch });
const editor = (config: Record<string, unknown>, change = vi.fn()) => {
  render(<OperationsPolicyEditor config={config} onChange={change} approvalModes={["approval"]} approvers={approvers} approversReady multilevelAvailable />);
  return change;
};
const promemoria = () => screen.getByRole("combobox", { name: /Promemoria a chi deve approvare/ });
const avviso = () => screen.getByRole("combobox", { name: /Avvisa chi ha creato il flusso/ });

describe("approval follow-up (increment 21)", () => {
  it("accepts reminder and escalation only as integer minutes, below the expiry, escalation after the reminder", () => {
    const ok = (patch: Record<string, unknown>) => readOperationsPolicy({ operations_policy: policy(patch) }) !== null;
    expect(ok({ approval_reminder_minutes: 60, approval_escalation_minutes: 120 })).toBe(true);
    expect(ok({ approval_reminder_minutes: 60 })).toBe(true);
    expect(ok({ approval_escalation_minutes: 480 })).toBe(true);
    expect(ok({ approval_reminder_minutes: 10 })).toBe(false);
    expect(ok({ approval_reminder_minutes: 1440 })).toBe(false);
    expect(ok({ approval_reminder_minutes: "60" })).toBe(false);
    expect(ok({ approval_reminder_minutes: 60.5 })).toBe(false);
    expect(ok({ approval_reminder_minutes: 120, approval_escalation_minutes: 60 })).toBe(false);
    expect(ok({ approval_reminder_minutes: 30, approval_ttl_minutes: 15 })).toBe(false);
    expect(ok({ approval_levels: undefined, approval_reminder_minutes: 60 })).toBe(false);
  });
  it("shows only the times below the expiry and saves the choice", () => {
    const change = editor({ operations_policy: policy({ approval_ttl_minutes: 60 }) });
    const valori = [...promemoria().querySelectorAll("option")].map(o => o.getAttribute("value"));
    expect(valori).toEqual(["", "15"]);
    fireEvent.change(promemoria(), { target: { value: "15" } });
    expect(change.mock.calls[0][0].operations_policy.approval_reminder_minutes).toBe(15);
  });
  it("the alert to the author offers only times after the reminder", () => {
    editor({ operations_policy: policy({ approval_reminder_minutes: 240 }) });
    const valori = [...avviso().querySelectorAll("option")].map(o => o.getAttribute("value"));
    expect(valori).toEqual(["", "480", "1200"]);
  });
  it("turning off the alerts or the steps clears the times too: the policy stays valid", () => {
    let change = editor({ operations_policy: policy({ approval_reminder_minutes: 60, approval_escalation_minutes: 120 }) });
    fireEvent.click(screen.getByRole("checkbox", { name: /Avvisa nella campanella/ }));
    let saved = change.mock.calls[0][0];
    expect(saved.operations_policy.approval_reminder_minutes).toBeUndefined();
    expect(readOperationsPolicy(JSON.parse(JSON.stringify(saved)))).not.toBeNull();
    cleanup();
    change = editor({ operations_policy: policy({ approval_reminder_minutes: 60, approval_escalation_minutes: 120 }) });
    fireEvent.click(screen.getByRole("button", { name: "Torna alla sola prima persona" }));
    saved = change.mock.calls[0][0];
    expect(saved.operations_policy.approval_escalation_minutes).toBeUndefined();
    expect(readOperationsPolicy(JSON.parse(JSON.stringify(saved)))).not.toBeNull();
  });
  it("lowering the expiry removes the times that no longer fit", () => {
    const change = editor({ operations_policy: policy({ approval_reminder_minutes: 240, approval_escalation_minutes: 480 }) });
    fireEvent.change(screen.getByRole("combobox", { name: /Scadenza della conferma/ }), { target: { value: "60" } });
    const saved = change.mock.calls[0][0].operations_policy;
    expect(saved.approval_reminder_minutes).toBeUndefined();
    expect(saved.approval_escalation_minutes).toBeUndefined();
    expect(readOperationsPolicy({ operations_policy: JSON.parse(JSON.stringify(saved)) })).not.toBeNull();
  });
  it("explains that the alerts only inform", () => {
    editor({ operations_policy: policy() });
    expect(screen.getByText(/non cambiano chi decide/)).toBeTruthy();
  });
});

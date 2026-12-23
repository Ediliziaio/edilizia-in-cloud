import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OperationsPolicyEditor } from "@/components/flow-builder/tabs/OperationsPolicyEditor";
import { readOperationsPolicy } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
import { percorsoNotifica } from "@/lib/notifiche/percorsoNotifica";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (value: string) => value }));
afterEach(cleanup);

const levels = [
  { label: "Responsabile", approver_id: "d2000000-0000-4000-a000-000000000091" },
  { label: "Titolare", approver_id: "d2000000-0000-4000-a000-000000000092" },
];
const approvers = levels.map((level, index) => ({ id: level.approver_id, name: `Persona ${index + 1}` }));
const policy = (patch: Record<string, unknown> = {}) => ({ schema_version: 1, mode: "approval", channel: "whatsapp_meta", allowed_actions: ["crea_task"], approval_levels: levels, ...patch });
const editor = (config: Record<string, unknown>, change = vi.fn()) => {
  render(<OperationsPolicyEditor config={config} onChange={change} approvalModes={["approval"]} approvers={approvers} approversReady multilevelAvailable />);
  return change;
};
const toggle = () => screen.getByRole("checkbox", { name: /Avvisa nella campanella chi deve approvare/ });

describe("next-approver bell reminder (increment 20)", () => {
  it("accepts the optional boolean and nothing else", () => {
    expect(readOperationsPolicy({ operations_policy: policy() })).not.toBeNull();
    expect(readOperationsPolicy({ operations_policy: policy({ notify_approvers: false }) })?.notify_approvers).toBe(false);
    expect(readOperationsPolicy({ operations_policy: policy({ notify_approvers: true }) })).not.toBeNull();
    for (const value of ["false", 0, null, {}]) expect(readOperationsPolicy({ operations_policy: policy({ notify_approvers: value }) })).toBeNull();
  });
  it("is on by default for multilevel flows and turning it off stores an explicit false", () => {
    const change = editor({ operations_policy: policy() });
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle());
    expect(change.mock.calls[0][0].operations_policy.notify_approvers).toBe(false);
  });
  it("turning it back on removes the key, leaving unchanged flows byte-identical", () => {
    const change = editor({ operations_policy: policy({ notify_approvers: false }) });
    expect(toggle()).not.toBeChecked();
    fireEvent.click(toggle());
    const saved = change.mock.calls[0][0].operations_policy;
    expect(saved.notify_approvers).toBeUndefined();
    expect(JSON.parse(JSON.stringify(saved))).toEqual(policy());
  });
  it("drops the switched-off setting when the steps are removed", () => {
    const change = editor({ operations_policy: policy({ notify_approvers: false }) });
    fireEvent.click(screen.getByRole("button", { name: "Torna alla sola prima persona" }));
    const saved = change.mock.calls[0][0].operations_policy;
    expect(saved.approval_levels).toBeUndefined();
    expect(saved.notify_approvers).toBeUndefined();
  });
  it("is not offered to single-approver flows and never mentions WhatsApp QR Code", () => {
    editor({ operations_policy: policy({ approval_levels: undefined }) });
    expect(screen.queryByRole("checkbox", { name: /Avvisa nella campanella/ })).toBeNull();
    expect(screen.queryByText(/Locale|QR Code/)).toBeNull();
  });
  it("keeps the settings tab in the reminder link", () => {
    const link = "/azienda/marketing/automazioni/d2000000-0000-4000-b000-000000021001?tab=impostazioni";
    expect(percorsoNotifica(link, "https://app.ediliziaincloud.com")).toBe(link);
  });
});

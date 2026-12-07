import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OperationsPolicyEditor } from "@/components/flow-builder/tabs/OperationsPolicyEditor";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (value: string) => value }));
afterEach(cleanup);
describe("Operations policy controls", () => {
  it("opts existing flows in explicitly and initially off, preserving other configuration", () => {
    const change = vi.fn();
    render(<OperationsPolicyEditor config={{ commercial_scope: { include_public: false }, settings: { limit: 3 } }} onChange={change} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Scegli come eseguirlo" }));
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ settings: { limit: 3 }, operations_policy: { schema_version: 1, channel: "whatsapp_meta", mode: "off", allowed_actions: [] } }));
  });
  it("separates automatic permission from a selected action and offers Meta only", () => {
    const change = vi.fn();
    render(<OperationsPolicyEditor config={{ operations_policy: { schema_version: 1, channel: "whatsapp_meta", mode: "off", allowed_actions: [] } }} onChange={change} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "automatic" } });
    expect(change.mock.calls[0][0].operations_policy).toMatchObject({ mode: "automatic", allowed_actions: [] });
    fireEvent.click(screen.getByLabelText("Invia WhatsApp Meta"));
    expect(change.mock.calls[1][0].operations_policy.allowed_actions).toEqual(["invia_whatsapp"]);
    expect(screen.queryByText(/Locale/)).toBeNull();
    expect(screen.getByRole("option", { name: /Approvazione/ })).toBeDisabled();
  });
  it("does not discard malformed policies silently", () => {
    render(<OperationsPolicyEditor config={{ operations_policy: {} }} onChange={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Policy non valida");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Selective approvers", () => {
  const first = "d2000000-0000-4000-a000-000000000010";
  const second = "d2000000-0000-4000-a000-000000000011";
  const cfg = (ids: string[] = []) => ({ operations_policy: { schema_version: 1, channel: "whatsapp_meta", mode: "approval", allowed_actions: ["crea_task"], approver_ids: ids } });
  it("restricts approval to selected eligible names without altering the rest of the policy", () => {
    const change = vi.fn();
    render(<OperationsPolicyEditor config={cfg()} onChange={change} approvalModes={["approval"]} approversReady approvers={[{id:first,name:"Amministratore Uno"}]} />);
    expect(screen.getByText(/Senza selezioni/)).toBeVisible();
    fireEvent.click(screen.getByLabelText("Amministratore Uno"));
    expect(change.mock.calls[0][0].operations_policy).toMatchObject({mode:"approval",allowed_actions:["crea_task"],approver_ids:[first]});
  });
  it("retains revoked selections and only removes them explicitly", () => {
    const change = vi.fn();
    render(<OperationsPolicyEditor config={cfg([second])} onChange={change} approversReady approvers={[{id:first,name:"Amministratore Uno"}]} />);
    expect(change).not.toHaveBeenCalled();
    expect(screen.queryByText(second)).toBeNull();
    expect(screen.getByLabelText(/Approvatore selezionato non più verificabile/)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/Approvatore selezionato non più verificabile/));
    expect(change.mock.calls[0][0].operations_policy.approver_ids).toEqual([]);
  });
  it("never replaces unavailable approvers with an unrestricted policy", () => {
    const change = vi.fn();
    render(<OperationsPolicyEditor config={cfg([second])} onChange={change} approversReady={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("selezioni conservate");
    expect(change).not.toHaveBeenCalled();
  });
  it("respects the twenty-name limit while allowing explicit removal", () => {
    const selected = Array.from({length:20},(_,i)=>`d2000000-0000-4000-a000-${String(i+1).padStart(12,"0")}`);
    render(<OperationsPolicyEditor config={cfg(selected)} onChange={vi.fn()} approversReady approvers={[{id:"d2000000-0000-4000-a000-000000000021",name:"Non selezionato"},{id:selected[0],name:"Selezionato"}]} />);
    expect(screen.getByLabelText("Non selezionato")).toBeDisabled();
    expect(screen.getByLabelText("Selezionato")).toBeEnabled();
  });
  it("disables directory changes for a disabled editor", () => {
    render(<OperationsPolicyEditor disabled config={cfg()} onChange={vi.fn()} approversReady approvers={[{id:first,name:"Amministratore Uno"}]} />);
    expect(screen.getByLabelText("Amministratore Uno")).toBeDisabled();
  });
});

it("matches uppercase saved UUIDs without silently rewriting the saved policy", () => {
  const id="d2000000-0000-4000-a000-000000000010";
  const change=vi.fn();
  render(<OperationsPolicyEditor config={{operations_policy:{schema_version:1,channel:"whatsapp_meta",mode:"approval",allowed_actions:[],approver_ids:[id.toUpperCase()]}}} onChange={change} approversReady approvers={[{id,name:"Admin"}]} />);
  expect(screen.getByLabelText("Admin")).toBeChecked();expect(screen.queryByText(/non più verificabile/)).toBeNull();expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Admin"));expect(change.mock.calls[0][0].operations_policy.approver_ids).toEqual([]);
});

it("uses action permission wording without promising automatic execution",()=>{
 render(<OperationsPolicyEditor config={{operations_policy:{schema_version:1,channel:"whatsapp_meta",mode:"approval",allowed_actions:["crea_task"]}}} onChange={vi.fn()} approvalModes={["approval"]} />);
 expect(screen.getByText("Azioni consentite")).toBeVisible();expect(screen.queryByText("Azioni ammesse in automatico")).toBeNull();expect(screen.getByText(/Spuntare un’azione la autorizza/)).toBeVisible();
 expect(screen.getByText("Prepara le singole azioni e aspetta tutte le conferme previste prima di eseguirle.")).toBeVisible();
});

it("replaces any-one approval explicitly with ordered people and keeps the first person when returning",()=>{
 const first="d2000000-0000-4000-a000-000000000010",second="d2000000-0000-4000-a000-000000001910";
 const change=vi.fn();const config={operations_policy:{schema_version:1,channel:"whatsapp_meta",mode:"approval",allowed_actions:["crea_task"],approval_levels:[{label:"Ufficio",approver_id:first},{label:"Finale",approver_id:second}]}};
 render(<OperationsPolicyEditor config={config} onChange={change} multilevelAvailable approversReady approvers={[{id:first,name:"Uno"},{id:second,name:"Due"}]} />);
 expect(screen.queryByText(/Senza selezioni/)).toBeNull();fireEvent.click(screen.getByText("Torna alla sola prima persona"));
 expect(change.mock.calls[0][0].operations_policy).toMatchObject({approval_levels:undefined,approver_ids:[first]});
});
it("does not leave an approval sequence silently attached to automatic execution",()=>{
 const change=vi.fn();render(<OperationsPolicyEditor config={{operations_policy:{schema_version:1,channel:"whatsapp_meta",mode:"approval",allowed_actions:["crea_task"],approval_levels:[{label:"Ufficio",approver_id:"d2000000-0000-4000-a000-000000000010"},{label:"Finale",approver_id:"d2000000-0000-4000-a000-000000001910"}]}}} onChange={change}/>);
 fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});expect(change.mock.calls[0][0].operations_policy.approval_levels).toBeUndefined();
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OperationsApprovalLevels } from "@/components/flow-builder/tabs/OperationsApprovalLevels";
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
afterEach(cleanup);
const a="d2000000-0000-4000-a000-000000000010",b="d2000000-0000-4000-a000-000000001910",c="d2000000-0000-4000-a000-000000001911";
const approvers=[{id:a,name:"Amministratore Uno"},{id:b,name:"Amministratore Due"},{id:c,name:"Amministratore Tre"}];
it("does not replace the live policy until two different people are explicitly chosen",()=>{
 const change=vi.fn();render(<OperationsApprovalLevels ready available disabled={false} approvers={approvers} onChange={change}/>);
 fireEvent.click(screen.getByRole("button",{name:"Richiedi più approvazioni"}));expect(change).not.toHaveBeenCalled();expect(screen.getByRole("button",{name:"Usa questi passaggi"})).toBeDisabled();
 fireEvent.change(screen.getByLabelText("Approvatore passaggio 1"),{target:{value:a}});fireEvent.change(screen.getByLabelText("Approvatore passaggio 2"),{target:{value:b}});
 fireEvent.click(screen.getByRole("button",{name:"Usa questi passaggi"}));expect(change).toHaveBeenCalledWith([{label:"Primo controllo",approver_id:a},{label:"Conferma finale",approver_id:b}]);
});
it("keeps incomplete changes local when cancelled and bounds the sequence to three",()=>{
 const change=vi.fn();render(<OperationsApprovalLevels ready available disabled={false} approvers={approvers} onChange={change}/>);fireEvent.click(screen.getByText("Richiedi più approvazioni"));fireEvent.click(screen.getByText("Aggiungi un passaggio"));expect(screen.queryByText("Aggiungi un passaggio")).toBeNull();expect(screen.getByLabelText("Approvatore passaggio 3")).toBeVisible();fireEvent.click(screen.getByText("Annulla"));expect(change).not.toHaveBeenCalled();
});
it("keeps revoked identities visible and never silently replaces them",()=>{
 const change=vi.fn();render(<OperationsApprovalLevels ready available disabled={false} approvers={[approvers[0]]} levels={[{label:"Ufficio",approver_id:a},{label:"Finale",approver_id:b}]} onChange={change}/>);expect(screen.getByText(/Persona non più verificabile/)).toBeVisible();expect(change).not.toHaveBeenCalled();fireEvent.click(screen.getByText("Modifica i passaggi"));expect(screen.getByText("Usa questi passaggi")).toBeDisabled();
});
it("blocks editing when current authority or backend capability is unavailable",()=>{
 render(<OperationsApprovalLevels ready={false} available={false} disabled={false} onChange={vi.fn()}/>);expect(screen.getByText("Richiedi più approvazioni")).toBeDisabled();
});

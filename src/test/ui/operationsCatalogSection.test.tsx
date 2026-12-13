import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPERATIONS_CATALOG } from "@/lib/automations/operationsCatalog";
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
import { OperationsCatalogSection } from "@/components/automazioni/OperationsCatalogSection";
afterEach(cleanup);
describe("Simple operational catalogue",()=>{
 it("explains when a case happens and offers a disabled draft rather than instant activation",()=>{
  const choose=vi.fn();render(<OperationsCatalogSection entries={[OPERATIONS_CATALOG[0]]} busy={false} onChoose={choose}/>);
  expect(screen.getByText("Quando succede")).toBeTruthy();expect(screen.getByText("Cosa propone")).toBeTruthy();expect(screen.queryByText("Attiva subito")).toBeNull();fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));expect(choose).toHaveBeenCalledWith("phase-completed");
 });
 it("keeps unconnected and unverified cases informative but unselectable",()=>{
  const choose=vi.fn();const entries=OPERATIONS_CATALOG.filter(entry=>["task-completed","report-missing"].includes(entry.id));render(<OperationsCatalogSection entries={entries} busy={false} onChoose={choose}/>);
  expect(screen.queryByRole("button",{name:"Crea bozza disattivata"})).toBeNull();expect(screen.getByText(/Altri casi operativi/)).toBeTruthy();expect(screen.getByText("Collegamento da verificare")).toBeTruthy();expect(screen.getByText("Da collegare")).toBeTruthy();expect(choose).not.toHaveBeenCalled();
 });
 it("prevents repeated creation while a draft is being prepared",()=>{
  const choose=vi.fn();render(<OperationsCatalogSection entries={[OPERATIONS_CATALOG[0]]} busy onChoose={choose}/>);fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));expect(choose).not.toHaveBeenCalled();
 });
});

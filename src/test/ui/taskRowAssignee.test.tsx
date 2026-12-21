import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setupRadixMenus } from "@/test/helpers/radixMenus";
import { TaskRowAssignee } from "@/components/attivita/TaskRowAssignee";

vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: (id?: string) => ({
  data: id === "company" ? [
    {id:"a", first_name:"Anna", last_name:"Rossi", roles:["company_admin"]},
    {id:"b", first_name:"Paolo", last_name:"Verdi", roles:["company_staff"]},
    {id:"c", first_name:"Mario", last_name:"Bianchi", roles:["customer"]},
  ] : [],
}) }));
setupRadixMenus();
afterEach(cleanup);

it("cerca solo destinatari ammessi e ignora la scelta della persona corrente", async () => {
  const save = vi.fn(async (_id: string) => {});
  render(<TaskRowAssignee current="a" company="company" name="Anna Rossi" title="Rilievo" onAssign={save}/>);
  const trigger = screen.getByRole("button", {name:"Cambia assegnatario · Rilievo"});
  fireEvent.click(trigger);
  expect(screen.queryByText("Mario Bianchi")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Anna Rossi"}));
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  fireEvent.change(screen.getByRole("searchbox"), {target:{value:"ver pao"}});
  expect(screen.queryByRole("button", {name:"Anna Rossi"})).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Paolo Verdi"}));
  await waitFor(() => expect(trigger).toBeEnabled());
  expect(save).toHaveBeenCalledExactlyOnceWith("b");
});

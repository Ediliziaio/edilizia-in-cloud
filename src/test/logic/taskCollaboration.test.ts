import { it, expect, vi } from "vitest";
import {
  commitAction,
  summarize,
  type Action,
  type Kind,
} from "@/lib/attivita/collaboration";
const insert=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {from:()=>({insert})} }));
it("rinnova la verifica con un solo inserimento senza esporre campi locali",async()=>{
  insert.mockResolvedValueOnce({error:null});
  await commitAction("C","T","A","new",{kind:"review",recipient:"B",subject:"Foto",replaceRejected:"old"});
  expect(insert).toHaveBeenCalledTimes(1);
  expect(insert).toHaveBeenCalledWith([
    {company_id:"C",task_id:"T",id:"new",kind:"review",subject:"Foto",reference_id:null,recipient:"B"},
    {company_id:"C",task_id:"T",id:expect.any(String),kind:"cancel",subject:null,reference_id:"old",recipient:"A"}
  ]);
});
function row(kind: Kind, id: string, reference_id?: string): Action {
  return {
    id,
    kind,
    actor: "manager",
    recipient: "me",
    task_id: "A",
    created_at: "",
    reference_id,
  };
}
it("una richiesta respinta rimane visibile fino al ritiro", () => {
  const data = [row("reject", "r", "a"), row("review", "a")];
  expect(summarize(data, "me").pending).toHaveLength(1);
  expect(
    summarize([row("cancel", "c", "a"), ...data], "me").pending,
  ).toHaveLength(0);
});
it("rimuove solo il partecipante e il messaggio scelti", () => {
  const s = summarize(
    [
      row("unpin", "5", "x"),
      row("remove", "4"),
      row("pin", "3", "x"),
      row("pin", "2", "y"),
      row("invite", "1"),
    ],
    "me",
  );
  expect([...s.pins]).toEqual(["y"]);
  expect(s.members.size).toBe(0);
  expect(s.following).toBe(false);
});

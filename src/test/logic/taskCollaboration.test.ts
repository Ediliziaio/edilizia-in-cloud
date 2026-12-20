import { it, expect, vi } from "vitest";
import {
  summarize,
  type Action,
  type Kind,
} from "@/lib/attivita/collaboration";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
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

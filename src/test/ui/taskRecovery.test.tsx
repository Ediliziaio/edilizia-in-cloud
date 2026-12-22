import { it, expect, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { useTaskDraft } from "@/lib/attivita/useTaskDraft";
afterEach(()=>{cleanup();sessionStorage.clear()});
it("recupera testo e richiesta nella stessa scheda, separando azienda e ufficio",()=>{
  const hook=()=>renderHook((scope:string)=>useTaskDraft(scope),{initialProps:"A/U/1"});
  const first=hook();
  act(()=>first.result.current.edit("Sopralluogo"));
  let id="";
  act(()=>{id=first.result.current.request("payload")});
  first.unmount();
  const next=hook();
  expect(next.result.current.text).toBe("Sopralluogo");
  act(()=>{expect(next.result.current.request("payload")).toBe(id)});
  next.rerender("B/U/1");
  expect(next.result.current.text).toBe("");
  act(()=>next.result.current.edit("Altra"));
  next.rerender("A/U/2");
  expect(next.result.current.text).toBe("");
  next.rerender("A/U/1");
  act(()=>next.result.current.clear(id));
  next.unmount();
  expect(hook().result.current.text).toBe("");
});
it("una risposta tardiva non cancella la bozza successiva",()=>{
  const {result}=renderHook(()=>useTaskDraft("A"));
  let id="";
  act(()=>{result.current.edit("Prima");id=result.current.request("uno")});
  act(()=>result.current.edit("Seconda"));
  act(()=>result.current.clear(id));
  expect(result.current.text).toBe("Seconda");
});
it("ripristina assegnatario e testo letterale, senza riutilizzare l'id per un altro payload",()=>{
 const form=()=>renderHook(()=>useTaskDraft("session"));
 const first=form();
 let id="";
 act(()=>{
   first.result.current.assign("M");
   first.result.current.edit("Riunione domani");
   first.result.current.setLiteral(true);
   id=first.result.current.request("M");
 });
 first.unmount();
 const second=form();
 expect(second.result.current.assignee).toBe("M");
 expect(second.result.current.literal).toBe(true);
 act(()=>expect(second.result.current.request("N")).not.toBe(id));
});

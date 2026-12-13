import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { OPERATIONS_CATALOG, createOperationsPreset } from "@/lib/automations/operationsCatalog";
import { automationTemplateInScope } from "@/lib/automationTemplateScope";
import { campiObbligatoriMancanti, TRIGGER_MAP } from "@/lib/flow-node-catalog";
import { operationsPolicyDecision } from "../../../supabase/functions/_shared/operationsAutomationPolicy";
const actor="D2000000-0000-4000-A000-000000000010";
describe("Operations catalogue with native sources",()=>{
 it("offers only supported sources as OFF drafts, never instant activation",()=>{
  const offered=OPERATIONS_CATALOG.filter(entry=>entry.availability==="configurable");expect(offered.length).toBeGreaterThan(0);
  for(const entry of offered){const preset=createOperationsPreset(entry.id,actor);expect(preset.template.prontoAllUso).toBe(false);expect(operationsPolicyDecision(preset.initialConfig).allowed).toBe(false);expect(preset.initialConfig.operations_policy).toMatchObject({mode:"off",channel:"whatsapp_meta",allowed_actions:["crea_task"]});expect(automationTemplateInScope(preset.template,false)).toBe(true);expect(TRIGGER_MAP[entry.source!.trigger]).toBeTruthy();expect(preset.template.nodes[1].configJson.assegnato_a).toBe(actor.toLowerCase());expect(JSON.stringify(preset)).not.toContain("{{");}
 });
 it("does not offer task completion chains before a native causation guard is verified",()=>{
  expect(OPERATIONS_CATALOG.find(entry=>entry.id==="task-completed")?.availability).toBe("needs_verification");expect(()=>createOperationsPreset("task-completed",actor)).toThrow(/non ancora configurabile/);
 });
 it("does not confuse stock or leave emitters with certified approval source support",()=>{
  for(const id of ["stock-below-minimum","leave-requested"]){const entry=OPERATIONS_CATALOG.find(entry=>entry.id===id)!;expect(entry.source?.event).toBeTruthy();expect(entry.availability).toBe("needs_verification");expect(()=>createOperationsPreset(id,actor)).toThrow();}
 });
 it("does not invent event names for unconnected operational use cases",()=>{
  for(const entry of OPERATIONS_CATALOG.filter(entry=>entry.availability==="source_missing")){expect(entry.source).toBeUndefined();expect(()=>createOperationsPreset(entry.id,actor)).toThrow();}
 });
 it("has unique stable use case IDs and rejects unknown definitions or invalid assignees",()=>{
  expect(new Set(OPERATIONS_CATALOG.map(entry=>entry.id)).size).toBe(OPERATIONS_CATALOG.length);expect(()=>createOperationsPreset("unknown",actor)).toThrow();expect(()=>createOperationsPreset("phase-completed","not-an-id")).toThrow();
 });
 it("uses the native phase event on its order source, without a new contact event",()=>{
  const entry=OPERATIONS_CATALOG.find(entry=>entry.id==="phase-completed")!;expect(entry.source).toMatchObject({event:"site_phase_completed",trigger:"cantiere_fase_completata",entityType:"order"});
  const producer=readFileSync(entry.source!.files[0],"utf8");expect(producer).toContain("NEW.order_id::text");expect(producer).toContain("'site_phase_completed'");expect(producer).toContain("AFTER UPDATE OF status ON public.order_work_phases");
 });
 it("creates no deadline on overdue-task followups, so they cannot trigger the same overdue case themselves",()=>{
  const action=createOperationsPreset("task-overdue",actor).template.nodes[1].configJson;expect(action.task_due_days).toBeUndefined();expect(action.scadenza_giorni).toBeUndefined();expect(action.due_date).toBeUndefined();
 });
 it("returns fresh draft objects rather than sharing mutable flow state across companies",()=>{
  const a=createOperationsPreset("phase-completed",actor),b=createOperationsPreset("phase-completed",actor);a.template.nodes[1].configJson.titolo="changed";expect(b.template.nodes[1].configJson.titolo).not.toBe("changed");expect(a.initialConfig).not.toBe(b.initialConfig);
 });
});

it("creates editable actions using the same required fields and priority options as the native builder",()=>{
 for(const entry of OPERATIONS_CATALOG.filter(row=>row.availability==="configurable")){
  const action=createOperationsPreset(entry.id,actor).template.nodes[1].configJson;
  expect(campiObbligatoriMancanti("crea_task",action)).toEqual([]);expect(action.priorita).toBe("media");
  expect(action.task_title).toBeUndefined();expect(action.task_priority).toBeUndefined();expect(action.task_assigned_to).toBeUndefined();
  action.titolo="Titolo personalizzato";expect(campiObbligatoriMancanti("crea_task",action)).toEqual([]);
 }
});

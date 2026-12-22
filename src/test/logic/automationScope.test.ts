import { resolveTriggerEvent } from "../../../supabase/functions/_shared/automationTriggerEvent";
import { expect, it } from "vitest";
import { automationScopeError, destinationFlows } from "@/lib/automations/automationScope";

const check = automationScopeError;
const trigger = (config_json: Record<string, unknown>) => ({node_type:"trigger", config_json});
const scope = { calendar_ids: ["a","b"] };
const created = trigger({item_id:"appuntamento_creato", calendari_filtro:["a","b"]});
const confirmed = trigger({trigger_event:"appointment_confirmed", calendario_id:"b"});

it("checks both entry points without modifying grants", () => {
  expect(check([created,confirmed],scope)).toBeNull();
  const partial = { calendar_ids:["a"],include_public:true };
  expect(check([created],partial)).toBeTruthy();
  expect(check([confirmed],partial)).toBeTruthy();
  expect(partial.calendar_ids).toEqual(["a"]);
});
it("requires explicit calendars even without a filter", () => {
  expect(check([trigger({itemId:"appuntamento_confermato"})],null)).toBeTruthy();
  expect(check([trigger({trigger_type:"appointment_booked"})],scope)).toBeNull();
});
it("rejects contradictory filters and ignores unrelated nodes", () => {
  expect(check([trigger({...created.config_json, calendario_id:"c"})],scope)).toMatch(/multiplo/);
  expect(check([trigger({item_id:"manuale"}),{...created,node_type:"action"}],null)).toBeNull();
});

it("requires a calendar even if public events are enabled", () => {
  expect(check([created],{include_public:true,calendar_ids:[]})).toBeTruthy();
  expect(check([created],{calendar_ids:"a"})).toBeTruthy();
  expect(check([created,confirmed],{calendar_ids:["a","b","c"]})).toBeNull();
});

it.each(["appuntamento_completato","appuntamento_no_show","appointment_canceled","appointment_reminder"])("protects %s", itemId => {
  expect(check([trigger({itemId})],null)).toBeTruthy();
  expect(check([trigger({itemId})],scope)).toBeNull();
});
it("keeps public opportunity routes but detects incompatible pipeline filters", () => {
  const nodes = [trigger({item_id:"opportunita_creata",pipeline_id:"p"})];
  expect(check(nodes,null)).toBeNull();
  expect(check(nodes,{pipeline_ids:["q"]})).toBeTruthy();
  expect(check(nodes,{pipeline_ids:["p"]})).toBeNull();
  expect(check(nodes,{include_public:true,pipeline_ids:["q"]})).toBeNull();
});
it("collects each destination once, never stop actions", () => {
  const step = {node_type:"action",config_json:{item_id:"iscrivi_in_automazione",flow_id:"dest"}};
  expect(destinationFlows([step,step,{node_type:"action",config_json:{itemId:"rimuovi_da_automazione",flow_id:"__tutte__"}}])).toEqual(["dest"]);
});
it("matches builder, legacy and scheduled event keys with canonical precedence", () => {
  const aliases = { cron_giornaliero:"cron_daily" };
  for (const key of ["item_id","itemId","trigger_event","trigger_type"]) {
    expect(resolveTriggerEvent({[key]:"cron_giornaliero"},aliases)).toBe("cron_daily");
  }
  expect(resolveTriggerEvent({trigger_event:"manual_run",item_id:"cron_giornaliero"},aliases)).toBe("manual_run");
  expect(resolveTriggerEvent({},aliases)).toBe("");
  expect(resolveTriggerEvent({item_id:"constructor"},aliases)).toBe("constructor");
});

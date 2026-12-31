import { describe, expect, it } from "vitest";
import { compileAutomationPlan } from "../../../supabase/functions/_shared/automationPlan";
import { controllaFlusso } from "@/components/flow-builder/controlliFlusso";
import type { Grafo } from "@/components/flow-builder/grafoPassi";
import { previewAutomationPath } from "@/lib/automationPreview";

const trigger = { id: "contatto_creato", label: "Contatto creato" };
const actions = [{ id: "invia_email", label: "Invia email" }];
const email = { id: "a", node_type: "action", config_json: { action_type: "invia_email", oggetto: "Prova", corpo: "Ciao", destinatario: "{{contatto.email}}" } };
const start = { id: "t", node_type: "trigger", config_json: { trigger_type: trigger.id } };
const edge = (from_node_id: string, to_node_id: string) => ({ from_node_id, to_node_id });
const issues = (nodes: unknown[], connections: unknown[]) =>
  controllaFlusso({ nodes, connections } as Grafo, s => s).filter(e => e.tipo === "errore");

describe("controlli prima della pubblicazione", () => {
  it("blocca la partenza isolata e tutti i passi scollegati, anche quelli con archi in entrata", () => {
    const chain = [start, email, { ...email, id: "b" }];
    expect(issues(chain, [edge("a","b")]).map(e => e.nodeId)).toEqual(["t","a","b"]);
    expect(issues(chain, [edge("t","a"),edge("a","b")])).toEqual([]);
  });
  it("controlla ogni partenza e consente i flussi riceventi", () => {
    expect(issues([start,{ ...start, id:"u" },email], [edge("t","a")]).map(e=>e.nodeId)).toEqual(["u"]);
    expect(issues([email], [])).toEqual([]);
  });
});

describe("bozza AI", () => {
  it("preserva attesa e rami, richiede il criterio e simula solo il ramo scelto", () => {
    const plan = compileAutomationPlan(trigger, [
      {kind:"delay",duration:3,unit:"giorni"},
      {kind:"condition",yes:actions,no:actions},
    ],actions);
    const nodes = plan.nodes.map(n => ({id:n.id,node_type:n.nodeType,config_json:n.configJson}));
    const links = plan.connections.map(c => ({...edge(c.fromId,c.toId),label:c.label}));
    expect(nodes[1].config_json).toMatchObject({delay_durata:3,delay_unita:"giorni"});
    expect(links.map(c => c.label)).toEqual([null,null,"Sì","No"]);
    expect(issues(nodes,links).some(e=>e.nodeId===nodes[2].id)).toBe(true);
    nodes[2].config_json.condizioni = [{campo:"contatto.email",operatore:"non_vuoto"}];
    const simulate = (email: string) => previewAutomationPath(
      nodes.map(n=>({id:n.id,type:n.node_type,data:n.config_json})),
      links.map(c=>({source:c.from_node_id,target:c.to_node_id,label:c.label})),
      {id:"test",email}).map(n=>n.nodeId);
    expect(simulate("anna@example.org")).toEqual(["trigger-1","step-1","step-2","step-3"]);
    expect(simulate("")).toEqual(["trigger-1","step-1","step-2","step-4"]);
  });
  it("non elimina silenziosamente un passo sconosciuto o un vincolo non rappresentabile", () => {
    expect(()=>compileAutomationPlan(trigger,[...actions,{id:"sconosciuta"}],actions)).toThrow();
    expect(()=>compileAutomationPlan(trigger,[{kind:"delay",duration:0,unit:"ore"},...actions],actions)).toThrow();
    expect(()=>compileAutomationPlan(trigger,[{kind:"condition",yes:actions,no:[]},...actions],actions)).toThrow();
    expect(()=>compileAutomationPlan(trigger,Array(15).fill(actions[0]),actions)).toThrow();
  });
});

import { compileRequestedPlan } from "../../../supabase/functions/_shared/automationPlan";
import { MODELLI_IMPRESA } from "@/lib/automations/modelliImpresa";
import { automationTemplateInScope } from "@/lib/automationTemplateScope";
import { TEMPLATES_BY_CATEGORY, FLOW_TEMPLATES } from "@/lib/flow-templates";
import { assegnaPersona, richiedePersona } from "@/components/automazioni/GuidaModello";

it("imposta l’attesa del preventivo una volta sola e conserva il titolo", () => {
  const preventivo = {id:"preventivo_senza_risposta", label:"Preventivo"};
  const task = [{id:"crea_task",label:"Attività",taskTitle:"Chiama il cliente"}];
  const piano = compileRequestedPlan(preventivo,task,task,3);
  expect(piano.nodes.map(n=>n.configJson)).toEqual([
    {trigger_type:preventivo.id,giorni_senza_risposta:3},{action_type:"crea_task",titolo:"Chiama il cliente"}
  ]);
  expect(()=>compileRequestedPlan(preventivo,task,task,61)).toThrow();
  expect(()=>compileRequestedPlan(preventivo,[{kind:"delay"},...task],task,3)).toThrow();
});

it("assegna i destinatari mancanti senza cambiare la galleria", () => {
  const guidati = FLOW_TEMPLATES.filter(richiedePersona);
  expect(guidati.length).toBeGreaterThanOrEqual(38);
  for(const m of guidati) {
    expect(richiedePersona(assegnaPersona(m,"operatore"))).toBe(false);
    expect(richiedePersona(m)).toBe(true);
  }
});

it.each(MODELLI_IMPRESA)("verifica il modello $nome", m => {
  expect(automationTemplateInScope(m,false)).toBe(true);
  expect(TEMPLATES_BY_CATEGORY[m.categoria]).toContain(m);
  const g = assegnaPersona(m,"10000000-0000-0000-0000-000000000001");
  const nodes = g.nodes.map(n=>({id:n.id,node_type:n.nodeType,config_json:n.configJson}));
  const links = g.connections.map(c=>({...edge(c.fromId,c.toId),label:c.label}));
  expect(issues(nodes,links)).toEqual([]);
  const campo = (g.nodes[1].configJson.condizioni as {campo:string;valore:string}[] | undefined)?.[0];
  if (!campo) return;
  for (const delta of [0,1]) {
    const path = previewAutomationPath(nodes.map(n=>({id:n.id,type:n.node_type,data:n.config_json})),
      links.map(c=>({source:c.from_node_id,target:c.to_node_id,label:c.label})),
      {id:"demo"}, "Europe/Rome", {triggerId:"inizio",payload:{[campo.campo]:Number(campo.valore)+delta}},true);
    expect(path.at(-1)?.nodeId).toBe(delta ? "urgente" : "ordinaria");
  }
});

import { modificaPasso } from "@/components/automazioni/ModificaPasso";
it("limita la modifica al singolo campo richiesto e rifiuta modifiche ambigue",()=>{
  expect(modificaPasso("crea_task",{},"Priorità alta")?.patch).toEqual({priorita:"alta"});
  expect(modificaPasso("crea_task",{},"Scadenza tra 0 giorni")?.patch).toEqual({scadenza_giorni:0});
  expect(modificaPasso("crea_task",{},"Priorità alta e invia email")).toBeUndefined();
  expect(modificaPasso("attendi",{delay_tipo:"attendi"},"Attendi 1 ora")?.patch).toEqual({delay_durata:1,delay_unita:"ore"});
  expect(modificaPasso("attendi",{delay_tipo:"prima_appuntamento"},"Attendi 3 giorni")).toBeUndefined();
  expect(modificaPasso("preventivo_senza_risposta",{},"Verifica dopo 61 giorni")).toBeUndefined();
  expect(modificaPasso("preventivo_senza_risposta",{},"Verifica dopo 5 giorni")?.patch).toEqual({giorni_senza_risposta:5});
});

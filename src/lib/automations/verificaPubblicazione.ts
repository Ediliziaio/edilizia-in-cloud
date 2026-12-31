import { supabase } from "@/integrations/supabase/client";
import type { AutomationNode, AutomationFlow } from "@/types/automationBuilder";
import { automationScopeError, destinationFlows } from "./automationScope";

export async function verificaPubblicazione(nodes: AutomationNode[], currentFlow: AutomationFlow) {
  if(/custom_field\.|cf:|\.custom_|campo_custom_aggiornato/.test(JSON.stringify(nodes))){
    const {data,error}=await supabase.functions.invoke("process-automation",{method:"GET"});
    if(error||data?.capabilities?.custom_fields!==1)throw new Error("Le nuove funzioni dei campi personalizzati non sono ancora attive sul server. Salva la bozza e completa prima il rilascio del servizio e del database.");
  }
  const problem = automationScopeError(nodes, currentFlow.config_json?.commercial_scope);
  if (problem) {
    throw new Error(problem);
  }
  const targets = destinationFlows(nodes);
  if (targets.length) {
    if (targets.some(id => !id || id === currentFlow.id || id === "__tutte__")) {
      throw new Error("Seleziona una diversa automazione di destinazione.");
    }
    const { data, error } = await supabase.from("automation_flows")
      .select("id").eq("company_id", currentFlow.company_id).eq("status", "published")
      .is("deleted_at", null).in("id", targets);
    if (error || data?.length !== targets.length) {
      throw new Error("Verifica che ogni automazione di destinazione sia accessibile e pubblicata.");
    }
  }
}

import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";

export interface Innesco { flusso: string; tipo: string; pipeline: string | null; passo: string | null }

/** I nomi del catalogo e quelli del motore: stessa lettura di process-automation. */
const eventi: Record<string, string> = {
  opportunita_stage_cambiato: "pipeline_stage_change", opportunita_persa: "opportunity_lost",
  appuntamento_confermato: "appointment_confirmed", appuntamento_completato: "appointment_completed", appuntamento_no_show: "appointment_no_show", appuntamento_annullato: "appointment_canceled",
};
const evento = (v: unknown) => eventi[String(v ?? "")] ?? String(v ?? "");

/** Da cosa partono le automazioni accese della piattaforma. */
export async function leggiInneschi(): Promise<Innesco[]> {
  const { data, error } = await supabase.from("automation_nodes").select("config_json, automation_flows!inner(name, company_id, status, deleted_at)").eq("node_type", "trigger")
    .eq("automation_flows.company_id", PLATFORM_ADMIN_COMPANY_ID).eq("automation_flows.status", "published").is("automation_flows.deleted_at", null);
  if (error) throw error;
  return (data ?? []).map((n) => {
    const c = (n.config_json ?? {}) as Record<string, unknown>;
    const testo = (v: unknown) => typeof v === "string" && v ? v : null;
    return { flusso: (n.automation_flows as unknown as { name: string }).name, tipo: evento(c.trigger_event ?? c.item_id ?? c.itemId ?? c.trigger_type), pipeline: testo(c.pipeline_id), passo: testo(c.stage_a) };
  });
}

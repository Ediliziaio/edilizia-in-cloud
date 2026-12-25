import { resolveTriggerEvent } from "../../../supabase/functions/_shared/automationTriggerEvent";

type NodeLike = { node_type: string; config_json?: Record<string, unknown> | null };
type Scope = { calendar_ids?: unknown; pipeline_ids?: unknown; include_public?: boolean };

function ids(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string").map(id => id.trim()).filter(Boolean)
    : [];
}

const calendarEvents = new Set([
  "appointment_booked", "appointment_confirmed", "appointment_completed", "appointment_no_show",
  "appointment_canceled", "appointment_reminder", "appuntamento_creato", "appuntamento_confermato",
  "appuntamento_completato", "appuntamento_no_show", "appuntamento_annullato", "appuntamento_imminente",
]);

// Filters describe a subset of authorized resources. They never grant access.
export function automationScopeError(nodes: NodeLike[], scope: Scope | null | undefined): string | null {
  const calendars = new Set(ids(scope?.calendar_ids));
  const pipelines = new Set(ids(scope?.pipeline_ids));
  for (const node of nodes) {
    if (node.node_type !== "trigger") continue;
    const cfg = node.config_json ?? {};
    const event = resolveTriggerEvent(cfg, {});
    if (!event) return "Completa il tipo di partenza prima di pubblicare.";
    if (/^(opportunita_|opportunity_|pipeline_stage_change$)/.test(event)) {
      // Unscoped opportunities may legitimately start public workflows.
      const pipeline = typeof cfg.pipeline_id === "string" ? cfg.pipeline_id.trim() : "";
      if ((calendars.size || pipelines.size) && !scope?.include_public &&
          (!pipelines.size || (pipeline && !pipelines.has(pipeline)))) {
        return "La pipeline di partenza è esclusa dall’ambito commerciale del flusso. Verifica le impostazioni.";
      }
    }
    const single = typeof cfg.calendario_id === "string" ? cfg.calendario_id.trim() : "";
    const multi = ids(cfg.calendari_filtro);
    if (!calendarEvents.has(event) && !single && !multi.length) continue;
    if (single && multi.length && !multi.includes(single)) {
      return "Il calendario singolo è escluso dal filtro multiplo. Correggi i filtri di partenza.";
    }
    const selected = single ? [single] : multi;
    if (!calendars.size || selected.some(id => !calendars.has(id))) {
      return "Seleziona i calendari di partenza in Impostazioni → Ambito commerciale del flusso e salva. Se la sezione è vuota, contatta un amministratore.";
    }
  }
  return null;
}

export function destinationFlows(nodes: NodeLike[]): string[] {
  const targets = new Set<string>();
  for (const node of nodes) {
    const cfg = node.config_json ?? {};
    if (node.node_type === "action" && (cfg.action_type ?? cfg.item_id ?? cfg.itemId) === "iscrivi_in_automazione") {
      targets.add(String(cfg.flow_id ?? "").trim());
    }
  }
  return [...targets];
}

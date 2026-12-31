type Entry = { id: string; label: string };
export type PlanStep = {
  id?: string;
  label?: string;
  taskTitle?: string;
  kind?: "action" | "delay" | "condition";
  duration?: number;
  unit?: string;
  yes?: PlanStep[];
  no?: PlanStep[];
};

export const MAX_NODES = 12;

// L'AI sceglie la struttura. I criteri, i destinatari e gli identificativi
// dei record vanno confermati nell'editor, mai dedotti da un'etichetta.
export function compileAutomationPlan(trigger: Entry, steps: PlanStep[], actions: Entry[]) {
  const nodes: Array<{
    id: string; nodeType: "trigger" | "action" | "delay" | "condition";
    configJson: Record<string, unknown>; label: string; posX: number; posY: number;
  }> = [{ id: "trigger-1", nodeType: "trigger", configJson: { trigger_type: trigger.id },
    label: trigger.label, posX: 250, posY: 50 }];
  const connections: Array<{ fromId: string; toId: string; label: string | null }> = [];
  const invalid = () => new Error("Non posso ricostruire tutti i passi. Specifica azioni, attese e condizioni.");
  function add(sequence: PlanStep[], previous: string, branch: string | null, x: number, y: number) {
    if (!Array.isArray(sequence)) throw invalid();
    for (const [index, step] of sequence.entries()) {
      if (!step || nodes.length >= MAX_NODES || (step.label != null && typeof step.label !== "string")) throw invalid();
      if (step.kind !== "condition" && (step.yes != null || step.no != null)) throw invalid();
      const id = "step-" + nodes.length;
      const nodeType = step.kind ?? "action";
      let configJson: Record<string, unknown>;
      let label: string;
      if (nodeType === "delay") {
        if (!Number.isSafeInteger(step.duration) || Number(step.duration) < 1 ||
            !["minuti", "ore", "giorni", "settimane"].includes(step.unit ?? "") ||
            Number(step.duration) * ({ minuti: 1, ore: 60, giorni: 1440, settimane: 10080 }[step.unit!] ?? Infinity) > 525600)
          throw new Error("Indica un’attesa da un minuto a un anno.");
        configJson = { item_id: "attendi", delay_tipo: "attendi", delay_durata: step.duration, delay_unita: step.unit };
        label = "Attendi";
      } else if (nodeType === "condition") {
        if (index !== sequence.length - 1 || !Array.isArray(step.yes) || !Array.isArray(step.no) ||
            !(step.yes.length + step.no.length)) throw invalid();
        configJson = { item_id: "condition_se", condizioni: [{ campo: "", operatore: "uguale", valore: "" }] };
        label = "Condizione da completare";
      } else {
        const action = actions.find(a => a.id === step.id);
        if (nodeType !== "action" || !action || step.yes || step.no) throw invalid();
        label = action.label;
        configJson = { action_type: action.id };
        if (action.id === "crea_task" && typeof step.taskTitle === "string" && !/[{}]/.test(step.taskTitle))
          configJson.titolo = step.taskTitle.trim().slice(0, 150);
      }
      nodes.push({ id, nodeType, configJson, label: step.label?.trim().slice(0, 60) || label, posX: x, posY: y });
      connections.push({ fromId: previous, toId: id, label: index ? null : branch });
      previous = id;
      y += 150;
      if (nodeType === "condition") {
        add(step.yes!, id, "Sì", x - 200, y);
        add(step.no!, id, "No", x + 200, y);
      }
    }
  }
  add(steps, nodes[0].id, null, 250, 200);
  if (!nodes.some(n => n.nodeType === "action")) throw invalid();
  return { nodes, connections };
}

/** Il controllo periodico calcola i giorni dall’invio reale e scarta preventivi firmati o rifiutati. */
export function compileRequestedPlan(trigger: Entry, steps: PlanStep[], actions: Entry[], days?: number) {
  if (trigger.id !== "preventivo_senza_risposta") return compileAutomationPlan(trigger,steps,actions);
  if (!Number.isInteger(days) || days! < 1 || days! > 60)
    throw new Error("Indica dopo quanti giorni dall’invio verificare il preventivo, da 1 a 60.");
  if (steps[0]?.kind === "delay")
    throw new Error("La verifica dopo l’invio include già l’attesa. Indica cosa fare subito dopo la verifica.");
  const plan = compileAutomationPlan(trigger,steps,actions);
  plan.nodes[0].configJson.giorni_senza_risposta = days;
  plan.nodes[0].label = "Preventivo senza risposta dopo " + days + (days === 1 ? " giorno" : " giorni");
  return plan;
}
